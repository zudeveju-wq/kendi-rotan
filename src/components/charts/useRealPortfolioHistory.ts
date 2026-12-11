"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import {
  buildRealPortfolioHistoryWithMetrics,
  computePortfolioCurveMetrics,
  resolveHoldingHistoryTarget,
  toDecimal,
  type AssetClass,
  type ChartTimeframe,
  type CurrencyCode,
  type LookupMarketName,
  type OhlcPoint,
  type PortfolioCurveMetrics,
} from "@/core/finance";

const HISTORY_CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  points: OhlcPoint[];
}

const historyMemoryCache = new Map<string, CacheEntry>();

export function clearPortfolioHistoryCache(): void {
  historyMemoryCache.clear();
}

function cacheKey(market: LookupMarketName, symbol: string, timeframe: ChartTimeframe): string {
  return `${market}:${symbol.trim().toUpperCase()}:${timeframe}`;
}

async function fetchSymbolHistoryCached(
  market: LookupMarketName,
  symbol: string,
  timeframe: ChartTimeframe,
  signal: AbortSignal,
): Promise<OhlcPoint[]> {
  const key = cacheKey(market, symbol, timeframe);
  const now = Date.now();
  const cached = historyMemoryCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.points;
  }

  const url = `/api/market-prices/history?symbol=${encodeURIComponent(
    symbol,
  )}&market=${encodeURIComponent(market)}&timeframe=${encodeURIComponent(timeframe)}`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      return [];
    }
    const json = (await res.json()) as { found?: boolean; points?: OhlcPoint[] };
    const points = json?.found && Array.isArray(json.points) ? json.points : [];
    if (points.length > 0) {
      historyMemoryCache.set(key, {
        expiresAt: now + HISTORY_CACHE_TTL_MS,
        points,
      });
    }
    return points;
  } catch {
    return [];
  }
}

export function filterPortfolioHistoryHoldings<
  T extends { assetClass: AssetClass; quantity: string; trades?: ReadonlyArray<unknown> },
>(
  holdings: ReadonlyArray<T>,
  assetClassFilter: AssetClass | "ALL" = "ALL",
): T[] {
  const active = holdings.filter((h) => {
    try {
      if (toDecimal(h.quantity).gt(0)) return true;
    } catch {
      // ignore
    }
    return Boolean(h.trades && h.trades.length > 0);
  });
  if (assetClassFilter === "ALL") return active;
  return active.filter((h) => h.assetClass === assetClassFilter);
}

export interface UseRealPortfolioHistoryInput {
  holdings: ReadonlyArray<HoldingRecord>;
  timeframe: ChartTimeframe;
  currentPortfolioTry: string;
  usdTryRate: string;
  displayCurrency: CurrencyCode;
  assetClassFilter?: AssetClass | "ALL";
  besStateVestingRatio?: string;
}

export interface UseRealPortfolioHistoryResult {
  points: OhlcPoint[];
  metrics: PortfolioCurveMetrics;
  loading: boolean;
}

const EMPTY_CURVE_METRICS = computePortfolioCurveMetrics([]);

/**
 * Portfoydeki aktif varliklarin ve gerekirse USD/TRY kurunun gecmis kapanislarini
 * /api/market-prices/history ucundan paralel (5 dk TTL onbellekli) ceker ve
 * Decimal hassasiyetli gercek tarihsel portfoy egrisi uretir.
 */
