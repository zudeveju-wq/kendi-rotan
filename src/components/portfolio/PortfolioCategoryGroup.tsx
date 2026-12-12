"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { tr } from "@/content/tr";
import {
  calculatePortfolioDailyPerformance,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type BesContract,
  type CustomPortfolio,
  type DailyDisplayCurrency,
  type PortfolioDailyPerformanceReport,
  type PortfolioHoldingGroup,
  type PortfolioSortKey,
} from "@/core/finance";
import { resolveCategoryChangeLabel } from "@/core/market/marketStatusBadge";
import {
  buildCategoryPortfolioBuckets,
  CategoryPortfolioFilterBar,
} from "./CategoryPortfolioFilterBar";
import { buildFundFilterBuckets, FundContractFilterBar, type FundFilterKey } from "./FundContractFilterBar";
import { HoldingListRow } from "./HoldingListRow";
import {
  formatSharePctLabel,
  metricTone,
  signedPctLabel,
  type MetricTone,
  type PortfolioViewMode,
} from "./portfolioPresentation";
import type { CategoryPortfolioSelection } from "./allocationChartHelpers";
import { EMPTY_DAILY_CHANGE_INDEX, type DailyChangeIndex } from "./useDailyMarketChanges";

export interface PortfolioCategoryGroupProps {
  group: PortfolioHoldingGroup<HoldingRecord>;
  isExpanded?: boolean;
  onToggle: () => void;
  sparklines?: Record<string, number[]>;
  onSelectDetail: (id: string) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  onOpenChart?: (symbol: string) => void;
  viewMode?: PortfolioViewMode;
  usdTryRate?: string;
  totalPortfolioTry?: string;
  besContracts?: readonly BesContract[];
  dailyChanges?: DailyChangeIndex;
  displayCurrency?: DailyDisplayCurrency;
  dailyPerformance?: PortfolioDailyPerformanceReport;
  portfolios?: readonly CustomPortfolio[];
  onMoveHoldingPortfolio?: (holdingId: string, targetPortfolioId: string) => void;
  rawScopedHoldings?: ReadonlyArray<HoldingRecord>;
  isAllPortfolios?: boolean;
  sortBy?: PortfolioSortKey;
  suppressHeaderValue?: boolean;
  onCategoryPortfolioChange?: (
    assetClass: PortfolioHoldingGroup<HoldingRecord>["assetClass"],
    selection: CategoryPortfolioSelection | null,
  ) => void;
}

function toneTextColor(tone: MetricTone): string {
  return tone === "positive"
    ? "var(--positive-text)"
    : tone === "negative"
      ? "var(--negative-text)"
      : "var(--text-secondary)";
}

