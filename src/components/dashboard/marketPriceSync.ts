"use client";

import {
  applyMarketPricesToHoldings,
  isSyntheticNonMarketSymbol,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  toDecimal,
  type LookupMarketName,
  type MarketPriceQuote,
} from "@/core/finance";
import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { isBistSessionOpen, isListedSessionOpen } from "@/core/market/sessionCalendar";
import { isHoldingSessionOpen, resolvePortfolioBadge } from "@/core/market/marketStatusBadge";
import { overlayLiveCryptoPrices } from "./clientLiveMarketSync";
import { mergePricedHolding, type HoldingValuationContext } from "./marketPriceMerge";
import type { HoldingRecord } from "./recordTypes";

export { mergePricedHolding, type HoldingValuationContext };

export interface MarketSyncInfo {
  lastUpdatedAt: string | null;
  updatedCount: number;
  loading: boolean;
  statusMessage: string | null;
  eurTryRate?: string | null;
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

const MAX_LOOKUPS_PER_SYNC = 12;
const OPEN_SESSION_STALE_MS = 10 * 60 * 1000;
const TEFAS_PUBLISH_STALE_MS = 45 * 60 * 1000;
const ISTANBUL_WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

function istanbulDateParts(date: Date): { weekday: string; dateKey: string; minutes: number } | null {
  if (Number.isNaN(date.getTime())) return null;
  const bag = new Map(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const weekday = bag.get("weekday") ?? "";
  const year = bag.get("year");
  const month = bag.get("month");
  const day = bag.get("day");
  const hour = Number(bag.get("hour"));
  const minute = Number(bag.get("minute"));
  if (!year || !month || !day || !Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return { weekday, dateKey: `${year}-${month}-${day}`, minutes: hour * 60 + minute };
}

function isMatchedQuoteStale(
  holding: HoldingRecord,
  quote: MarketPriceQuote,
  lookupMarket: LookupMarketName,
  sessionNow: Date,
): boolean {
  if (quote.staleSince) return true;
  const asOfMs = quote.priceAsOf ? new Date(quote.priceAsOf).getTime() : Number.NaN;
  const ageMs = Number.isNaN(asOfMs) ? Number.POSITIVE_INFINITY : sessionNow.getTime() - asOfMs;

  if (lookupMarket === "TEFAS" || lookupMarket === "BEFAS") {
    const nowTr = istanbulDateParts(sessionNow);
    if (!nowTr || !ISTANBUL_WEEKDAYS.has(nowTr.weekday)) return false;
    const asOfTr = Number.isNaN(asOfMs) ? null : istanbulDateParts(new Date(asOfMs));
    if (!asOfTr || asOfTr.dateKey !== nowTr.dateKey) return true;
    const inPublishWindow = nowTr.minutes >= 9 * 60 && nowTr.minutes <= 17 * 60;
    return inPublishWindow && ageMs > TEFAS_PUBLISH_STALE_MS;
  }

  if (lookupMarket !== "CRYPTO" && isHoldingSessionOpen(holding, sessionNow)) {
    return ageMs > OPEN_SESSION_STALE_MS;
  }

  return false;
}

function collectStaleMatchedLookups(
  targetHoldings: ReadonlyArray<HoldingRecord>,
  catalogQuotes: ReadonlyArray<MarketPriceQuote>,
  sessionNow: Date,
): Array<{ symbol: string; market: LookupMarketName }> {
  const quoteMap = new Map<string, MarketPriceQuote>();
  for (const quote of catalogQuotes) {
    const m = quote.market.trim().toUpperCase();
    const s = quote.symbol.trim().toUpperCase();
    if (m && s) quoteMap.set(`${m}::${s}`, quote);
  }
  const staleTargets: Array<{ symbol: string; market: LookupMarketName }> = [];
  for (const holding of targetHoldings) {
    const market = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
    if (!market) continue;
    const symbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
    if (!symbol || isSyntheticNonMarketSymbol(symbol)) continue;
    const quote = quoteMap.get(`${market}::${symbol}`);
    if (quote && isMatchedQuoteStale(holding, quote, market, sessionNow)) {
      staleTargets.push({ symbol, market });
    }
  }
  return staleTargets;
}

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
  sessionNow: Date,
): Promise<{
  updatedHoldingsById: Map<string, HoldingRecord>;
  valuationContextById: Map<string, HoldingValuationContext>;
  usdTryRate: string | null;
  eurTryRate: string | null;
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
  const staleLookups = collectStaleMatchedLookups(targetHoldings, catalogQuotes, sessionNow);
  const lookupQueue: Array<{ symbol: string; market: LookupMarketName }> = [];
  const seenLookup = new Set<string>();
  for (const item of [...firstPass.unmatchedLookups, ...staleLookups]) {
    if (isSyntheticNonMarketSymbol(item.symbol)) continue;
    const key = `${item.market}::${item.symbol}`;
    if (!seenLookup.has(key)) {
      seenLookup.add(key);
      lookupQueue.push(item);
    }
  }

  if (lookupQueue.length > 0) {
    const batch = lookupQueue.slice(0, MAX_LOOKUPS_PER_SYNC);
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
  const valuationContextById = new Map<string, HoldingValuationContext>();
  for (const [holdingId, quote] of finalPass.matchedQuotesById) {
    valuationContextById.set(holdingId, {
      quote,
      usdTryRate: effectiveUsdTry,
      eurTryRate: effectiveEurTry ?? null,
    });
  }

  return {
    updatedHoldingsById,
    valuationContextById,
    usdTryRate: nextUsdTry,
    eurTryRate: effectiveEurTry ?? null,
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
  if (isSyntheticNonMarketSymbol(holding.symbol)) return false;
  if (holding.priceAsOf === null) return true;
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
  valuationContextById: Map<string, HoldingValuationContext>;
  usdTryRate: string | null;
  eurTryRate: string | null;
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
      valuationContextById: new Map(),
      usdTryRate: null,
      eurTryRate: null,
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
  const valuationContextById = new Map<string, HoldingValuationContext>();
  let nextUsdTry: string | null = null;
  let nextEurTry: string | null = null;
  let apiOk = false;
  let networkError = false;
  try {
    const internal = await loadInternalMarketSnapshot(apiTargets, fallbackUsdTryRate, fetchImpl, sessionNow);
    nextUsdTry = internal.usdTryRate;
    nextEurTry = internal.eurTryRate;
    for (const [holdingId, ctx] of internal.valuationContextById) {
      valuationContextById.set(holdingId, ctx);
    }
    working = targetHoldings.map((holding) => internal.updatedHoldingsById.get(holding.id) ?? holding);
    apiOk = true;
  } catch (err) {
    apiOk = false;
    networkError = true;
    const isTimeout =
      err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
    recordBlackBoxEvent({
      code: isTimeout ? "KR-NET-01" : "KR-MKT-01",
      module: "market",
      severity: "warn",
    });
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

  const effectiveUsdTry = nextUsdTry ?? fallbackUsdTryRate;
  const updatedHoldingsById = new Map<string, HoldingRecord>();
  let updatedCount = 0;
  for (const item of live.holdings) {
    updatedHoldingsById.set(item.id, item);
    if (item.assetClass === "CRYPTO") {
      const pair = normalizeMatchSymbol(item.symbol, "CRYPTO", item.subType);
      const liveTry = pair ? live.priceTryBySymbol[pair] : undefined;
      if (pair && liveTry) {
        valuationContextById.set(item.id, {
          quote: {
            symbol: pair,
            market: "CRYPTO",
            currency: "TRY",
            lastPrice: liveTry,
            priceAsOf: updatedAt,
            staleSince: null,
            isDelayed: false,
          },
          usdTryRate: effectiveUsdTry,
          eurTryRate: nextEurTry,
        });
      }
    }
    const previous = targetHoldings.find((holding) => holding.id === item.id);
    if (previous && previous.marketValueTry !== item.marketValueTry) updatedCount += 1;
  }

  return {
    updatedHoldingsById,
    valuationContextById,
    usdTryRate: nextUsdTry,
    eurTryRate: nextEurTry,
    updatedCount,
    statusMessage: resolvePortfolioBadge(targetHoldings, sessionNow, {
      online: true,
      networkError: networkError && !liveFeedActive,
      liveFeedActive,
    }).statusMessage,
    updatedAt,
  };
}
