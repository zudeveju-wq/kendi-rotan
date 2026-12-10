"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { CHART_INTERVAL_LABELS } from "@/core/finance";
import { LightweightMarketChart } from "./LightweightMarketChart";
import { usePortfolioChartFeed } from "./usePortfolioChartFeed";

export interface PortfolioWatchlistChartProps {
  holdings: ReadonlyArray<HoldingRecord>;
  usdTryRate: string;
  focusedSymbol?: string | null;
}

const SCROLL_STEP_PX = 160;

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
  const stripRef = useRef<HTMLDivElement | null>(null);
  const activeChipRef = useRef<HTMLButtonElement | null>(null);
  const skipInitialChipScrollRef = useRef(true);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const feed = usePortfolioChartFeed(holdings, usdTryRate, focusedSymbol);

  const updateScrollOverflow = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollLeft(el.scrollLeft > 1);
    setCanScrollRight(maxScroll > 1 && el.scrollLeft < maxScroll - 1);
  }, []);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollLeft = 0;
    updateScrollOverflow();
  }, [updateScrollOverflow]);

  useEffect(() => {
    updateScrollOverflow();
    const el = stripRef.current;
    if (!el) return;

    const onResize = () => updateScrollOverflow();
    window.addEventListener("resize", onResize);
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateScrollOverflow())
        : null;
    observer?.observe(el);

    return () => {
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
    };
  }, [feed.watchlist.length, updateScrollOverflow]);

  useEffect(() => {
    if (focusedSymbol && wrapperRef.current && typeof wrapperRef.current.scrollIntoView === "function") {
      wrapperRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [focusedSymbol]);

  useEffect(() => {
    if (skipInitialChipScrollRef.current) {
      skipInitialChipScrollRef.current = false;
      return;
    }
    const strip = stripRef.current;
    const chip = activeChipRef.current;
    if (!strip || !chip) return;
    const chipLeft = chip.offsetLeft;
    const chipRight = chipLeft + chip.offsetWidth;
    const viewLeft = strip.scrollLeft;
    const viewRight = viewLeft + strip.clientWidth;
    if (chipLeft < viewLeft) {
      strip.scrollLeft = chipLeft;
    } else if (chipRight > viewRight) {
      strip.scrollLeft = Math.max(0, chipRight - strip.clientWidth);
    }
    updateScrollOverflow();
  }, [feed.activeItem.symbol, updateScrollOverflow]);

  const scrollStripBy = (delta: number) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, el.scrollLeft + delta);
    updateScrollOverflow();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = stripRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      if (e.cancelable) {
        e.preventDefault();
      }
      el.scrollLeft += e.deltaY;
      updateScrollOverflow();
    }
  };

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
        showRangeMinMaxBar
        headerRightSlot={
          <div className="flex min-w-0 items-center gap-1">
            {canScrollLeft ? (
              <button
                type="button"
                aria-label="Önceki semboller"
                data-testid="watchlist-scroll-left"
                onClick={() => scrollStripBy(-SCROLL_STEP_PX)}
                className="kr-touch-target flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-100"
              >
                ‹
              </button>
            ) : null}

            <div className="relative min-w-0 flex-1 overflow-hidden">
              <div
                ref={stripRef}
                role="group"
                aria-label="Portföy varlık grafik seçimi"
                data-testid="watchlist-symbol-group"
                onScroll={updateScrollOverflow}
                onWheel={handleWheel}
                className="flex flex-nowrap gap-1.5 overflow-x-auto scroll-smooth scrollbar-none"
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
                    className="kr-touch-target shrink-0 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Yeniden Bağlan
                  </button>
                ) : null}
              </div>

              {canScrollLeft ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-4"
                  style={{ background: "linear-gradient(to right, var(--bg-surface-1), transparent)" }}
                />
              ) : null}
              {canScrollRight ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-4"
                  style={{ background: "linear-gradient(to left, var(--bg-surface-1), transparent)" }}
                />
              ) : null}
            </div>

            {canScrollRight ? (
              <button
                type="button"
                aria-label="Sonraki semboller"
                data-testid="watchlist-scroll-right"
                onClick={() => scrollStripBy(SCROLL_STEP_PX)}
                className="kr-touch-target flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-100"
              >
                ›
              </button>
            ) : null}
          </div>
        }
      />
    </div>
  );
}
