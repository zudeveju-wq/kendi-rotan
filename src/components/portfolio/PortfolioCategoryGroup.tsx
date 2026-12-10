"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { tr } from "@/content/tr";
import {
  PRIVACY_MASK, calculatePortfolioDailyPerformance, isBefasStateContributionFund,
  resolveFallbackPortfolioId, sanitizeCustomPortfolios, toDecimal,
  type BesContract, type CustomPortfolio, type DailyDisplayCurrency,
  type PortfolioDailyPerformanceReport, type PortfolioHoldingGroup,
} from "@/core/finance";
import { buildFundFilterBuckets, FundContractFilterBar, type FundFilterKey } from "./FundContractFilterBar";
import {
  formatCompactPct, formatSharePctLabel, holdingCategorySharePct, holdingDisplaySymbol,
  holdingPortfolioSharePct, holdingQuoteSuffix, isHoldingPriceStale24h, metricTone,
  portfolioHoldingTitle, signedPctLabel, STALE_PRICE_LABEL, tryToUsd, unitPriceTry, unrealizedPnl,
  type MetricTone, type PortfolioViewMode,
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

function formatQty(raw: string): string {
  try { return toDecimal(raw).toDecimalPlaces(4).toString(); } catch { return raw; }
}

function toneTextColor(tone: MetricTone): string {
  return tone === "positive" ? "var(--positive-text)" : tone === "negative" ? "var(--negative-text)" : "var(--text-secondary)";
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
  const fallbackPortfolioId = safePortfolios.length > 0 ? resolveFallbackPortfolioId(safePortfolios) : "";
  const { isPrivacyMode } = usePrivacy();
  const [fundFilter, setFundFilter] = useState<FundFilterKey>("ALL");
  const groupPnlDec = toDecimal(group.pnlTry);
  const isGroupPositive = groupPnlDec.gte(0);
  const valueMode = viewMode === "value";

  const localDailyReport = useMemo(
    () =>
      dailyPerformance ??
      calculatePortfolioDailyPerformance(group.holdings, dailyChanges, { displayCurrency, usdTryRate }),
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
    if (fundFilter !== "ALL" && !fundBuckets.some((bucket) => bucket.key === fundFilter)) setFundFilter("ALL");
  }, [fundBuckets, fundFilter]);
  const displayedHoldings = useMemo(() => (
    effectiveFundFilter === "ALL" ? group.holdings : (fundBuckets.find((b) => b.key === effectiveFundFilter)?.holdings ?? group.holdings)
  ), [effectiveFundFilter, fundBuckets, group.holdings]);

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
            <span className="text-sm font-semibold text-slate-900">{group.label}</span>
            <span className="kr-badge-neutral kr-tabular text-[11px]">{group.holdingCount} varlık</span>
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
                style={{ color: groupDaily ? toneTextColor(groupDailyTone) : "var(--text-secondary)" }}
              >
                {tr.portfolio.todayLabel}{" "}
                {groupDaily ? (
                  <>
                    {signedPctLabel(groupDaily.dailyChangePct)} (
                    {groupDailyPositivePrefix}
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
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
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
            {displayedHoldings.map((holding) => {
            const pnl = unrealizedPnl(String(holding.marketValueTry), String(holding.costTry));
            const holdingDaily = localDailyReport.byHoldingId.get(holding.id) ?? null;
            const unit = unitPriceTry(String(holding.marketValueTry), String(holding.quantity));
            const title = portfolioHoldingTitle(holding.symbol, holding.name);
            const pnlTone = metricTone(pnl.pnlPct);
            const dailyTone: MetricTone = holdingDaily ? metricTone(holdingDaily.dailyChangePct) : "flat";
            const dailyPositivePrefix =
              holdingDaily && !isPrivacyMode && toDecimal(holdingDaily.dailyDelta).gt(0) ? "+" : "";
            const secondary = usdTryRate
              ? { amount: tryToUsd(String(holding.marketValueTry), usdTryRate), currency: "USD" as const }
              : { amount: unit, currency: "TRY" as const };
            const hasPositiveVal = toDecimal(holding.marketValueTry).gt(0);
            const portfolioShare = hasPositiveVal && totalPortfolioTry && toDecimal(totalPortfolioTry).gt(0)
              ? holdingPortfolioSharePct(String(holding.marketValueTry), totalPortfolioTry)
              : null;
            const categoryShare = hasPositiveVal && toDecimal(group.totalValueTry).gt(0)
              ? holdingCategorySharePct(String(holding.marketValueTry), group.totalValueTry)
              : null;
            const isSingleInCategory = group.holdings.length === 1;
            const constituentCount =
              (holding as HoldingRecord & { constituentHoldings?: HoldingRecord[] }).constituentHoldings?.length ?? 1;
            const isStalePrice = isHoldingPriceStale24h(holding);
            return (
              <li
                key={holding.id}
                data-testid={`holding-row-${holding.id}`}
                data-symbol={holding.symbol}
              >
                <button
                  type="button"
                  data-testid={`holding-detail-trigger-${holding.id}`}
                  onClick={() => onSelectDetail(holding.id)}
                  className="kr-holding-row"
                >
                  <span className="kr-holding-id">
                    <span className="kr-holding-id-text">
                      <span className="kr-holding-symbol-line">
                        <span className="kr-holding-symbol">{holdingDisplaySymbol(title.symbol)}</span>
                        <span className="kr-holding-quote">
                          {holdingQuoteSuffix(holding.assetClass, holding.currency)}
                        </span>
                      </span>
                      <span className="kr-holding-sub">
                        {title.secondaryName ? <span className="ml-2">{title.secondaryName}</span> : null}
                        <span className="kr-tabular">
                          {isPrivacyMode ? PRIVACY_MASK : formatQty(holding.quantity)} adet
                        </span>
                        {valueMode && toDecimal(unit).gt(0) ? (
                          <span className="kr-tabular ml-1.5 text-[11px] opacity-80" data-testid={`holding-unit-price-${holding.id}`}>
                            · <MaskedUnitPrice amount={unit} currency="TRY" />
                          </span>
                        ) : null}
                        {portfolioShare || categoryShare ? (
                          <span
                            data-testid={`holding-portfolio-share-${holding.id}`}
                            className="kr-tabular ml-1.5 text-[11px] font-medium opacity-85"
                          >
                            {isSingleInCategory && portfolioShare ? (
                              <>· {tr.portfolio.holdingSharePrefix} {formatSharePctLabel(portfolioShare)}</>
                            ) : (
                              <>
                                {portfolioShare ? `· ${tr.portfolio.holdingPortfolioShareLabel} %${formatCompactPct(portfolioShare)}` : ""}
                                {categoryShare ? ` · ${group.label} %${formatCompactPct(categoryShare)}` : ""}
                              </>
                            )}
                          </span>
                        ) : null}
                        {isBefasStateContributionFund(holding) ? (
                          <span data-testid={`holding-bes-state-badge-${holding.id}`} className="kr-badge-amber text-[11px]">
                            Devlet Katkısı (BEFAS)
                          </span>
                        ) : null}
                        {constituentCount > 1 ? (
                          <span data-testid={`holding-consolidated-badge-${holding.id}`} className="kr-badge-neutral text-[11px]">
                            {constituentCount} portföy
                          </span>
                        ) : null}
                        {isStalePrice ? (
                          <span data-testid={`holding-stale-price-${holding.id}`} className="kr-badge-amber text-[11px]">
                            {STALE_PRICE_LABEL}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </span>
                  <span className="kr-holding-value">
                    <span className="kr-tabular kr-holding-value-main">
                      <MaskedAmount amount={holding.marketValueTry} currency="TRY" className="kr-tabular" />
                    </span>
                    <span className="kr-tabular kr-holding-value-sub">
                      {usdTryRate
                        ? <MaskedAmount amount={secondary.amount} currency={secondary.currency} className="kr-tabular" />
                        : <MaskedUnitPrice amount={secondary.amount} currency={secondary.currency} className="kr-tabular" />}
                    </span>
                  </span>
                  <span className="kr-holding-pnl">
                    {valueMode ? (
                      <>
                        <span
                          data-testid={`holding-daily-pct-${holding.id}`}
                          data-tone={dailyTone}
                          className="kr-pnl-pill"
                        >
                          {holdingDaily ? signedPctLabel(holdingDaily.dailyChangePct) : tr.portfolio.dailyUnavailable}
                        </span>
                        <span
                          data-testid={`holding-daily-amt-${holding.id}`}
                          className="kr-tabular kr-holding-pnl-amt"
                          style={{ color: holdingDaily ? toneTextColor(dailyTone) : "var(--text-secondary)" }}
                        >
                          {holdingDaily ? (
                            <>
                              {dailyPositivePrefix}
                              <MaskedAmount amount={holdingDaily.dailyDelta} currency={dailyCurrency} className="kr-tabular" />
                            </>
                          ) : (
                            tr.portfolio.dailyUnavailable
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <span
                          data-testid={`holding-pnl-${holding.id}`}
                          data-tone={pnlTone}
                          className="kr-pnl-pill"
                        >
                          {signedPctLabel(pnl.pnlPct)}
                        </span>
                        <span
                          data-testid={`holding-pnl-amt-${holding.id}`}
                          className="kr-tabular kr-holding-pnl-amt"
                          style={{ color: toneTextColor(pnlTone) }}
                        >
                          <MaskedAmount amount={pnl.pnlTry} currency="TRY" className="kr-tabular" />
                        </span>
                        {holdingDaily ? (
                          <span
                            data-testid={`holding-pnl-daily-${holding.id}`}
                            className="kr-tabular text-[11px] font-medium"
                            style={{ color: toneTextColor(dailyTone) }}
                          >
                            {tr.portfolio.todayLabel} {dailyPositivePrefix}
                            <MaskedAmount amount={holdingDaily.dailyDelta} currency={dailyCurrency} className="kr-tabular" />{" "}
                            ({signedPctLabel(holdingDaily.dailyChangePct)})
                          </span>
                        ) : null}
                      </>
                    )}
                  </span>
                  {categoryShare !== null ? (
                    <span
                      role="progressbar"
                      aria-label={`${holdingDisplaySymbol(title.symbol)} ${tr.portfolio.holdingCategoryWeightAria}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={toDecimal(categoryShare).toNumber()}
                      data-testid={`holding-weight-bar-${holding.id}`}
                      className="col-span-full mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                    >
                      <span
                        data-testid={`holding-weight-fill-${holding.id}`}
                        className="block h-full rounded-full transition-all"
                        style={{ width: `${categoryShare}%`, backgroundColor: "var(--accent-primary)" }}
                      />
                    </span>
                  ) : null}
                </button>
                {onMoveHoldingPortfolio && safePortfolios.length > 1 && constituentCount <= 1 ? (
                  <div className="flex items-center justify-end gap-1.5 border-t border-slate-100 px-3 py-1 text-[11px] text-slate-600">
                    <span>{tr.customPortfolios.moveLabel}:</span>
                    <select
                      aria-label={`${holding.symbol} ${tr.customPortfolios.moveAria}`}
                      data-testid={`holding-move-portfolio-${holding.id}`}
                      value={holding.portfolioId && safePortfolios.some((p) => p.id === holding.portfolioId) ? holding.portfolioId : fallbackPortfolioId}
                      onChange={(e) => onMoveHoldingPortfolio(holding.id, e.target.value)}
                      className="input-field w-auto py-1 text-xs"
                    >
                      {safePortfolios.map((pf) => <option key={pf.id} value={pf.id}>{pf.name}</option>)}
                    </select>
                  </div>
                ) : null}
              </li>
            );
          })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
