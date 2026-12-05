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
 * Calm Fintech Ana Ekran ("Özet") sekmesi:
 * Finansal Röntgen, Hızlı Giriş, Portföy Değer Eğrisi,
 * Portföy Varlıklarından Otomatik Beslenen Piyasa Grafiği, FIRE projeksiyonu ve Dağılım Çubuğu.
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

  return (
    <div className="space-y-4">
      <FinancialXRayCard
        xray={financialXRay}
        besBreakdown={besBreakdown}
        displayCurrency={displayCurrency}
        usdTryRate={usdTryRate}
        netCashflowDisplay={displayNetCashflow}
        savingsRatePct={savingsRatePct}
      />

      <div className="space-y-3">
        {quickEntrySlot}

        <section
          aria-label="Hızlı işlemler"
          className="kr-card flex flex-wrap items-center justify-between gap-3 p-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Detaylı İşlem</h3>
            <p className="text-xs text-slate-600">
              Portföy alım-satım veya aylık nakit akışı ekleyin.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="overview-add-asset-btn"
              onClick={onOpenTradeSheet ?? onOpenPortfolioTab}
              className="kr-btn-primary"
            >
              + Varlık Ekle
            </button>
            <button
              type="button"
              data-testid="overview-add-cashflow-btn"
              onClick={onOpenCashflowSheet ?? onOpenFireTab}
              className="kr-touch-target rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              + Gelir / Gider Ekle
            </button>
          </div>
        </section>
      </div>

      <section className={showWatchlistDirectly ? "grid gap-4 lg:grid-cols-2" : "space-y-4"}>
        <LightweightMarketChart
          title="Portföy Değer Eğrisi"
          subtitle="Calm Fintech etkileşimli portföy performansı"
          points={portfolioOhlcPoints}
          currency={displayCurrency}
          timeframe={portfolioTimeframe}
          onTimeframeChange={onPortfolioTimeframeChange}
          defaultViewMode="area"
        />

        {showWatchlistDirectly ? (
          watchlistNode
        ) : (
          <div className="kr-card p-3 space-y-3" data-testid="crypto-watch-card">
            <button
              type="button"
              data-testid="crypto-watch-toggle"
              aria-expanded={isWatchlistOpen}
              onClick={() => setIsWatchlistOpen((prev) => !prev)}
              className="kr-touch-target flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-semibold text-slate-900 hover:bg-slate-100"
            >
              <span>Canlı Piyasa İzle — Kripto (BTC / ETH / SOL)</span>
              <span className="text-xs font-medium text-slate-600">
                {isWatchlistOpen ? "Gizle" : "Göster"}
              </span>
            </button>
            {isWatchlistOpen ? watchlistNode : null}
          </div>
        )}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <FinancialChartCard
          title="FIRE Portföy Projeksiyonu"
          series={fireSeries}
          currency="TRY"
        />
        <StackedAllocationCard summary={allocation} />
      </section>
    </div>
  );
}
