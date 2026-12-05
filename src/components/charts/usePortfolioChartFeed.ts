"use client";

import { useEffect, useMemo, useState } from "react";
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
import { useCryptoLiveFeed } from "./useCryptoLiveFeed";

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
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySource, setHistorySource] = useState<string | null>(null);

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

  const isCrypto = activeItem.market === "CRYPTO";
  const cryptoFeed = useCryptoLiveFeed(usdTryRate, activeItem.symbol, isCrypto);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoading(true);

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
        if (data?.found && Array.isArray(data.points)) {
          setHistoryPoints(data.points);
          setHistorySource(data.source ?? activeItem.market);
        } else {
          setHistoryPoints([]);
          setHistorySource(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHistoryPoints([]);
          setHistorySource(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setHistoryLoading(false);
        }
      });

    return () => controller.abort();
  }, [activeItem.symbol, activeItem.market, timeframe]);

  const points = useMemo(() => {
    if (isCrypto && historyPoints.length > 0 && Number(cryptoFeed.priceUsd) > 0) {
      return updateLatestCandle(historyPoints, cryptoFeed.priceUsd);
    }
    return historyPoints;
  }, [isCrypto, historyPoints, cryptoFeed.priceUsd]);

  const statusBadge: { label: string; tone: "live" | "connecting" | "fallback" } = useMemo(() => {
    if (isCrypto) {
      return { label: cryptoFeed.sourceLabel, tone: cryptoFeed.status };
    }
    if (historyLoading) {
      return { label: "Yükleniyor...", tone: "connecting" };
    }
    if (points.length > 0) {
      return {
        label: `Piyasa Verisi (${(historySource ?? activeItem.market).toUpperCase()})`,
        tone: "live",
      };
    }
    return { label: "Veri Bekleniyor", tone: "fallback" };
  }, [isCrypto, cryptoFeed.sourceLabel, cryptoFeed.status, historyLoading, points.length, historySource, activeItem.market]);

  const subtitle = isCrypto
    ? `24s Değişim: %${cryptoFeed.change24hPct}`
    : `${activeItem.name} • ${activeItem.market}`;

  return {
    watchlist,
    isUsingDefaults,
    activeItem,
    selectedSymbol: activeItem.symbol,
    setSelectedSymbol,
    timeframe,
    setTimeframe,
    points,
    statusBadge,
    subtitle,
    isCrypto,
    cryptoFeed,
  };
}
