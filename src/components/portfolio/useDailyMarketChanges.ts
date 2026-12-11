"use client";

import { useEffect, useMemo, useState } from "react";
import Decimal from "decimal.js";
import {
  calculatePortfolioDailyPerformance,
  extractUsdTryChangePct,
  isSyntheticNonMarketSymbol,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  type AssetClass,
  type AssetSubType,
  type CurrencyCode,
  type DailyPerformanceOptions,
} from "@/core/finance";
import { loadMarketPriceCache, type CachedQuote } from "./besFundPrice";

export interface DailyMarketQuote extends CachedQuote {
  changePct?: unknown;
  previousClose?: unknown;
}

export interface DailyChangeIndex {
  byMarketSymbol: ReadonlyMap<string, string>;
  bySymbol: ReadonlyMap<string, string>;
  usdTryChangePct: string | null;
}

export interface HoldingDailyChange {
  changePct: string;
  changeTry: string;
  changeDisplay: string;
  currency: "TRY" | "USD";
  fxFallbackUsed: boolean;
}

export interface GroupDailySummary {
  changePct: string;
  changeTry: string;
  changeDisplay: string;
  currency: "TRY" | "USD";
  coveredCount: number;
  fxFallbackUsed: boolean;
}

export interface DailyHoldingLike {
  id?: string;
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency?: CurrencyCode;
  quantity?: Decimal.Value;
  marketValueTry: Decimal.Value;
}

export const EMPTY_DAILY_CHANGE_INDEX: DailyChangeIndex = {
  byMarketSymbol: new Map(),
  bySymbol: new Map(),
  usdTryChangePct: null,
};

const HUNDRED = new Decimal(100);
const DAILY_BATCH_CHUNK_SIZE = 50;

function parseDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  const text = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : raw;
  if (typeof text !== "string") return null;
  const normalized = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) return null;
  try {
    const dec = new Decimal(normalized);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

export function extractQuoteChangePct(quote: DailyMarketQuote): string | null {
  const direct = parseDecimal(quote.changePct);
  if (direct && direct.gt(-100)) return direct.toFixed();

  const lastPrice = parseDecimal(quote.lastPrice);
  const previousClose = parseDecimal(quote.previousClose);
  if (lastPrice && previousClose && lastPrice.gt(0) && previousClose.gt(0)) {
    return lastPrice.minus(previousClose).div(previousClose).mul(HUNDRED).toFixed();
  }
  return null;
}

export function indexDailyChangeQuotes(quotes: readonly DailyMarketQuote[]): DailyChangeIndex {
  const byMarketSymbol = new Map<string, string>();
  const bySymbol = new Map<string, string>();

  for (const quote of quotes) {
    const symbol = (quote.symbol ?? "").trim().toUpperCase();
    if (!symbol) continue;
    const pct = extractQuoteChangePct(quote);
    if (!pct) continue;

    const market = (quote.market ?? "").trim().toUpperCase();
    if (market) {
      byMarketSymbol.set(`${market}::${symbol}`, pct);
    }
    if (!bySymbol.has(symbol)) {
      bySymbol.set(symbol, pct);
    }
  }

  const usdTryDec = extractUsdTryChangePct({ byMarketSymbol, bySymbol });
  return {
    byMarketSymbol,
    bySymbol,
    usdTryChangePct: usdTryDec ? usdTryDec.toFixed() : null,
  };
}

export function resolveHoldingDailyChange(
  holding: DailyHoldingLike,
  index: DailyChangeIndex,
  options: DailyPerformanceOptions = {},
): HoldingDailyChange | null {
  const report = calculatePortfolioDailyPerformance([holding], index, options);
  const entry = report.holdings[0];
  if (!entry) return null;
  return {
    changePct: entry.dailyChangePct,
    changeTry: entry.dailyDelta,
    changeDisplay: entry.dailyDelta,
    currency: entry.currency,
    fxFallbackUsed: entry.fxFallbackUsed,
  };
}

export function summarizeGroupDailyChange(
  holdings: readonly DailyHoldingLike[],
  index: DailyChangeIndex,
  options: DailyPerformanceOptions = {},
): GroupDailySummary | null {
  const report = calculatePortfolioDailyPerformance(holdings, index, options);
  if (!report.summary) return null;
  return {
    changePct: report.summary.dailyChangePct,
    changeTry: report.summary.dailyDelta,
    changeDisplay: report.summary.dailyDelta,
    currency: report.summary.currency,
    coveredCount: report.summary.coveredCount,
    fxFallbackUsed: report.summary.fxFallbackUsed,
  };
}

/**
 * Portfoydeki TL_CASH disi varliklardan anonim `MARKET:SYMBOL` listesi uretir ve
 * TL/USD kur etkisi hesabi icin `FX:USD` (USDTRY=X) kalemini de ekler.
 * Hicbir kullanici verisi, adet veya tutar icermez.
 */
export function buildDailyChangeQueryItems(holdings: readonly DailyHoldingLike[]): string[] {
  const seen = new Set<string>();
  for (const holding of holdings) {
    if (holding.assetClass === "TL_CASH") continue;
    const market = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
    const symbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
    if (!market || !symbol || isSyntheticNonMarketSymbol(symbol)) continue;
    seen.add(`${market}:${symbol}`);
  }
  if (seen.size > 0) {
    seen.add("FX:USD");
  }
  return Array.from(seen).sort();
}

async function fetchMissingDailyChanges(
  missingItems: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<DailyMarketQuote[]> {
  if (missingItems.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < missingItems.length; i += DAILY_BATCH_CHUNK_SIZE) {
    chunks.push(missingItems.slice(i, i + DAILY_BATCH_CHUNK_SIZE));
  }
  const settled = await Promise.allSettled(
    chunks.map(async (chunk) => {
      const res = await fetchImpl(
        `/api/market-prices/daily-changes?items=${encodeURIComponent(chunk.join(","))}`,
        { cache: "no-store" },
      );
      if (!res.ok) return [] as DailyMarketQuote[];
      const body = (await res.json()) as { assets?: DailyMarketQuote[] };
      return Array.isArray(body.assets) ? body.assets : [];
    }),
  );
  const out: DailyMarketQuote[] = [];
  for (const res of settled) {
    if (res.status === "fulfilled") out.push(...res.value);
  }
  return out;
}

export function useDailyMarketChanges(
  holdings: readonly DailyHoldingLike[] = [],
  refreshKey?: string | null,
  externalIndex?: DailyChangeIndex,
): DailyChangeIndex {
  const [index, setIndex] = useState<DailyChangeIndex>(EMPTY_DAILY_CHANGE_INDEX);
  const itemsKey = useMemo(
    () => (externalIndex ? "" : buildDailyChangeQueryItems(holdings).join(",")),
    [externalIndex, holdings],
  );

  useEffect(() => {
    if (externalIndex) return;
    let active = true;
    void (async () => {
      const cacheRows = (await loadMarketPriceCache()) as readonly DailyMarketQuote[];
      if (!active) return;
      const baseIndex = indexDailyChangeQuotes(cacheRows);
      setIndex(baseIndex);

      const allItems = itemsKey ? itemsKey.split(",") : [];
      const missing = allItems.filter((token) => {
        const sep = token.indexOf(":");
        if (sep <= 0) return false;
        const market = token.slice(0, sep);
        const symbol = token.slice(sep + 1);
        return !baseIndex.byMarketSymbol.has(`${market}::${symbol}`) && !baseIndex.bySymbol.has(symbol);
      });
      if (missing.length === 0) return;

      const liveRows = await fetchMissingDailyChanges(missing);
      if (!active || liveRows.length === 0) return;
      setIndex(indexDailyChangeQuotes([...cacheRows, ...liveRows]));
    })();
    return () => {
      active = false;
    };
  }, [externalIndex, itemsKey, refreshKey]);

  return externalIndex ?? index;
}
