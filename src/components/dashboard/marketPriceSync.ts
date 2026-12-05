"use client";

import {
  applyMarketPricesToHoldings,
  toDecimal,
  type MarketPriceQuote,
} from "@/core/finance";
import { isBistSessionOpen, isListedSessionOpen } from "@/core/market/sessionCalendar";
import { isHoldingSessionOpen, resolvePortfolioBadge } from "@/core/market/marketStatusBadge";
import { overlayLiveCryptoPrices } from "./clientLiveMarketSync";
import type { HoldingRecord } from "./recordTypes";

export interface MarketSyncInfo {
  lastUpdatedAt: string | null;
  updatedCount: number;
  loading: boolean;
  statusMessage: string | null;
}

interface MarketPricesApiResponse {
  configured?: boolean;
  fx?: {
    usdTry?: string | null;
    eurTry?: string | null;
    asOf?: string | null;
  };
  assets?: MarketPriceQuote[];
  updatedAt?: string;
}

interface LookupApiResponse {
  found?: boolean;
  source?: "cache" | "live";
  asset?: MarketPriceQuote;
}

const MAX_LOOKUPS_PER_SYNC = 20;

function isPositiveRate(raw: string | null | undefined): raw is string {
  if (!raw) {
    return false;
  }
  try {
    const dec = toDecimal(raw);
    return dec.isFinite() && dec.gt(0);
  } catch {
    return false;
  }
}

/**
 * Dahili /api/market-prices ve /api/market-prices/lookup uclarindan anonim fiyatlari ceker.
 * Hicbir kullanici verisi, deviceId, miktar veya maliyet sunucuya gonderilmez.
 */
async function loadInternalMarketSnapshot(
  targetHoldings: ReadonlyArray<HoldingRecord>,
  fallbackUsdTryRate: string,
  fetchImpl: typeof fetch,
): Promise<{
  updatedHoldingsById: Map<string, HoldingRecord>;
  usdTryRate: string | null;
}> {
  const cacheRes = await fetchImpl("/api/market-prices", { cache: "no-store" });
  if (!cacheRes.ok) {
    throw new Error(`HTTP ${cacheRes.status}`);
  }

  const cacheData = (await cacheRes.json()) as MarketPricesApiResponse;
  const nextUsdTry = isPositiveRate(cacheData.fx?.usdTry) ? cacheData.fx!.usdTry! : null;
  const effectiveUsdTry = nextUsdTry ?? fallbackUsdTryRate;
  const effectiveEurTry = isPositiveRate(cacheData.fx?.eurTry) ? cacheData.fx!.eurTry! : undefined;

  const catalogQuotes: MarketPriceQuote[] = Array.isArray(cacheData.assets)
    ? cacheData.assets
    : [];

  const firstPass = applyMarketPricesToHoldings(
    targetHoldings,
    catalogQuotes,
    effectiveUsdTry,
    effectiveEurTry,
  );

  let allQuotes = [...catalogQuotes];

  if (firstPass.unmatchedLookups.length > 0) {
    const batch = firstPass.unmatchedLookups.slice(0, MAX_LOOKUPS_PER_SYNC);
    const lookupResults = await Promise.allSettled(
      batch.map(async (item) => {
        const res = await fetchImpl(
          `/api/market-prices?symbol=${encodeURIComponent(item.symbol)}&market=${encodeURIComponent(item.market)}`,
          { cache: "no-store" },
        );
        if (!res.ok) {
          return null;
        }
        return (await res.json()) as LookupApiResponse;
      }),
    );

    const extraQuotes: MarketPriceQuote[] = [];
    for (const settled of lookupResults) {
      if (settled.status === "fulfilled" && settled.value?.found && settled.value.asset) {
        extraQuotes.push(settled.value.asset);
      }
    }
    if (extraQuotes.length > 0) {
      allQuotes = [...allQuotes, ...extraQuotes];
    }
  }

  const finalPass = applyMarketPricesToHoldings(
    targetHoldings,
    allQuotes,
    effectiveUsdTry,
    effectiveEurTry,
  );

  const updatedHoldingsById = new Map<string, HoldingRecord>();
  for (const item of finalPass.holdings) {
    updatedHoldingsById.set(item.id, item);
  }

  return {
    updatedHoldingsById,
    usdTryRate: nextUsdTry,
  };
}

