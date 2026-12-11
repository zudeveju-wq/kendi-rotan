"use client";

import React, { useEffect, useMemo, useState } from "react";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { PortfolioBenchmarkCompareCard } from "@/components/charts/PortfolioBenchmarkCompareCard";
import type { UseCryptoLiveFeedResult } from "@/components/charts/useCryptoLiveFeed";
import { useRealPortfolioHistory } from "@/components/charts/useRealPortfolioHistory";
import { buildHumanOverviewSummary } from "@/components/dashboard/dashboardInsights";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { MarketRefreshBadge } from "@/components/dashboard/MarketRefreshBadge";
import { RealPerformanceInflationCard } from "@/components/dashboard/RealPerformanceInflationCard";
import { OnboardingGuideCard } from "@/components/help/OnboardingGuideCard";
import type { MarketSyncInfo } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import {
  computeBesStateVestingRatio,
  toDecimal,
  type AssetClass,
  type BesNetWorthBreakdown,
  type ChartTimeframe,
  type CustomPortfolio,
  type FinancialXRayResult,
  type OhlcPoint,
  type PortfolioAllocationSummary,
  type PortfolioDailyPerformanceSummary,
  type PortfolioFilterId,
  type PreparedChartSeries,
} from "@/core/finance";
import {
  listOpenCategoryValuations,
  type CategoryValuationSummary,
} from "@/core/finance/portfolioGrouping";

export interface OverviewTabProps {
  financialXRay: FinancialXRayResult;
  besBreakdown?: BesNetWorthBreakdown | null;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  displayNetCashflow: string;
  savingsRatePct: string;
  quickEntrySlot?: React.ReactNode;
  portfolioOhlcPoints?: ReadonlyArray<OhlcPoint>;
  portfolioHistoryLoading?: boolean;
  currentPortfolioTry?: string;
  portfolioTimeframe: ChartTimeframe;
  onPortfolioTimeframeChange: (tf: ChartTimeframe) => void;
  holdings?: ReadonlyArray<HoldingRecord>;
  focusedChartSymbol?: string | null;
  hasCryptoHoldings?: boolean;
  cryptoFeed?: UseCryptoLiveFeedResult;
  cryptoOhlcPoints?: ReadonlyArray<OhlcPoint>;
  cryptoTimeframe?: ChartTimeframe;
  onCryptoTimeframeChange?: (tf: ChartTimeframe) => void;
  fireSeries?: PreparedChartSeries;
  allocation: PortfolioAllocationSummary;
  onOpenPortfolioTab: () => void;
  onOpenFireTab: () => void;
  onOpenTradeSheet?: () => void;
  onOpenCashflowSheet?: () => void;
  marketSyncInfo?: MarketSyncInfo;
  onRefreshMarketPrices?: () => void | Promise<void>;
  hasCashflows?: boolean;
  dailySummary?: PortfolioDailyPerformanceSummary | null;
  portfolios?: ReadonlyArray<CustomPortfolio>;
  activePortfolioId?: PortfolioFilterId;
}

const curveChipClass = (active: boolean) =>
  `kr-touch-target shrink-0 whitespace-nowrap rounded-md border px-3 text-xs font-semibold ${
    active ? "kr-chip-active" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
  }`;

export function CategoryValuationSummaryStrip({
  valueTry,
  costTry,
  pnlTry,
  pnlPct,
}: Pick<CategoryValuationSummary, "valueTry" | "costTry" | "pnlTry" | "pnlPct">) {
  const positive = toDecimal(pnlTry).gte(0);
  return (
    <p
      data-testid="category-valuation-summary"
      className="kr-tabular mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600"
    >
      <span>
        {tr.overview.valuationSummaryValue} <MaskedAmount amount={valueTry} currency="TRY" />
      </span>
      <span>
        {tr.overview.valuationSummaryCost} <MaskedAmount amount={costTry} currency="TRY" />
      </span>
      <span
        data-testid="category-valuation-pnl"
        className="font-semibold"
        style={{ color: positive ? "var(--positive-text)" : "var(--negative-text)" }}
      >
        {tr.overview.valuationSummaryPnl} <MaskedAmount amount={pnlTry} currency="TRY" /> (
        <MaskedMetric value={pnlPct} isPercentage maskWhenPrivate={false} />)
      </span>
    </p>
  );
}

