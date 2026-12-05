"use client";

import React, { useMemo, useState } from "react";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { PortfolioWatchlistChart } from "@/components/charts/PortfolioWatchlistChart";
import type { UseCryptoLiveFeedResult } from "@/components/charts/useCryptoLiveFeed";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { StackedAllocationCard } from "@/components/portfolio/StackedAllocationCard";
import {
  toDecimal,
  type BesNetWorthBreakdown,
  type ChartTimeframe,
  type FinancialXRayResult,
  type OhlcPoint,
  type PortfolioAllocationSummary,
  type PreparedChartSeries,
} from "@/core/finance";

export interface OverviewTabProps {
  financialXRay: FinancialXRayResult;
  besBreakdown?: BesNetWorthBreakdown | null;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  displayNetCashflow: string;
  savingsRatePct: string;
  quickEntrySlot?: React.ReactNode;
  portfolioOhlcPoints: ReadonlyArray<OhlcPoint>;
  portfolioHistoryLoading?: boolean;
  portfolioTimeframe: ChartTimeframe;
  onPortfolioTimeframeChange: (tf: ChartTimeframe) => void;
  holdings?: ReadonlyArray<HoldingRecord>;
  focusedChartSymbol?: string | null;
  hasCryptoHoldings?: boolean;
  cryptoFeed?: UseCryptoLiveFeedResult;
  cryptoOhlcPoints?: ReadonlyArray<OhlcPoint>;
  cryptoTimeframe?: ChartTimeframe;
  onCryptoTimeframeChange?: (tf: ChartTimeframe) => void;
  fireSeries: PreparedChartSeries;
  allocation: PortfolioAllocationSummary;
  onOpenPortfolioTab: () => void;
  onOpenFireTab: () => void;
  onOpenTradeSheet?: () => void;
  onOpenCashflowSheet?: () => void;
}

/**
 * Özet sekmesi ("ilk 3 saniye"):
 * Finansal Röntgen, dağılım + değer eğrisi, kompakt aksiyon şeridi,
 * ardından piyasa grafiği ve FIRE projeksiyonu.
 */
export function OverviewTab({
  financialXRay,
  besBreakdown = null,
  displayCurrency,
  usdTryRate,
  displayNetCashflow,
  savingsRatePct,
  quickEntrySlot,
  portfolioOhlcPoints,
  portfolioHistoryLoading = false,
  portfolioTimeframe,
  onPortfolioTimeframeChange,
  holdings = [],
  focusedChartSymbol = null,
  fireSeries,
  allocation,
  onOpenPortfolioTab,
  onOpenFireTab,
  onOpenTradeSheet,
  onOpenCashflowSheet,
}: OverviewTabProps) {
  const [isWatchlistOpen, setIsWatchlistOpen] = useState(false);
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);

  const hasWatchableHoldings = useMemo(
    () =>
      holdings.some((h) => {
        if (h.assetClass === "TL_CASH") return false;
        try {
          return toDecimal(h.quantity).gt(0);
        } catch {
          return false;
        }
      }),
    [holdings],
  );

  const showWatchlistDirectly = hasWatchableHoldings || Boolean(focusedChartSymbol);

  const watchlistNode = (
    <PortfolioWatchlistChart
      holdings={holdings}
      usdTryRate={usdTryRate}
      focusedSymbol={focusedChartSymbol}
    />
  );

  const marketBlock = showWatchlistDirectly ? (
    watchlistNode
  ) : (
    <div className="kr-card min-w-0 space-y-3 p-3" data-testid="crypto-watch-card">
      <button
        type="button"
        data-testid="crypto-watch-toggle"
        aria-expanded={isWatchlistOpen}
        onClick={() => setIsWatchlistOpen((prev) => !prev)}
        className="kr-touch-target flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-semibold text-slate-900 hover:bg-slate-100"
      >
        <span>Canlı Piyasa İzle — Kripto (BTC / ETH / SOL)</span>
        <span className="text-xs font-medium text-slate-600">{isWatchlistOpen ? "Gizle" : "Göster"}</span>
      </button>
      {isWatchlistOpen ? watchlistNode : null}
    </div>
  );

  return (
    <div className="min-w-0 space-y-4">
      <FinancialXRayCard
        xray={financialXRay}
        besBreakdown={besBreakdown}
        displayCurrency={displayCurrency}
        usdTryRate={usdTryRate}
        netCashflowDisplay={displayNetCashflow}
        savingsRatePct={savingsRatePct}
      />

      <section
        aria-label="Portföy dağılımı ve değer eğrisi"
        data-testid="overview-primary-visuals"
        className="grid min-w-0 gap-4 lg:grid-cols-2"
      >
        <div className="min-w-0">
          <StackedAllocationCard summary={allocation} />
        </div>
        <div className="min-w-0">
          <LightweightMarketChart
            title="Portföy Değer Eğrisi"
            subtitle="Calm Fintech etkileşimli portföy performansı"
            points={portfolioOhlcPoints}
            loading={portfolioHistoryLoading}
            currency={displayCurrency}
            timeframe={portfolioTimeframe}
            onTimeframeChange={onPortfolioTimeframeChange}
            defaultViewMode="area"
          />
        </div>
      </section>

      <section
        aria-label="Hızlı işlemler"
        data-testid="overview-action-strip"
        className="kr-card flex min-w-0 flex-wrap items-center gap-2 p-3"
      >
        <button
          type="button"
          data-testid="overview-add-asset-btn"
          onClick={onOpenTradeSheet ?? onOpenPortfolioTab}
          className="kr-btn-primary kr-tabular"
        >
          + Varlık Ekle
        </button>
        <button
          type="button"
          data-testid="overview-add-cashflow-btn"
          onClick={onOpenCashflowSheet ?? onOpenFireTab}
          aria-label="Gelir veya gider ekle"
          className="kr-touch-target kr-tabular rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          + Gelir / Gider
        </button>
        <button
          type="button"
          data-testid="overview-quick-entry-toggle"
          aria-expanded={quickEntryOpen}
          aria-controls="overview-quick-entry-panel"
          onClick={() => setQuickEntryOpen((prev) => !prev)}
          className="kr-touch-target kr-tabular rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          Hızlı Giriş
        </button>
      </section>
      <div id="overview-quick-entry-panel" hidden={!quickEntryOpen}>
        {quickEntryOpen ? quickEntrySlot : null}
      </div>

      <section
        aria-label="Piyasa grafiği ve FIRE projeksiyonu"
        data-testid="overview-secondary-block"
        className="grid min-w-0 gap-4 lg:grid-cols-2"
      >
        <div className="min-w-0">{marketBlock}</div>
        <div className="min-w-0">
          <FinancialChartCard title="FIRE Portföy Projeksiyonu" series={fireSeries} currency="TRY" />
        </div>
      </section>
    </div>
  );
}
