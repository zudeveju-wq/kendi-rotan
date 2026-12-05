"use client";

import React, { useState } from "react";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import type {
  CryptoStreamSymbol,
  UseCryptoLiveFeedResult,
} from "@/components/charts/useCryptoLiveFeed";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import type { DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { StackedAllocationCard } from "@/components/portfolio/StackedAllocationCard";
import type {
  BesNetWorthBreakdown,
  ChartTimeframe,
  FinancialXRayResult,
  OhlcPoint,
  PortfolioAllocationSummary,
  PreparedChartSeries,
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
  hasCryptoHoldings: boolean;
  cryptoFeed: UseCryptoLiveFeedResult;
  cryptoOhlcPoints: ReadonlyArray<OhlcPoint>;
  cryptoTimeframe: ChartTimeframe;
  onCryptoTimeframeChange: (tf: ChartTimeframe) => void;
  fireSeries: PreparedChartSeries;
  allocation: PortfolioAllocationSummary;
  onOpenPortfolioTab: () => void;
  onOpenFireTab: () => void;
  onOpenTradeSheet?: () => void;
  onOpenCashflowSheet?: () => void;
}

/**
 * Calm Fintech Ana Ekran ("Özet") sekmesi:
 * Finansal Röntgen, 2 Dokunuşlu Giriş, Portföy Değer Eğrisi,
 * Kripto odağına göre Canlı Kripto Grafiği, FIRE projeksiyonu ve Yatay Dağılım Çubuğu.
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
  hasCryptoHoldings,
  cryptoFeed,
  cryptoOhlcPoints,
  cryptoTimeframe,
  onCryptoTimeframeChange,
  fireSeries,
  allocation,
  onOpenPortfolioTab,
  onOpenFireTab,
  onOpenTradeSheet,
  onOpenCashflowSheet,
}: OverviewTabProps) {
  const [isCryptoOpen, setIsCryptoOpen] = useState(false);
  const showCryptoChart = hasCryptoHoldings || isCryptoOpen;

  const cryptoChartNode = (
    <LightweightMarketChart
      title={`Canlı Kripto — ${cryptoFeed.label}`}
      subtitle={`24s Değişim: %${cryptoFeed.change24hPct}`}
      points={cryptoOhlcPoints}
      currency="USD"
      timeframe={cryptoTimeframe}
      onTimeframeChange={onCryptoTimeframeChange}
      defaultViewMode="candlestick"
      statusBadge={{
        label: cryptoFeed.sourceLabel,
        tone: cryptoFeed.status,
      }}
      headerRightSlot={
        <div
          role="group"
          aria-label="Kripto enstrüman seçimi"
          className="flex flex-wrap gap-1.5"
        >
          {(["BTCUSDT", "ETHUSDT", "SOLUSDT"] as CryptoStreamSymbol[]).map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => cryptoFeed.setSymbol(sym)}
              aria-pressed={cryptoFeed.symbol === sym}
              data-testid={`crypto-symbol-${sym}`}
              className={`kr-touch-target rounded-md border px-3 text-xs font-semibold ${
                cryptoFeed.symbol === sym
                  ? "kr-chip-active"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {sym.replace("USDT", "")}
            </button>
          ))}
          {cryptoFeed.status === "fallback" ? (
            <button
              type="button"
              onClick={cryptoFeed.retryLive}
              className="kr-touch-target rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Yeniden Bağlan
            </button>
          ) : null}
        </div>
      }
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

      <section className={hasCryptoHoldings ? "grid gap-4 lg:grid-cols-2" : "space-y-4"}>
        <LightweightMarketChart
          title="Portföy Değer Eğrisi"
          subtitle="Calm Fintech etkileşimli portföy performansı"
          points={portfolioOhlcPoints}
          currency={displayCurrency}
          timeframe={portfolioTimeframe}
          onTimeframeChange={onPortfolioTimeframeChange}
          defaultViewMode="area"
        />

        {hasCryptoHoldings ? (
          cryptoChartNode
        ) : (
          <div className="kr-card p-3 space-y-3" data-testid="crypto-watch-card">
            <button
              type="button"
              data-testid="crypto-watch-toggle"
              aria-expanded={isCryptoOpen}
              onClick={() => setIsCryptoOpen((prev) => !prev)}
              className="kr-touch-target flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-semibold text-slate-900 hover:bg-slate-100"
            >
              <span>Canlı Piyasa İzle — Kripto (BTC / ETH / SOL)</span>
              <span className="text-xs font-medium text-slate-600">
                {isCryptoOpen ? "Gizle" : "Göster"}
              </span>
            </button>
            {showCryptoChart ? cryptoChartNode : null}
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
