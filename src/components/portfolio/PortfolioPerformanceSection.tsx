"use client";

import React, { useEffect, useMemo, useState } from "react";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { PortfolioBenchmarkCompareCard } from "@/components/charts/PortfolioBenchmarkCompareCard";
import { useRealPortfolioHistory } from "@/components/charts/useRealPortfolioHistory";
import { CategoryValuationSummaryStrip } from "@/components/dashboard/OverviewCurveSummaryStrip";
import { RealPerformanceInflationCard } from "@/components/dashboard/RealPerformanceInflationCard";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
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
  type PortfolioFilterId,
} from "@/core/finance";
import {
  groupPortfolioHoldings,
  listOpenCategoryValuations,
} from "@/core/finance/portfolioGrouping";

export interface PortfolioPerformanceSectionProps {
  financialXRay: FinancialXRayResult;
  besBreakdown?: BesNetWorthBreakdown | null;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  portfolioOhlcPoints?: ReadonlyArray<OhlcPoint>;
  portfolioHistoryLoading?: boolean;
  currentPortfolioTry?: string;
  portfolioTimeframe: ChartTimeframe;
  onPortfolioTimeframeChange: (tf: ChartTimeframe) => void;
  holdings?: ReadonlyArray<HoldingRecord>;
  allocation: PortfolioAllocationSummary;
  onOpenPortfolioTab?: () => void;
  onOpenTradeSheet?: () => void;
  portfolios?: ReadonlyArray<CustomPortfolio>;
  activePortfolioId?: PortfolioFilterId;
}

const curveChipClass = (active: boolean) =>
  `kr-filter-chip kr-touch-target shrink-0 whitespace-nowrap ${active ? "is-selected" : ""}`;

/**
 * Varlıklarım sekmesi altında Portföy Değer Eğrisi, Benchmark Kıyaslaması,
 * Gerçek Performans & Enflasyon ve Varlık Sınıfı Dağılımı kartlarını sunar.
 */
export function PortfolioPerformanceSection({
  financialXRay,
  besBreakdown = null,
  displayCurrency,
  usdTryRate,
  portfolioOhlcPoints = [],
  portfolioHistoryLoading = false,
  currentPortfolioTry,
  portfolioTimeframe,
  onPortfolioTimeframeChange,
  holdings = [],
  allocation,
  onOpenPortfolioTab,
  onOpenTradeSheet,
  portfolios = [],
  activePortfolioId,
}: PortfolioPerformanceSectionProps) {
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

  const uniqueAssetCount = useMemo(
    () =>
      groupPortfolioHoldings(holdings, { consolidateBySymbol: true }).reduce(
        (acc, item) => acc + item.holdingCount,
        0,
      ),
    [holdings],
  );

  return (
    <section
      aria-label={tr.overview.performanceSectionTitle}
      data-testid="portfolio-performance-section"
      className="kr-surface min-w-0 space-y-4 pt-2"
    >
      <div className="min-w-0">
        <p className="kr-eyebrow">{tr.overview.performanceSectionEyebrow}</p>
        <h2 className="kr-card-serif-title">{tr.overview.performanceSectionTitle}</h2>
      </div>

      {/* Portföy Değer Eğrisi + Benchmark */}
      <section
        aria-label={tr.overview.portfolioCurveAria}
        data-testid="overview-primary-visuals"
        data-overview-card="true"
        className="min-w-0 space-y-4"
      >
        <LightweightMarketChart
          eyebrow={tr.overview.curveEyebrow}
          title={tr.overview.portfolioCurveTitle}
          subtitle={
            selectedCategory
              ? `${selectedCategory.label} ${tr.overview.portfolioCurveCategorySuffix}`
              : tr.overview.portfolioCurveDefaultSubtitle
          }
          points={curvePoints}
          loading={curveLoading}
          currency={displayCurrency}
          height={180}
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
                    toDecimal(categoryHistory.metrics.valueChangePct).abs().gte(500) ? (
                      <span className="text-slate-500">(nakit girişi dahil)</span>
                    ) : (
                      <span>
                        (
                        <MaskedMetric
                          value={categoryHistory.metrics.valueChangePct}
                          isPercentage
                        />
                        )
                      </span>
                    )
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

      {/* Gerçek Performans & Enflasyon */}
      <RealPerformanceInflationCard
        xray={financialXRay}
        displayCurrency={displayCurrency}
        usdTryRate={usdTryRate}
        holdings={holdings}
      />

      {/* Varlık Sınıfı Dağılımı */}
      <div data-overview-card="true" className="min-w-0">
        <AssetAllocationCard
          summary={allocation}
          netBasisTry={financialXRay.netWorthTry}
          unvestedBesTry={besBreakdown?.unvestedStateContributionTry}
          uniqueAssetCount={uniqueAssetCount}
          onAddAsset={onOpenTradeSheet ?? onOpenPortfolioTab ?? (() => {})}
        />
      </div>
    </section>
  );
}