export function PortfolioCategoryGroup({
  group,
  isExpanded = false,
  onToggle,
  onSelectDetail,
  viewMode = "value",
  usdTryRate,
  totalPortfolioTry,
  besContracts = [],
  dailyChanges = EMPTY_DAILY_CHANGE_INDEX,
  displayCurrency = "TRY",
  dailyPerformance,
  portfolios,
  onMoveHoldingPortfolio,
  rawScopedHoldings,
  isAllPortfolios = false,
  sortBy = "value_desc",
  suppressHeaderValue = false,
  onCategoryPortfolioChange,
}: PortfolioCategoryGroupProps) {
  const safePortfolios = useMemo(
    () => (portfolios && portfolios.length > 1 ? sanitizeCustomPortfolios(portfolios) : []),
    [portfolios],
  );
  const fallbackPortfolioId =
    safePortfolios.length > 0 ? resolveFallbackPortfolioId(safePortfolios) : "";
  const { isPrivacyMode } = usePrivacy();
  const [portfolioFilter, setPortfolioFilter] = useState<string>("ALL");
  const [fundFilter, setFundFilter] = useState<FundFilterKey>("ALL");
  const groupPnlDec = toDecimal(group.pnlTry);
  const isGroupPositive = groupPnlDec.gte(0);
  const valueMode = viewMode === "value";
  const sessionMeta = useMemo(
    () => resolveCategoryChangeLabel(group.assetClass),
    [group.assetClass],
  );

  const portfolioBuckets = useMemo(
    () =>
      isAllPortfolios && safePortfolios.length > 1 && rawScopedHoldings
        ? buildCategoryPortfolioBuckets(rawScopedHoldings, group.assetClass, safePortfolios, sortBy)
        : [],
    [group.assetClass, isAllPortfolios, rawScopedHoldings, safePortfolios, sortBy],
  );

  const effectivePortfolioFilter =
    portfolioFilter === "ALL" || portfolioBuckets.length < 2
      ? "ALL"
      : portfolioBuckets.some((bucket) => bucket.portfolioId === portfolioFilter)
        ? portfolioFilter
        : "ALL";

  useEffect(() => {
    if (
      portfolioFilter !== "ALL" &&
      !portfolioBuckets.some((bucket) => bucket.portfolioId === portfolioFilter)
    ) {
      setPortfolioFilter("ALL");
    }
  }, [portfolioBuckets, portfolioFilter]);

  const activePortfolioBucket =
    effectivePortfolioFilter === "ALL"
      ? null
      : portfolioBuckets.find((bucket) => bucket.portfolioId === effectivePortfolioFilter) ?? null;

  const handleSelectCategoryPortfolio = (nextId: string | "ALL") => {
    setPortfolioFilter(nextId);
    if (!onCategoryPortfolioChange) return;
    if (nextId === "ALL") {
      onCategoryPortfolioChange(group.assetClass, null);
      return;
    }
    const found = portfolioBuckets.find((b) => b.portfolioId === nextId);
    onCategoryPortfolioChange(
      group.assetClass,
      found
        ? { assetClass: group.assetClass, portfolioId: found.portfolioId, portfolioName: found.portfolioName }
        : null,
    );
  };

  const baseHoldings = activePortfolioBucket ? activePortfolioBucket.holdings : group.holdings;

  const localDailyReport = useMemo(
    () =>
      dailyPerformance ??
      calculatePortfolioDailyPerformance(group.holdings, dailyChanges, {
        displayCurrency,
        usdTryRate,
      }),
    [dailyChanges, dailyPerformance, displayCurrency, group.holdings, usdTryRate],
  );
  const rowDailyReport = useMemo(
    () =>
      activePortfolioBucket
        ? calculatePortfolioDailyPerformance(activePortfolioBucket.holdings, dailyChanges, {
            displayCurrency,
            usdTryRate,
          })
        : localDailyReport,
    [activePortfolioBucket, dailyChanges, displayCurrency, localDailyReport, usdTryRate],
  );
  const dailyCurrency = localDailyReport.currency;
  const groupDaily = localDailyReport.byAssetClass.get(group.assetClass) ?? null;
  const groupDailyTone: MetricTone = groupDaily ? metricTone(groupDaily.dailyChangePct) : "flat";
  const groupDailyPositivePrefix =
    groupDaily && !isPrivacyMode && toDecimal(groupDaily.dailyDelta).gt(0) ? "+" : "";

  const showFundContractFilter = group.assetClass === "FUND" && portfolioBuckets.length < 2;
  const fundBuckets = useMemo(
    () => (showFundContractFilter ? buildFundFilterBuckets(baseHoldings, besContracts) : []),
    [baseHoldings, besContracts, showFundContractFilter],
  );

  const effectiveFundFilter: FundFilterKey =
    !showFundContractFilter || fundFilter === "ALL" || fundBuckets.length < 2
      ? "ALL"
      : fundBuckets.some((bucket) => bucket.key === fundFilter)
        ? fundFilter
        : "ALL";

  useEffect(() => {
    if (fundFilter !== "ALL" && !fundBuckets.some((bucket) => bucket.key === fundFilter)) {
      setFundFilter("ALL");
    }
  }, [fundBuckets, fundFilter]);

  const displayedHoldings = useMemo(
    () =>
      effectiveFundFilter === "ALL"
        ? baseHoldings
        : (fundBuckets.find((b) => b.key === effectiveFundFilter)?.holdings ?? baseHoldings),
    [baseHoldings, effectiveFundFilter, fundBuckets],
  );

  return (
    <section
      data-testid={`category-group-${group.assetClass}`}
      data-view-mode={viewMode}
      className="kr-market-group overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        data-testid={`category-group-toggle-${group.assetClass}`}
        onClick={onToggle}
        className="kr-accordion-trigger border-0"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span
                data-testid={`category-session-dot-${group.assetClass}`}
                data-session-open={sessionMeta.isOpen ? "true" : "false"}
                title={sessionMeta.statusTitle}
                aria-label={sessionMeta.statusTitle}
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: sessionMeta.isOpen ? "var(--positive)" : "var(--text-secondary)",
                  opacity: sessionMeta.isOpen ? 1 : 0.6,
                }}
              />
              <span className="truncate text-sm font-semibold text-slate-900">{group.label}</span>
            </span>
            <span
              data-testid={`category-open-count-${group.assetClass}`}
              data-count={group.holdingCount}
              className="kr-badge-neutral kr-tabular shrink-0 whitespace-nowrap text-[11px]"
            >
              {group.holdingCount} varlık
            </span>
          </div>

          {valueMode ? (
            <p
              data-testid={`category-group-pnl-${group.assetClass}`}
              className="kr-tabular flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-medium text-slate-600"
            >
              <span>Pay {formatSharePctLabel(group.allocationPct)}</span>
              <span
                data-testid={`category-group-daily-${group.assetClass}`}
                className="font-semibold"
                style={{
                  color: groupDaily ? toneTextColor(groupDailyTone) : "var(--text-secondary)",
                }}
              >
                {sessionMeta.label}{" "}
                {groupDaily ? (
                  <>
                    {signedPctLabel(groupDaily.dailyChangePct)} ({groupDailyPositivePrefix}
                    <MaskedAmount amount={groupDaily.dailyDelta} currency={dailyCurrency} />)
                  </>
                ) : (
                  tr.portfolio.dailyUnavailable
                )}
              </span>
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span
                data-testid={`category-group-pnl-${group.assetClass}`}
                className="kr-tabular rounded px-1.5 py-0.5 text-xs font-semibold"
                style={{
                  color: isGroupPositive ? "var(--positive-text)" : "var(--negative-text)",
                  backgroundColor: isGroupPositive ? "var(--positive-soft)" : "var(--negative-soft)",
                }}
              >
                Net K/Z {!isPrivacyMode && groupPnlDec.gt(0) ? "+" : ""}
                <MaskedAmount amount={group.pnlTry} currency="TRY" /> (
                {!isPrivacyMode && toDecimal(group.pnlPct).gt(0) ? "+" : ""}
                <MaskedMetric value={group.pnlPct} isPercentage maskWhenPrivate={false} />)
              </span>
              {groupDaily ? (
                <span
                  data-testid={`category-group-daily-${group.assetClass}`}
                  className="kr-tabular text-xs font-semibold"
                  style={{ color: toneTextColor(groupDailyTone) }}
                >
                  {tr.portfolio.todayLabel} {groupDailyPositivePrefix}
                  <MaskedAmount amount={groupDaily.dailyDelta} currency={dailyCurrency} /> (
                  {signedPctLabel(groupDaily.dailyChangePct)})
                </span>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {valueMode && !suppressHeaderValue ? (
            <span className="kr-tabular whitespace-nowrap text-sm font-bold text-slate-900">
              <MaskedAmount amount={group.totalValueTry} currency="TRY" />
            </span>
          ) : null}
          <span className="kr-accordion-chevron" aria-hidden="true">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </div>
      </button>

      {isExpanded ? (
        <>
          {portfolioBuckets.length >= 2 ? (
            <CategoryPortfolioFilterBar
              assetClass={group.assetClass}
              assetClassLabel={group.label}
              totalCount={group.holdingCount}
              buckets={portfolioBuckets}
              selectedPortfolioId={effectivePortfolioFilter}
              onSelectPortfolio={handleSelectCategoryPortfolio}
              dailyChanges={dailyChanges}
              displayCurrency={displayCurrency}
              usdTryRate={usdTryRate}
            />
          ) : null}
          {showFundContractFilter && fundBuckets.length >= 2 ? (
            <FundContractFilterBar
              buckets={fundBuckets}
              totalCount={baseHoldings.length}
              selectedKey={effectiveFundFilter}
              onSelect={setFundFilter}
            />
          ) : null}
          <ul className="kr-holding-list">
            {displayedHoldings.map((holding) => (
              <HoldingListRow
                key={holding.id}
                holding={holding}
                groupLabel={group.label}
                groupTotalValueTry={
                  activePortfolioBucket ? activePortfolioBucket.totalValueTry : group.totalValueTry
                }
                isSingleInCategory={baseHoldings.length === 1}
                totalPortfolioTry={totalPortfolioTry}
                usdTryRate={usdTryRate}
                viewMode={viewMode}
                dailyCurrency={rowDailyReport.currency}
                holdingDaily={rowDailyReport.byHoldingId.get(holding.id) ?? null}
                safePortfolios={safePortfolios}
                fallbackPortfolioId={fallbackPortfolioId}
                onSelectDetail={onSelectDetail}
                onMoveHoldingPortfolio={onMoveHoldingPortfolio}
              />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
