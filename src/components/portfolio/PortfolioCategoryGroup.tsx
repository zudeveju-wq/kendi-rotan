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
} from "@/core/finance";
import { buildFundFilterBuckets, FundContractFilterBar, type FundFilterKey } from "./FundContractFilterBar";
import { HoldingListRow } from "./HoldingListRow";
import {
  metricTone,
  signedPctLabel,
  type MetricTone,
  type PortfolioViewMode,
} from "./portfolioPresentation";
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
}: PortfolioCategoryGroupProps) {
  const safePortfolios = useMemo(
    () => (portfolios && portfolios.length > 1 ? sanitizeCustomPortfolios(portfolios) : []),
    [portfolios],
  );
  const fallbackPortfolioId =
    safePortfolios.length > 0 ? resolveFallbackPortfolioId(safePortfolios) : "";
  const { isPrivacyMode } = usePrivacy();
  const [fundFilter, setFundFilter] = useState<FundFilterKey>("ALL");
  const groupPnlDec = toDecimal(group.pnlTry);
  const isGroupPositive = groupPnlDec.gte(0);
  const valueMode = viewMode === "value";

  const localDailyReport = useMemo(
    () =>
      dailyPerformance ??
      calculatePortfolioDailyPerformance(group.holdings, dailyChanges, {
        displayCurrency,
        usdTryRate,
      }),
    [dailyChanges, dailyPerformance, displayCurrency, group.holdings, usdTryRate],
  );
  const dailyCurrency = localDailyReport.currency;
  const groupDaily = localDailyReport.byAssetClass.get(group.assetClass) ?? null;
  const groupDailyTone: MetricTone = groupDaily ? metricTone(groupDaily.dailyChangePct) : "flat";
  const groupDailyPositivePrefix =
    groupDaily && !isPrivacyMode && toDecimal(groupDaily.dailyDelta).gt(0) ? "+" : "";

  const fundBuckets = useMemo(
    () => (group.assetClass === "FUND" ? buildFundFilterBuckets(group.holdings, besContracts) : []),
    [besContracts, group.assetClass, group.holdings],
  );

  const effectiveFundFilter: FundFilterKey =
    fundFilter === "ALL" || fundBuckets.length < 2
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
        ? group.holdings
        : (fundBuckets.find((b) => b.key === effectiveFundFilter)?.holdings ?? group.holdings),
    [effectiveFundFilter, fundBuckets, group.holdings],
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
            <span className="truncate text-sm font-semibold text-slate-900">{group.label}</span>
            <span className="kr-badge-neutral kr-tabular shrink-0 text-[11px]">
              {group.holdingCount} varlık
            </span>
          </div>

          {valueMode ? (
            <p
              data-testid={`category-group-pnl-${group.assetClass}`}
              className="kr-tabular flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600"
            >
              <span>Pay %{group.allocationPct}</span>
              <span aria-hidden="true">·</span>
              <span
                data-testid={`category-group-daily-${group.assetClass}`}
                className="font-semibold"
                style={{
                  color: groupDaily ? toneTextColor(groupDailyTone) : "var(--text-secondary)",
                }}
              >
                {tr.portfolio.todayLabel}{" "}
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
                Net K/Z <MaskedAmount amount={group.pnlTry} currency="TRY" /> (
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
          {valueMode ? (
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
          {group.assetClass === "FUND" && fundBuckets.length >= 2 ? (
            <FundContractFilterBar
              buckets={fundBuckets}
              totalCount={group.holdings.length}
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
                groupTotalValueTry={group.totalValueTry}
                isSingleInCategory={group.holdings.length === 1}
                totalPortfolioTry={totalPortfolioTry}
                usdTryRate={usdTryRate}
                viewMode={viewMode}
                dailyCurrency={dailyCurrency}
                holdingDaily={localDailyReport.byHoldingId.get(holding.id) ?? null}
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
