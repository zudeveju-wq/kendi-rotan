"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ChartRangeMinMaxBar } from "@/components/charts/ChartRangeMinMaxBar";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { PortfolioWatchlistChart } from "@/components/charts/PortfolioWatchlistChart";
import type { UseCryptoLiveFeedResult } from "@/components/charts/useCryptoLiveFeed";
import { useRealPortfolioHistory } from "@/components/charts/useRealPortfolioHistory";
import { buildHumanOverviewSummary } from "@/components/dashboard/dashboardInsights";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { MarketRefreshBadge } from "@/components/dashboard/MarketRefreshBadge";
import { OnboardingGuideCard } from "@/components/help/OnboardingGuideCard";
import type { MarketSyncInfo } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { tr } from "@/content/tr";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import {
  toDecimal,
  type AssetClass,
  type BesNetWorthBreakdown,
  type ChartTimeframe,
  type FinancialXRayResult,
  type OhlcPoint,
  type PortfolioAllocationSummary,
  type PortfolioDailyPerformanceSummary,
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
  fireSeries: PreparedChartSeries;
  allocation: PortfolioAllocationSummary;
  onOpenPortfolioTab: () => void;
  onOpenFireTab: () => void;
  onOpenTradeSheet?: () => void;
  onOpenCashflowSheet?: () => void;
  marketSyncInfo?: MarketSyncInfo;
  onRefreshMarketPrices?: () => void | Promise<void>;
  hasCashflows?: boolean;
  dailySummary?: PortfolioDailyPerformanceSummary | null;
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
      className="kr-tabular mb-3 flex flex-wrap items-center gap-x-2 text-xs text-slate-600"
    >
      <span>{tr.overview.valuationSummaryValue} <MaskedAmount amount={valueTry} currency="TRY" /></span>
      <span aria-hidden="true">•</span>
      <span>{tr.overview.valuationSummaryCost} <MaskedAmount amount={costTry} currency="TRY" /></span>
      <span aria-hidden="true">•</span>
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
  portfolioOhlcPoints = [],
  portfolioHistoryLoading = false,
  currentPortfolioTry,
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
  marketSyncInfo,
  onRefreshMarketPrices,
  hasCashflows = false,
  dailySummary = null,
}: OverviewTabProps) {
  const [isWatchlistOpen, setIsWatchlistOpen] = useState(false);
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [curveCategory, setCurveCategory] = useState<AssetClass | "ALL">("ALL");
  const categories = useMemo(() => listOpenCategoryValuations(holdings), [holdings]);
  const selectedCategory =
    curveCategory === "ALL" ? null : (categories.find((item) => item.assetClass === curveCategory) ?? null);

  useEffect(() => {
    if (curveCategory !== "ALL" && !selectedCategory) setCurveCategory("ALL");
  }, [curveCategory, selectedCategory]);

  const liveHistory = currentPortfolioTry !== undefined;
  const categoryHistory = useRealPortfolioHistory({
    holdings,
    timeframe: portfolioTimeframe,
    currentPortfolioTry: selectedCategory?.valueTry ?? currentPortfolioTry ?? "0",
    usdTryRate,
    displayCurrency,
    assetClassFilter: selectedCategory?.assetClass ?? "ALL",
  });
  const curvePoints = liveHistory ? categoryHistory.points : portfolioOhlcPoints;
  const curveLoading = liveHistory ? categoryHistory.loading : portfolioHistoryLoading;

  const humanSummary = useMemo(
    () =>
      buildHumanOverviewSummary({
        allocation,
        netWorthTry: financialXRay.netWorthTry,
        totalCostTry: financialXRay.ownContributionTry,
      }),
    [allocation, financialXRay.netWorthTry, financialXRay.ownContributionTry],
  );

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
        <span>{tr.overview.cryptoWatchToggleTitle}</span>
        <span className="text-xs font-medium text-slate-600">
          {isWatchlistOpen ? tr.common.hide : tr.common.show}
        </span>
      </button>
      {isWatchlistOpen ? watchlistNode : null}
    </div>
  );

  return (
    <div className="min-w-0 space-y-4">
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
      <AssetAllocationCard
        summary={allocation}
        onAddAsset={onOpenTradeSheet ?? onOpenPortfolioTab}
      />

      <section
        aria-label={tr.overview.portfolioCurveAria}
        data-testid="overview-primary-visuals"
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
            footerSlot={<ChartRangeMinMaxBar points={curvePoints} currency={displayCurrency} />}
          />
      </section>

      <section
        aria-label={tr.overview.quickActionsAria}
        data-testid="overview-action-strip"
        className="kr-card grid min-w-0 grid-cols-2 gap-2 p-3 sm:flex sm:flex-wrap sm:items-center"
      >
        <button
          type="button"
          data-testid="overview-add-asset-btn"
          onClick={onOpenTradeSheet ?? onOpenPortfolioTab}
          className="kr-btn-primary kr-touch-btn kr-tabular col-span-2 sm:col-span-1"
        >
          {tr.overview.addAssetBtn}
        </button>
        <button
          type="button"
          data-testid="overview-add-cashflow-btn"
          onClick={onOpenCashflowSheet ?? onOpenFireTab}
          aria-label={tr.overview.addCashflowAria}
          className="kr-touch-target kr-tabular rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          {tr.overview.addCashflowBtn}
        </button>
        <button
          type="button"
          data-testid="overview-quick-entry-toggle"
          aria-expanded={quickEntryOpen}
          aria-controls="overview-quick-entry-panel"
          onClick={() => setQuickEntryOpen((prev) => !prev)}
          className="kr-touch-target kr-tabular rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          {tr.overview.quickEntryBtn}
        </button>
      </section>
      <div id="overview-quick-entry-panel" hidden={!quickEntryOpen}>
        {quickEntryOpen ? quickEntrySlot : null}
      </div>

      <section
        aria-label={tr.overview.secondaryBlockAria}
        data-testid="overview-secondary-block"
        className="grid min-w-0 gap-4 lg:grid-cols-2"
      >
        <div className="min-w-0">{marketBlock}</div>
        <div className="min-w-0">
          <FinancialChartCard title={tr.overview.fireProjectionTitle} series={fireSeries} currency="TRY" />
        </div>
      </section>
    </div>
  );
}
