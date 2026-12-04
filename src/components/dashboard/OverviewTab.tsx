"use client";

import React from "react";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import type {
  CryptoStreamSymbol,
  UseCryptoLiveFeedResult,
} from "@/components/charts/useCryptoLiveFeed";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import type { DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import type {
  ChartTimeframe,
  FinancialXRayResult,
  OhlcPoint,
  PreparedChartSeries,
} from "@/core/finance";

export interface OverviewTabProps {
  financialXRay: FinancialXRayResult;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  displayPortfolio: string;
  displayFireTarget: string;
  displayNetCashflow: string;
  savingsRatePct: string;
  fireYearsPart: number | null;
  fireMonthsPart: number | null;
  fireProgressPct: string;
  portfolioOhlcPoints: ReadonlyArray<OhlcPoint>;
  portfolioTimeframe: ChartTimeframe;
  onPortfolioTimeframeChange: (tf: ChartTimeframe) => void;
  cryptoFeed: UseCryptoLiveFeedResult;
  cryptoOhlcPoints: ReadonlyArray<OhlcPoint>;
  cryptoTimeframe: ChartTimeframe;
  onCryptoTimeframeChange: (tf: ChartTimeframe) => void;
  fireSeries: PreparedChartSeries;
  allocationSeries: PreparedChartSeries;
  onOpenPortfolioTab: () => void;
  onOpenFireTab: () => void;
}

/**
 * Calm Fintech Ana Ekran ("Ozet") sekmesi:
 * Finansal Rontgen, Portfoy Deger Egrisi, Canli Kripto Grafigi ve FIRE projeksiyonu.
 */
export function OverviewTab({
  financialXRay,
  displayCurrency,
  usdTryRate,
  displayPortfolio,
  displayFireTarget,
  displayNetCashflow,
  savingsRatePct,
  fireYearsPart,
  fireMonthsPart,
  fireProgressPct,
  portfolioOhlcPoints,
  portfolioTimeframe,
  onPortfolioTimeframeChange,
  cryptoFeed,
  cryptoOhlcPoints,
  cryptoTimeframe,
  onCryptoTimeframeChange,
  fireSeries,
  allocationSeries,
  onOpenPortfolioTab,
  onOpenFireTab,
}: OverviewTabProps) {
  return (
    <div className="space-y-4">
      <FinancialXRayCard
        xray={financialXRay}
        displayCurrency={displayCurrency}
        usdTryRate={usdTryRate}
      />

      <section className="grid gap-3 md:grid-cols-3">
        <div className="kr-card p-4">
          <p className="text-xs uppercase text-slate-600">Toplam Portföy</p>
          <p className="kr-tabular mt-1 text-xl font-semibold text-slate-900">
            <MaskedAmount amount={displayPortfolio} currency={displayCurrency} />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            FIRE Hedefi: <MaskedAmount amount={displayFireTarget} currency={displayCurrency} />
          </p>
        </div>

        <div className="kr-card p-4">
          <p className="text-xs uppercase text-slate-600">Net Nakit Akışı</p>
          <p className="kr-tabular mt-1 text-xl font-semibold text-slate-900">
            <MaskedAmount amount={displayNetCashflow} currency={displayCurrency} />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            Tasarruf Oranı:{" "}
            <MaskedMetric value={savingsRatePct} isPercentage maskWhenPrivate={false} />
          </p>
        </div>

        <div className="kr-card p-4">
          <p className="text-xs uppercase text-slate-600">Tahmini FIRE Süresi</p>
          <p className="kr-tabular mt-1 text-xl font-semibold text-slate-900">
            {fireYearsPart !== null
              ? `${fireYearsPart} Yıl ${fireMonthsPart ?? 0} Ay`
              : "Ulaşılamıyor"}
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            İlerleme:{" "}
            <MaskedMetric value={fireProgressPct} isPercentage maskWhenPrivate={false} />
          </p>
        </div>
      </section>

      <section className="flex flex-wrap gap-2">
        <button type="button" onClick={onOpenPortfolioTab} className="kr-btn-primary">
          + Varlık Ekle
        </button>
        <button
          type="button"
          onClick={onOpenFireTab}
          className="kr-touch-target rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          + Gelir / Gider Ekle
        </button>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <LightweightMarketChart
          title="Portföy Değer Eğrisi"
          subtitle="Calm Fintech etkileşimli portföy performansı"
          points={portfolioOhlcPoints}
          currency={displayCurrency}
          timeframe={portfolioTimeframe}
          onTimeframeChange={onPortfolioTimeframeChange}
          defaultViewMode="area"
        />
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
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <FinancialChartCard
          title="FIRE Portföy Projeksiyonu"
          series={fireSeries}
          currency="TRY"
        />
        <FinancialChartCard
          title="Portföy Dağılım Grafiği"
          series={allocationSeries}
          currency="TRY"
        />
      </section>
    </div>
  );
}
