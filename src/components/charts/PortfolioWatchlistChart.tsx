"use client";

import React, { useEffect, useRef } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { CHART_INTERVAL_LABELS } from "@/core/finance";
import { LightweightMarketChart } from "./LightweightMarketChart";
import { usePortfolioChartFeed } from "./usePortfolioChartFeed";

export interface PortfolioWatchlistChartProps {
  holdings: ReadonlyArray<HoldingRecord>;
  usdTryRate: string;
  focusedSymbol?: string | null;
}

/**
 * Portfoy varliklarindan (TL_CASH haric) otomatik beslenen gercek piyasa/fon grafigi.
 * Portfoy bos ise varsayilan BTCUSDT / ETHUSDT / SOLUSDT listesini gosterir.
 */
export function PortfolioWatchlistChart({
  holdings,
  usdTryRate,
  focusedSymbol,
}: PortfolioWatchlistChartProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const activeChipRef = useRef<HTMLButtonElement | null>(null);
  const feed = usePortfolioChartFeed(holdings, usdTryRate, focusedSymbol);

  useEffect(() => {
    if (focusedSymbol && wrapperRef.current && typeof wrapperRef.current.scrollIntoView === "function") {
      wrapperRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [focusedSymbol]);

  useEffect(() => {
    activeChipRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [feed.activeItem.symbol]);

  const { activeItem, watchlist } = feed;

  return (
    <div
      ref={wrapperRef}
      data-testid="portfolio-watchlist-chart"
      data-change-24h={feed.isCrypto ? feed.change24hPct : undefined}
      className="min-w-0 w-full overflow-hidden"
    >
      <LightweightMarketChart
        title={`Piyasa Grafiği — ${activeItem.displaySymbol}`}
        subtitle={feed.subtitle}
        points={feed.points}
        currency={activeItem.currency}
        showTryEquivalent={feed.isCrypto}
        usdTryRate={usdTryRate}
        timeframe={feed.timeframe}
        onTimeframeChange={feed.setTimeframe}
        defaultViewMode={activeItem.defaultViewMode}
        statusBadge={feed.statusBadge}
        loading={feed.historyLoading}
        intervalLabel={CHART_INTERVAL_LABELS[feed.timeframe]}
        headerRightSlot={
          <div
            role="group"
            aria-label="Portföy varlık grafik seçimi"
            data-testid="watchlist-symbol-group"
            className="flex flex-nowrap gap-1.5 overflow-x-auto scrollbar-none"
          >
            {watchlist.map((item) => {
              const isActive = item.symbol === activeItem.symbol;
              return (
                <button
                  key={`${item.market}-${item.symbol}`}
                  type="button"
                  ref={isActive ? activeChipRef : undefined}
                  onClick={() => feed.setSelectedSymbol(item.symbol)}
                  aria-pressed={isActive}
                  data-testid={`watchlist-symbol-${item.symbol}`}
                  className={`kr-touch-target shrink-0 whitespace-nowrap rounded-md border px-3 text-xs font-semibold ${
                    isActive
                      ? "kr-chip-active"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {item.displaySymbol}
                </button>
              );
            })}
            {feed.isCrypto && feed.cryptoFeed.status === "fallback" ? (
              <button
                type="button"
                onClick={feed.cryptoFeed.retryLive}
                className="kr-touch-target rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Yeniden Bağlan
              </button>
            ) : null}
          </div>
        }
      />
    </div>
  );
}