/**
 * Özet sekmesi ("ilk 3 saniye" Calm Fintech):
 * Tam 4 ana kart:
 * 1) Net Varlık
 * 2) Portföy Değer Eğrisi (yalnızca Alan / Çizgi)
 * 3) Gerçek Performans & Enflasyon
 * 4) Varlık Sınıfı Dağılımı
 */
export function OverviewTab({
  financialXRay,
  besBreakdown = null,
  displayCurrency,
  usdTryRate,
  displayNetCashflow,
  savingsRatePct,
  portfolioOhlcPoints = [],
  portfolioHistoryLoading = false,
  currentPortfolioTry,
  portfolioTimeframe,
  onPortfolioTimeframeChange,
  holdings = [],
  allocation,
  onOpenPortfolioTab,
  onOpenFireTab,
  onOpenTradeSheet,
  onOpenCashflowSheet,
  marketSyncInfo,
  onRefreshMarketPrices,
  hasCashflows = false,
  dailySummary = null,
  portfolios = [],
  activePortfolioId,
}: OverviewTabProps) {
  const [curveCategory, setCurveCategory] = useState<AssetClass | "ALL">("ALL");
  const categories = useMemo(() => listOpenCategoryValuations(holdings), [holdings]);
  const selectedCategory =
    curveCategory === "ALL"
      ? null
      : (categories.find((item) => item.assetClass === curveCategory) ?? null);

  useEffect(() => {
    if (curveCategory !== "ALL" && !selectedCategory) setCurveCategory("ALL");
  }, [curveCategory, selectedCategory]);

  const liveHistory = currentPortfolioTry !== undefined;
  const besStateVestingRatio = useMemo(
    () => (selectedCategory ? "1" : computeBesStateVestingRatio(besBreakdown)),
    [besBreakdown, selectedCategory],
  );
  const categoryHistory = useRealPortfolioHistory({
    holdings,
    timeframe: portfolioTimeframe,
    currentPortfolioTry: selectedCategory?.valueTry ?? currentPortfolioTry ?? "0",
    usdTryRate,
    displayCurrency,
    assetClassFilter: selectedCategory?.assetClass ?? "ALL",
    besStateVestingRatio,
  });
  const curvePoints = liveHistory ? categoryHistory.points : portfolioOhlcPoints;
  const curveLoading = liveHistory ? categoryHistory.loading : portfolioHistoryLoading;
  const showFlowSummary = liveHistory && categoryHistory.metrics.hasCapitalFlows;

  const humanSummary = useMemo(
    () =>
      buildHumanOverviewSummary({
        allocation,
        netWorthTry: financialXRay.netWorthTry,
        totalCostTry: financialXRay.ownContributionTry,
      }),
    [allocation, financialXRay.netWorthTry, financialXRay.ownContributionTry],
  );

  return (
    <div className="min-w-0 space-y-4" data-testid="overview-tab-root">
      {onRefreshMarketPrices ? (
        <div className="flex min-w-0 max-w-full justify-end">
          <MarketRefreshBadge
            statusMessage={marketSyncInfo?.statusMessage ?? null}
            loading={Boolean(marketSyncInfo?.loading)}
            onRefresh={onRefreshMarketPrices}
          />
        </div>
      ) : null}

      <OnboardingGuideCard
        hasHoldings={holdings.length > 0}
        hasCashflows={hasCashflows}
        onOpenTradeSheet={onOpenTradeSheet}
        onOpenCashflowSheet={onOpenCashflowSheet}
        onOpenPortfolioTab={onOpenPortfolioTab}
        onOpenFireTab={onOpenFireTab}
      />

      {/* 1. Net Varlık */}
      <FinancialXRayCard
        xray={financialXRay}
        besBreakdown={besBreakdown}
        displayCurrency={displayCurrency}
        usdTryRate={usdTryRate}
        netCashflowDisplay={displayNetCashflow}
        savingsRatePct={savingsRatePct}
        dailySummary={dailySummary}
        humanSummary={humanSummary}
      />

      {/* 2. Portföy Değer Eğrisi */}
      <section
        aria-label={tr.overview.portfolioCurveAria}
        data-testid="overview-primary-visuals"
        data-overview-card="true"
        className="min-w-0"
      >
        <LightweightMarketChart
          title={tr.overview.portfolioCurveTitle}
          subtitle={
            selectedCategory
              ? `${selectedCategory.label} ${tr.overview.portfolioCurveCategorySuffix}`
              : tr.overview.portfolioCurveDefaultSubtitle
          }
          points={curvePoints}
          loading={curveLoading}
          currency={displayCurrency}
          timeframe={portfolioTimeframe}
          onTimeframeChange={onPortfolioTimeframeChange}
          defaultViewMode="area"
          allowedViewModes={["area", "line"]}
          leadingSlot={
            <>
              <div
                role="group"
                aria-label={tr.overview.curveCategoryFilterAria}
                data-testid="portfolio-curve-category-filter"
                className="mb-3 flex gap-1.5 overflow-x-auto"
              >
                <button
                  type="button"
                  data-testid="portfolio-curve-filter-ALL"
                  aria-pressed={curveCategory === "ALL"}
                  onClick={() => setCurveCategory("ALL")}
                  className={curveChipClass(curveCategory === "ALL")}
                >
                  {tr.common.all}
                </button>
                {categories.map((item) => (
                  <button
                    key={item.assetClass}
                    type="button"
                    data-testid={`portfolio-curve-filter-${item.assetClass}`}
                    aria-pressed={curveCategory === item.assetClass}
                    onClick={() => setCurveCategory(item.assetClass)}
                    className={curveChipClass(curveCategory === item.assetClass)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {selectedCategory ? <CategoryValuationSummaryStrip {...selectedCategory} /> : null}
            </>
          }
          showRangeMinMaxBar
          periodChangePctOverride={showFlowSummary ? categoryHistory.metrics.twrReturnPct : undefined}
          periodChangeLabel={showFlowSummary ? "Piyasa Getirisi (TWR)" : undefined}
          footerSlot={
            showFlowSummary ? (
              <div
                data-testid="portfolio-curve-flow-summary"
                className="kr-tabular mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600"
              >
                <span>
                  Değer Değişimi:{" "}
                  <strong className="font-semibold text-slate-800">
                    <MaskedAmount
                      amount={categoryHistory.metrics.valueChangeAmount ?? "0"}
                      currency={displayCurrency}
                    />
                  </strong>{" "}
                  {categoryHistory.metrics.valueChangePct !== null ? (
                    <span>
                      (
                      <MaskedMetric
                        value={categoryHistory.metrics.valueChangePct}
                        isPercentage
                      />
                      )
                    </span>
                  ) : null}
                </span>
                <span>
                  Net Giriş/Çıkış:{" "}
                  <strong className="font-semibold text-slate-800">
                    <MaskedAmount
                      amount={categoryHistory.metrics.netCapitalFlow}
                      currency={displayCurrency}
                    />
                  </strong>
                </span>
              </div>
            ) : undefined
          }
        />
        <PortfolioBenchmarkCompareCard
          portfolioPoints={curvePoints}
          timeframe={portfolioTimeframe}
          portfolioScopeLabel={selectedCategory ? selectedCategory.label : undefined}
          holdings={holdings}
          usdTryRate={usdTryRate}
          displayCurrency={displayCurrency}
          currentPortfolioTry={currentPortfolioTry}
          besStateVestingRatio={besStateVestingRatio}
          customPortfolios={portfolios}
          activePortfolioId={activePortfolioId}
        />
      </section>

      {/* 3. Gerçek Performans & Enflasyon */}
      <RealPerformanceInflationCard
        xray={financialXRay}
        displayCurrency={displayCurrency}
        usdTryRate={usdTryRate}
        holdings={holdings}
      />

      {/* 4. Varlık Sınıfı Dağılımı */}
      <div data-overview-card="true" className="min-w-0">
        <AssetAllocationCard
          summary={allocation}
          onAddAsset={onOpenTradeSheet ?? onOpenPortfolioTab}
        />
      </div>

      <p data-testid="overview-legal-disclaimer" className="text-center text-[11px] text-slate-500">
        {trLegal.shortDisclaimer}
      </p>
    </div>
  );
}
