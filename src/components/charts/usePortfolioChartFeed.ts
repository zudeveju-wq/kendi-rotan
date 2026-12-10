"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  displayAssetCode,
  lockedQuoteCurrency,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  toDecimal,
  updateLatestCandle,
  type AssetClass,
  type ChartTimeframe,
  type ChartViewMode,
  type CurrencyCode,
  type LookupMarketName,
  type OhlcPoint,
} from "@/core/finance";
import { cryptoFeedStatusLabel, useCryptoLiveFeed, type CryptoFeedStatus } from "./useCryptoLiveFeed";

export interface PortfolioWatchlistItem {
  id: string;
  symbol: string;
  rawSymbol: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  market: LookupMarketName;
  currency: CurrencyCode;
  marketValueTry: string;
  defaultViewMode: ChartViewMode;
}

const DEFAULT_CRYPTO_WATCHLIST: PortfolioWatchlistItem[] = [
  {
    id: "default-btc",
    symbol: "BTCUSDT",
    rawSymbol: "BTC",
    displaySymbol: "BTC",
    name: "Bitcoin (BTC/USDT)",
    assetClass: "CRYPTO",
    market: "CRYPTO",
    currency: "USD",
    marketValueTry: "0",
    defaultViewMode: "candlestick",
  },
  {
    id: "default-eth",
    symbol: "ETHUSDT",
    rawSymbol: "ETH",
    displaySymbol: "ETH",
    name: "Ethereum (ETH/USDT)",
    assetClass: "CRYPTO",
    market: "CRYPTO",
    currency: "USD",
    marketValueTry: "0",
    defaultViewMode: "candlestick",
  },
  {
    id: "default-sol",
    symbol: "SOLUSDT",
    rawSymbol: "SOL",
    displaySymbol: "SOL",
    name: "Solana (SOL/USDT)",
    assetClass: "CRYPTO",
    market: "CRYPTO",
    currency: "USD",
    marketValueTry: "0",
    defaultViewMode: "candlestick",
  },
];

/**
 * Acik portfoy pozisyonlarindan (TL_CASH haric) guncel degere gore sirali grafik izleme listesi uretir.
 * Portfoy bos ise varsayilan BTCUSDT / ETHUSDT / SOLUSDT listesini dondurur.
 */
