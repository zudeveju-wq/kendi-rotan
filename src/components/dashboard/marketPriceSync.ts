"use client";

import {
  applyMarketPricesToHoldings,
  toDecimal,
  type MarketPriceQuote,
} from "@/core/finance";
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
export async function syncMarketPricesFromApi(
  targetHoldings: ReadonlyArray<HoldingRecord>,
  fallbackUsdTryRate: string,
): Promise<{
  updatedHoldingsById: Map<string, HoldingRecord>;
  usdTryRate: string | null;
  updatedCount: number;
  statusMessage: string;
  updatedAt: string;
}> {
  const updatedAt = new Date().toISOString();
  const cacheRes = await fetch("/api/market-prices", { cache: "no-store" });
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
  let hasLiveLookup = false;
  let hasDelayedQuote = catalogQuotes.some((q) => q.isDelayed);

  if (firstPass.unmatchedLookups.length > 0) {
    const batch = firstPass.unmatchedLookups.slice(0, MAX_LOOKUPS_PER_SYNC);
    const lookupResults = await Promise.allSettled(
      batch.map(async (item) => {
        const res = await fetch(
          `/api/market-prices/lookup?symbol=${encodeURIComponent(item.symbol)}&market=${encodeURIComponent(item.market)}`,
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
        if (settled.value.source === "live") {
          hasLiveLookup = true;
        }
        if (settled.value.asset.isDelayed) {
          hasDelayedQuote = true;
        }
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

  const statusMessage =
    hasDelayedQuote && !hasLiveLookup
      ? "15 dk gecikmeli önbellek"
      : finalPass.updatedCount > 0 || nextUsdTry
        ? "Güncellendi"
        : "15 dk gecikmeli önbellek";

  return {
    updatedHoldingsById,
    usdTryRate: nextUsdTry,
    updatedCount: finalPass.updatedCount,
    statusMessage,
    updatedAt,
  };
}