function hasPositiveMarketValue(holding: HoldingRecord): boolean {
  try {
    return toDecimal(holding.marketValueTry).gt(0);
  } catch {
    return false;
  }
}

function includeInPriceFetch(holding: HoldingRecord, sessionNow: Date): boolean {
  if (hasPositiveMarketValue(holding)) {
    if (holding.assetClass === "BIST" && !isBistSessionOpen(sessionNow)) return false;
    if (holding.assetClass === "US_EQUITY" && !isListedSessionOpen(holding.symbol, sessionNow)) return false;
  }
  return true;
}

export async function syncMarketPricesFromApi(
  targetHoldings: ReadonlyArray<HoldingRecord>,
  fallbackUsdTryRate: string,
  sessionNow: Date = new Date(),
  options?: { online?: boolean; fetchImpl?: typeof fetch },
): Promise<{
  updatedHoldingsById: Map<string, HoldingRecord>;
  usdTryRate: string | null;
  updatedCount: number;
  statusMessage: string;
  updatedAt: string;
}> {
  const updatedAt = sessionNow.toISOString();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const online = options?.online ?? (typeof navigator === "undefined" ? true : navigator.onLine !== false);
  const preserved = new Map<string, HoldingRecord>();
  for (const holding of targetHoldings) preserved.set(holding.id, holding);
  if (!online) {
    return {
      updatedHoldingsById: preserved,
      usdTryRate: null,
      updatedCount: 0,
      statusMessage: resolvePortfolioBadge(targetHoldings, sessionNow, {
        online: false,
        networkError: false,
        liveFeedActive: false,
      }).statusMessage,
      updatedAt,
    };
  }

  const apiTargets = targetHoldings.filter((holding) => includeInPriceFetch(holding, sessionNow));
  let working: ReadonlyArray<HoldingRecord> = targetHoldings;
  let nextUsdTry: string | null = null;
  let apiOk = false;
  let networkError = false;
  try {
    const internal = await loadInternalMarketSnapshot(apiTargets, fallbackUsdTryRate, fetchImpl);
    nextUsdTry = internal.usdTryRate;
    working = targetHoldings.map((holding) => internal.updatedHoldingsById.get(holding.id) ?? holding);
    apiOk = true;
  } catch {
    apiOk = false;
    networkError = true;
  }

  const live = await overlayLiveCryptoPrices(
    working,
    nextUsdTry ?? fallbackUsdTryRate,
    fetchImpl,
    sessionNow,
    online,
  );
  const exchangeOpen = targetHoldings.some(
    (holding) => holding.assetClass !== "CRYPTO" && isHoldingSessionOpen(holding, sessionNow),
  );
  const liveFeedActive = live.badgeKind === "live" || (apiOk && exchangeOpen);
  if (live.badgeKind === "offline") networkError = true;

  const updatedHoldingsById = new Map<string, HoldingRecord>();
  let updatedCount = 0;
  for (const item of live.holdings) {
    updatedHoldingsById.set(item.id, item);
    const previous = targetHoldings.find((holding) => holding.id === item.id);
    if (previous && previous.marketValueTry !== item.marketValueTry) updatedCount += 1;
  }

  return {
    updatedHoldingsById,
    usdTryRate: nextUsdTry,
    updatedCount,
    statusMessage: resolvePortfolioBadge(targetHoldings, sessionNow, {
      online: true,
      networkError: networkError && !liveFeedActive,
      liveFeedActive,
    }).statusMessage,
    updatedAt,
  };
}