export function useRealPortfolioHistory({
  holdings,
  timeframe,
  currentPortfolioTry,
  usdTryRate,
  displayCurrency,
  assetClassFilter = "ALL",
  besStateVestingRatio,
}: UseRealPortfolioHistoryInput): UseRealPortfolioHistoryResult {
  const [loadedState, setLoadedState] = useState<{
    signature: string;
    priceHistories: Record<string, OhlcPoint[]>;
    usdTryHistory: OhlcPoint[];
  }>({ signature: "", priceHistories: {}, usdTryHistory: [] });
  const [loading, setLoading] = useState<boolean>(false);

  const activeHoldings = useMemo(
    () => filterPortfolioHistoryHoldings(holdings, assetClassFilter),
    [holdings, assetClassFilter],
  );

  const targets = useMemo(() => {
    const map = new Map<string, { market: LookupMarketName; symbol: string; quoteCurrency: CurrencyCode }>();
    for (const h of activeHoldings) {
      const resolved = resolveHoldingHistoryTarget(h);
      if (!resolved) continue;
      if (!map.has(resolved.key)) {
        map.set(resolved.key, {
          market: resolved.market,
          symbol: resolved.symbol,
          quoteCurrency: resolved.quoteCurrency,
        });
      }
    }
    return Array.from(map.entries()).map(([key, val]) => ({ key, ...val }));
  }, [activeHoldings]);

  const needsUsdTry = useMemo(
    () =>
      displayCurrency === "USD" ||
      targets.some((t) => t.quoteCurrency === "USD"),
    [displayCurrency, targets],
  );

  const targetsSignature = useMemo(
    () => `${timeframe}|${needsUsdTry ? "FX" : "NOFX"}|${targets.map((t) => t.key).sort().join(",")}`,
    [timeframe, needsUsdTry, targets],
  );

  const targetsRef = useRef(targets);
  const needsUsdTryRef = useRef(needsUsdTry);
  const timeframeRef = useRef(timeframe);
  targetsRef.current = targets;
  needsUsdTryRef.current = needsUsdTry;
  timeframeRef.current = timeframe;

  useEffect(() => {
    const activeTargets = targetsRef.current;
    const fxNeeded = needsUsdTryRef.current;
    const tf = timeframeRef.current;
    if (activeTargets.length === 0) {
      setLoadedState((prev) =>
        prev.signature === targetsSignature && Object.keys(prev.priceHistories).length === 0
          ? prev
          : { signature: targetsSignature, priceHistories: {}, usdTryHistory: [] },
      );
      setLoading((prev) => (prev ? false : prev));
      return;
    }

    const controller = new AbortController();
    const allUncached = activeTargets.some((t) => {
      const cached = historyMemoryCache.get(cacheKey(t.market, t.symbol, tf));
      return !cached || cached.expiresAt <= Date.now();
    });
    if (allUncached) setLoading(true);

    const assetRequests = activeTargets.map(async (t) => {
      const pts = await fetchSymbolHistoryCached(t.market, t.symbol, tf, controller.signal);
      return [t.key, pts] as const;
    });
    const fxRequest = fxNeeded
      ? fetchSymbolHistoryCached("FX", "USD", tf, controller.signal)
      : Promise.resolve<OhlcPoint[]>([]);

    Promise.all([Promise.all(assetRequests), fxRequest])
      .then(([assetEntries, fxPoints]) => {
        if (controller.signal.aborted) return;
        const nextMap: Record<string, OhlcPoint[]> = {};
        for (const [key, pts] of assetEntries) nextMap[key] = pts;
        setLoadedState({
          signature: targetsSignature,
          priceHistories: nextMap,
          usdTryHistory: fxPoints,
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [targetsSignature]);

  const curveResult = useMemo(() => {
    if (targets.length > 0 && loadedState.signature !== targetsSignature) {
      return { points: [], metrics: EMPTY_CURVE_METRICS };
    }
    return buildRealPortfolioHistoryWithMetrics({
      holdings: activeHoldings,
      priceHistories: loadedState.priceHistories,
      usdTryHistory: loadedState.usdTryHistory,
      currentUsdTryRate: usdTryRate,
      currentPortfolioTry,
      displayCurrency,
      todayIsoDate: getTodayIsoDate(),
      timeframe,
      besStateVestingRatio,
    });
  }, [
    activeHoldings,
    besStateVestingRatio,
    currentPortfolioTry,
    displayCurrency,
    loadedState,
    targets.length,
    targetsSignature,
    timeframe,
    usdTryRate,
  ]);

  return { points: curveResult.points, metrics: curveResult.metrics, loading };
}
