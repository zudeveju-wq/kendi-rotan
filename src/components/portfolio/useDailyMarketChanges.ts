"use client";

import { useEffect, useMemo, useState } from "react";
import Decimal from "decimal.js";
import {
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  type AssetClass,
  type AssetSubType,
} from "@/core/finance";
import { loadMarketPriceCache, type CachedQuote } from "./besFundPrice";

export interface DailyMarketQuote extends CachedQuote {
  changePct?: unknown;
  previousClose?: unknown;
}

export interface DailyChangeIndex {
  byMarketSymbol: ReadonlyMap<string, string>;
  bySymbol: ReadonlyMap<string, string>;
}

export interface HoldingDailyChange {
  changePct: string;
  changeTry: string;
}

export interface GroupDailySummary {
  changePct: string;
  changeTry: string;
  coveredCount: number;
}

export interface DailyHoldingLike {
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  marketValueTry: Decimal.Value;
}

export const EMPTY_DAILY_CHANGE_INDEX: DailyChangeIndex = {
  byMarketSymbol: new Map(),
  bySymbol: new Map(),
};

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);

function parseDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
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
  if (direct) return direct.toFixed();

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

  return { byMarketSymbol, bySymbol };
}

function lookupHoldingChangePct(holding: DailyHoldingLike, index: DailyChangeIndex): Decimal | null {
  if (holding.assetClass === "TL_CASH") return null;
  const lookupMarket = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
  const matchSymbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
  const rawUpper = holding.symbol.trim().toUpperCase();

  const rawPct =
    (lookupMarket && matchSymbol ? index.byMarketSymbol.get(`${lookupMarket}::${matchSymbol}`) : undefined) ??
    (lookupMarket && rawUpper ? index.byMarketSymbol.get(`${lookupMarket}::${rawUpper}`) : undefined) ??
    (matchSymbol ? index.bySymbol.get(matchSymbol) : undefined) ??
    (rawUpper ? index.bySymbol.get(rawUpper) : undefined);

  return rawPct !== undefined ? parseDecimal(rawPct) : null;
}

function computeRawDailyDelta(
  marketValueTry: Decimal.Value,
  pct: Decimal,
): { prevValue: Decimal; delta: Decimal } | null {
  const value = parseDecimal(marketValueTry);
  if (!value || value.lt(0)) return null;
  const denom = ONE.plus(pct.div(HUNDRED));
  if (denom.lte(0)) return null;
  const prevValue = value.div(denom);
  const delta = value.minus(prevValue);
  return { prevValue, delta };
}

export function resolveHoldingDailyChange(
  holding: DailyHoldingLike,
  index: DailyChangeIndex,
): HoldingDailyChange | null {
  const pct = lookupHoldingChangePct(holding, index);
  if (!pct) return null;
  const computed = computeRawDailyDelta(holding.marketValueTry, pct);
  if (!computed) return null;

  return {
    changePct: pct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    changeTry: computed.delta.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
  };
}

export function summarizeGroupDailyChange(
  holdings: readonly DailyHoldingLike[],
  index: DailyChangeIndex,
): GroupDailySummary | null {
  let sumDelta = ZERO;
  let sumPrev = ZERO;
  let coveredCount = 0;

  for (const holding of holdings) {
    const pct = lookupHoldingChangePct(holding, index);
    if (!pct) continue;
    const computed = computeRawDailyDelta(holding.marketValueTry, pct);
    if (!computed) continue;
    sumDelta = sumDelta.plus(computed.delta);
    sumPrev = sumPrev.plus(computed.prevValue);
    coveredCount += 1;
  }

  if (coveredCount === 0 || sumPrev.lte(0)) return null;

  const weightedPct = sumDelta.div(sumPrev).mul(HUNDRED);
  return {
    changePct: weightedPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    changeTry: sumDelta.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    coveredCount,
  };
}

const DAILY_BATCH_CHUNK_SIZE = 50;

/**
 * Portfoydeki TL_CASH disi varliklardan anonim `MARKET:SYMBOL` listesi uretir.
 * Hicbir kullanici verisi, adet veya tutar icermez.
 */
export function buildDailyChangeQueryItems(holdings: readonly DailyHoldingLike[]): string[] {
  const seen = new Set<string>();
  for (const holding of holdings) {
    if (holding.assetClass === "TL_CASH") continue;
    const market = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
    const symbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
    if (!market || !symbol) continue;
    seen.add(`${market}:${symbol}`);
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
): DailyChangeIndex {
  const [index, setIndex] = useState<DailyChangeIndex>(EMPTY_DAILY_CHANGE_INDEX);
  const itemsKey = useMemo(() => buildDailyChangeQueryItems(holdings).join(","), [holdings]);

  useEffect(() => {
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
  }, [itemsKey, refreshKey]);

  return index;
}