export function buildPortfolioWatchlist(
  holdings: ReadonlyArray<HoldingRecord>,
): { items: PortfolioWatchlistItem[]; isUsingDefaults: boolean } {
  const openNonCash = holdings.filter((h) => {
    if (h.assetClass === "TL_CASH") return false;
    try {
      return toDecimal(h.quantity).gt(0);
    } catch {
      return false;
    }
  });

  if (openNonCash.length === 0) {
    return { items: DEFAULT_CRYPTO_WATCHLIST, isUsingDefaults: true };
  }

  const sorted = [...openNonCash].sort((a, b) => {
    try {
      const diff = toDecimal(b.marketValueTry).minus(toDecimal(a.marketValueTry));
      return diff.gt(0) ? 1 : diff.lt(0) ? -1 : 0;
    } catch {
      return 0;
    }
  });

  const seen = new Set<string>();
  const items: PortfolioWatchlistItem[] = [];

  for (const h of sorted) {
    const market = mapAssetClassToLookupMarket(h.assetClass, h.subType);
    if (!market) continue;
    const normalizedSymbol = normalizeMatchSymbol(h.symbol, h.assetClass, h.subType);
    if (!normalizedSymbol) continue;
    const key = `${market}:${normalizedSymbol}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const isFund = market === "TEFAS" || market === "BEFAS";
    items.push({
      id: h.id,
      symbol: normalizedSymbol,
      rawSymbol: h.symbol,
      displaySymbol: displayAssetCode(normalizedSymbol, market),
      name: h.name || h.symbol,
      assetClass: h.assetClass,
      market,
      currency: lockedQuoteCurrency(market),
      marketValueTry: h.marketValueTry,
      defaultViewMode: isFund ? "area" : "candlestick",
    });
  }

  if (items.length === 0) {
    return { items: DEFAULT_CRYPTO_WATCHLIST, isUsingDefaults: true };
  }

  return { items, isUsingDefaults: false };
}

const DAY_MS = 86_400_000;

function candleTimeMs(time: string | number): number | null {
  if (typeof time === "number" && Number.isFinite(time)) {
    if (time > 1e12) return time;
    if (time > 1e9) return time * 1000;
    return null;
  }
  if (typeof time !== "string") return null;
  if (/^\d+$/.test(time)) return candleTimeMs(Number(time));
  const parsed = Date.parse(time);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Günlük serinin son iki kapanış farkı. Seçili grafik aralığının mumlarından okunmaz. */
export function changePctFromDailyCloses(
  points: ReadonlyArray<Pick<OhlcPoint, "close">>,
): string | null {
  if (points.length < 2) return null;
  const prev = points[points.length - 2];
  const last = points[points.length - 1];
  if (!prev || !last) return null;
  let lastDec: ReturnType<typeof toDecimal>;
  let prevDec: ReturnType<typeof toDecimal>;
  try {
    lastDec = toDecimal(String(last.close));
    prevDec = toDecimal(String(prev.close));
  } catch {
    return null;
  }
  if (!lastDec.isFinite() || !prevDec.isFinite() || !prevDec.gt(0) || lastDec.lte(0)) return null;
  return lastDec.minus(prevDec).div(prevDec).mul(100).toDecimalPlaces(2).toFixed(2);
}

/** Fallback modunda son 24s (yoksa en yakın iki kapanış) yüzdesini Decimal ile üretir. */
export function changePctFromCandles(
  points: ReadonlyArray<Pick<OhlcPoint, "time" | "close">>,
): string | null {
  if (points.length < 2) return null;
  const latest = points[points.length - 1];
  if (!latest) return null;
  let latestDec: ReturnType<typeof toDecimal>;
  try {
    latestDec = toDecimal(String(latest.close));
  } catch {
    return null;
  }
  if (!latestDec.isFinite() || latestDec.lte(0)) return null;

  let baseline = points[points.length - 2] ?? null;
  const latestMs = candleTimeMs(latest.time);
  if (latestMs !== null) {
    const target = latestMs - DAY_MS;
    let best: (typeof points)[number] | null = null;
    let bestMs = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < points.length - 1; i += 1) {
      const point = points[i];
      if (!point) continue;
      const ms = candleTimeMs(point.time);
      if (ms === null || ms > target) continue;
      if (ms >= bestMs) {
        bestMs = ms;
        best = point;
      }
    }
    if (best) baseline = best;
  }
  if (!baseline) return null;
  let baseDec: ReturnType<typeof toDecimal>;
  try {
    baseDec = toDecimal(String(baseline.close));
  } catch {
    return null;
  }
  if (!baseDec.isFinite() || !baseDec.gt(0)) return null;
  return latestDec.minus(baseDec).div(baseDec).mul(100).toDecimalPlaces(2).toFixed(2);
}

export function portfolioChartStatusBadge(input: {
  isCrypto: boolean;
  cryptoStatus: CryptoFeedStatus;
  hasPoints: boolean;
  isLoading: boolean;
}): { label: string; tone: "live" | "connecting" | "fallback" } {
  if (input.isCrypto) {
    return { label: cryptoFeedStatusLabel(input.cryptoStatus), tone: input.cryptoStatus };
  }
  if (input.hasPoints) {
    return { label: "Güncel", tone: "live" };
  }
  return { label: "Bekleniyor", tone: input.isLoading ? "connecting" : "fallback" };
}

interface HistoryApiResponse {
  found: boolean;
  defaultChartMode?: ChartViewMode;
  source?: string;
  points: OhlcPoint[];
}

export function usePortfolioChartFeed(
  holdings: ReadonlyArray<HoldingRecord>,
  usdTryRate: string,
  focusedSymbol?: string | null,
) {
  const { items: watchlist, isUsingDefaults } = useMemo(
    () => buildPortfolioWatchlist(holdings),
    [holdings],
  );

  const [selectedSymbol, setSelectedSymbol] = useState<string>(
    () => watchlist[0]?.symbol ?? "BTCUSDT",
  );
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("1A");
  const [historyPoints, setHistoryPoints] = useState<OhlcPoint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [dailyChange24h, setDailyChange24h] = useState<string | null>(null);
  const seriesKeyRef = useRef<string>("");

  useEffect(() => {
    if (!focusedSymbol) return;
    const clean = focusedSymbol.trim().toUpperCase();
    const match = watchlist.find(
      (item) =>
        item.symbol.toUpperCase() === clean ||
        item.rawSymbol.toUpperCase() === clean,
    );
    if (match) {
      setSelectedSymbol(match.symbol);
    }
  }, [focusedSymbol, watchlist]);

  const activeItem = useMemo(
    () => watchlist.find((item) => item.symbol === selectedSymbol) ?? watchlist[0]!,
    [watchlist, selectedSymbol],
  );

  const hasCryptoHolding = useMemo(
    () =>
      holdings.some((h) => {
        if (h.assetClass !== "CRYPTO") return false;
        try {
          return toDecimal(h.quantity).gt(0);
        } catch {
          return false;
        }
      }),
    [holdings],
  );
  const isCrypto = activeItem.market === "CRYPTO";
  const cryptoFeed = useCryptoLiveFeed(usdTryRate, activeItem.symbol, isCrypto && hasCryptoHolding);

  useEffect(() => {
    const controller = new AbortController();
    const seriesKey = `${activeItem.market}:${activeItem.symbol}:${timeframe}`;
    const seriesChanged = seriesKeyRef.current !== seriesKey;
    seriesKeyRef.current = seriesKey;
    if (seriesChanged) {
      setHistoryPoints([]);
      setHistoryLoading(true);
    }

    const url = `/api/market-prices/history?symbol=${encodeURIComponent(
      activeItem.symbol,
    )}&market=${encodeURIComponent(activeItem.market)}&timeframe=${encodeURIComponent(timeframe)}`;

    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as HistoryApiResponse;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data?.found && Array.isArray(data.points) && data.points.length > 0) {
          setHistoryPoints(data.points);
        } else if (seriesChanged) {
          setHistoryPoints([]);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && seriesChanged) {
          setHistoryPoints([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setHistoryLoading(false);
        }
      });

    return () => controller.abort();
  }, [activeItem.symbol, activeItem.market, timeframe]);

  useEffect(() => {
    if (isCrypto) {
      return;
    }
    const controller = new AbortController();
    const url = `/api/market-prices/history?symbol=${encodeURIComponent(
      activeItem.symbol,
    )}&market=${encodeURIComponent(activeItem.market)}&timeframe=1Y`;

    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as HistoryApiResponse;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setDailyChange24h(
          data?.found && Array.isArray(data.points) ? changePctFromDailyCloses(data.points) : null,
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDailyChange24h(null);
        }
      });

    return () => controller.abort();
  }, [activeItem.symbol, activeItem.market, isCrypto]);

  const points = useMemo(() => {
    if (isCrypto && historyPoints.length > 0 && Number(cryptoFeed.priceUsd) > 0) {
      return updateLatestCandle(historyPoints, cryptoFeed.priceUsd);
    }
    return historyPoints;
  }, [isCrypto, historyPoints, cryptoFeed.priceUsd]);

  const statusBadge = useMemo(
    () =>
      portfolioChartStatusBadge({
        isCrypto,
        cryptoStatus: cryptoFeed.status,
        hasPoints: points.length > 0,
        isLoading: historyLoading,
      }),
    [isCrypto, cryptoFeed.status, historyLoading, points.length],
  );

  const change24hPct = isCrypto ? cryptoFeed.change24hPct : (dailyChange24h ?? "0.00");

  const subtitle = isCrypto
    ? `24s Değişim: %${change24hPct}`
    : `${activeItem.name} • 24s Değişim: %${change24hPct}`;

  return {
    watchlist,
    isUsingDefaults,
    activeItem,
    selectedSymbol: activeItem.symbol,
    setSelectedSymbol,
    timeframe,
    setTimeframe,
    points,
    historyLoading,
    statusBadge,
    subtitle,
    change24hPct,
    isCrypto,
    cryptoFeed,
  };
}
