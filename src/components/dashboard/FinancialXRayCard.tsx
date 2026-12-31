"use client";

import React from "react";
import type { ActiveMonthCashflowSummary } from "@/components/dashboard/activeMonthCashflowSummary";
import {
  buildNetWorthExplanation,
  buildXRaySavingsExplanation,
} from "@/components/explanation/buildExplanations";
import { CalculationInfoButton } from "@/components/explanation/CalculationInfoButton";
import { tr } from "@/content/tr";
import { convertTryToDisplay, type DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { metricTone, signedPctLabel } from "@/components/portfolio/portfolioPresentation";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  formatApproxUsd,
  toDecimal,
  type BesNetWorthBreakdown,
  type FinancialXRayResult,
  type PortfolioDailyPerformanceSummary,
} from "@/core/finance";

export interface FinancialXRayCardProps {
  xray: FinancialXRayResult;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  netCashflowDisplay?: string;
  savingsRatePct?: string;
  savingsBreakdown?: ActiveMonthCashflowSummary;
  besBreakdown?: BesNetWorthBreakdown | null;
  dailySummary?: PortfolioDailyPerformanceSummary | null;
  humanSummary?: ReadonlyArray<string>;
  onOpenTradeSheet?: () => void;
  onOpenPortfolioTab?: () => void;
}

/**
 * Özet sekmesi 1. kartı (KR03-A Koyu Çam Hero):
 * Toplam net varlık, ≈ USD karşılığı, günlük değişim, BES/vadeli/borç notları ve aylık akış şeridi.
 */
export function FinancialXRayCard({
  xray,
  displayCurrency,
  usdTryRate,
  netCashflowDisplay,
  savingsRatePct,
  savingsBreakdown,
  besBreakdown = null,
  dailySummary,
  humanSummary = [],
  onOpenTradeSheet,
  onOpenPortfolioTab,
}: FinancialXRayCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const resolvedDaily = dailySummary ?? xray.dailyPerformance ?? null;
  const dailyTone = resolvedDaily ? metricTone(resolvedDaily.dailyChangePct) : "flat";
  const dailyClass =
    dailyTone === "positive" ? "kr-hero-pos" : dailyTone === "negative" ? "kr-hero-neg" : "";
  const dailyPlus =
    resolvedDaily && !isPrivacyMode && toDecimal(resolvedDaily.dailyDelta).gt(0) ? "+" : "";
  const displayNetWorth = convertTryToDisplay(xray.netWorthTry, displayCurrency, usdTryRate);
  const displayPnl = convertTryToDisplay(xray.marketGrowthTry, displayCurrency, usdTryRate);
  const approxUsdLabel = formatApproxUsd(xray.netWorthTry, usdTryRate, isPrivacyMode);
  const pnlTone = toDecimal(xray.marketGrowthTry).gt(0)
    ? "positive"
    : toDecimal(xray.marketGrowthTry).lt(0)
      ? "negative"
      : "neutral";
  const pnlClass =
    pnlTone === "positive" ? "kr-hero-pos" : pnlTone === "negative" ? "kr-hero-neg" : "";

  const netWorthPayload = buildNetWorthExplanation({
    xray,
    besBreakdown,
    displayCurrency,
    usdTryRate,
  });
  const savingsPayload = buildXRaySavingsExplanation(savingsBreakdown);

  return (
    <section
      aria-label={tr.overview.totalNetWorth}
      data-testid="financial-xray-card"
      data-kr-card="true"
      data-overview-card="true"
      className="kr-hero-card min-w-0"
    >
      <div className="kr-hero-topo" aria-hidden="true" />
      <div className="kr-hero-content">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="kr-eyebrow kr-eyebrow--hero">{tr.overview.totalNetWorth}</p>
            {besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0) ? (
              <p data-testid="xray-net-bes-label" className="kr-hero-meta text-[11px]">
                {tr.overview.netWorthExcludingUnvestedBes}
              </p>
            ) : null}
          </div>
          <span className="kr-hero-badge shrink-0">
            <span className="kr-status-dot" data-tone={xray.beatInflation ? "positive" : "neutral"} aria-hidden="true" />
            {xray.beatInflation ? tr.overview.xrayBadgeBeatInflation : tr.overview.xrayBadgeBalanced}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <p className="kr-hero-balance kr-tabular">
            <MaskedAmount amount={displayNetWorth} currency={displayCurrency} />
          </p>
          <CalculationInfoButton
            payload={netWorthPayload}
            tone="hero"
            testId="xray-net-worth-info-btn"
          />
        </div>

        <div className="kr-hero-meta flex flex-wrap items-center gap-x-3 gap-y-1">
          {displayCurrency === "TRY" && approxUsdLabel ? (
            <p
              data-testid="xray-approx-usd"
              data-privacy-masked={isPrivacyMode ? "true" : "false"}
              aria-label={tr.overviewPolish.approxUsdAria}
              className="kr-tabular"
            >
              {approxUsdLabel}
            </p>
          ) : (
            <p data-testid="xray-approx-try" className="kr-tabular">
              <MaskedAmount amount={xray.netWorthTry} currency="TRY" />
            </p>
          )}
          {resolvedDaily ? (
            <p data-testid="xray-daily-change" className="kr-tabular inline-flex items-center gap-1">
              <span>{tr.portfolio.todayLabel}</span>
              <span className={`font-semibold ${dailyClass}`}>
                <span data-testid="xray-daily-pct">{signedPctLabel(resolvedDaily.dailyChangePct)}</span>{" "}
                <span data-testid="xray-daily-amt">
                  ({dailyPlus}
                  <MaskedAmount amount={resolvedDaily.dailyDelta} currency={resolvedDaily.currency} />)
                </span>
              </span>
            </p>
          ) : null}
        </div>

        {besBreakdown?.hasStateContributionFunds ? (
          <p data-testid="xray-bes-vesting-note" className="kr-hero-meta kr-tabular text-[11px]">
            {tr.overview.grossLabel}{" "}
            <MaskedAmount
              amount={convertTryToDisplay(besBreakdown.grossPortfolioTry, displayCurrency, usdTryRate)}
              currency={displayCurrency}
            />{" "}
            · {tr.overview.unvestedBesLabel}{" "}
            <MaskedAmount
              amount={convertTryToDisplay(besBreakdown.unvestedStateContributionTry, displayCurrency, usdTryRate)}
              currency={displayCurrency}
            />
          </p>
        ) : null}

        {xray.termDepositActiveCount > 0 ? (
          <p data-testid="xray-term-deposit-note" className="kr-hero-meta kr-tabular text-[11px]">
            Vadeli Mevduat ({isPrivacyMode ? PRIVACY_MASK : xray.termDepositActiveCount}):{" "}
            <MaskedAmount
              amount={convertTryToDisplay(xray.termDepositTotalTry, displayCurrency, usdTryRate)}
              currency={displayCurrency}
            />{" "}
            · Vade Sonu Tahminî Net:{" "}
            <MaskedAmount
              amount={convertTryToDisplay(xray.termDepositMaturityNetInterestTry, displayCurrency, usdTryRate)}
              currency={displayCurrency}
            />
          </p>
        ) : null}

        {xray.debtActiveCount > 0 ? (
          <p data-testid="xray-debt-note" className="kr-hero-meta kr-tabular text-[11px]">
            Brüt:{" "}
            <MaskedAmount
              amount={convertTryToDisplay(xray.grossWorthTry, displayCurrency, usdTryRate)}
              currency={displayCurrency}
            />{" "}
            · Aktif Borç ({isPrivacyMode ? PRIVACY_MASK : xray.debtActiveCount}):{" "}
            <MaskedAmount
              amount={convertTryToDisplay(xray.debtTotalRemainingTry, displayCurrency, usdTryRate)}
              currency={displayCurrency}
            />
            {toDecimal(xray.deductedDebtTry).gt(0) ? " (netten düşüldü)" : " (hariç)"}
          </p>
        ) : null}

        {humanSummary.length > 0 ? (
          <div
            aria-label={tr.overviewPolish.humanSummaryAria}
            data-testid="overview-human-summary"
            className="kr-hero-meta space-y-0.5 text-xs"
          >
            {humanSummary.map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>
        ) : null}

        <div className="kr-month-strip">
          <div className="kr-month-stat" data-testid="xray-total-pnl">
            <span className="kr-month-stat-label">
              {besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0)
                ? "Toplam K/Z (Net)"
                : "Toplam K/Z"}
            </span>
            <strong className={`kr-month-stat-value kr-tabular ${pnlClass}`}>
              <MaskedAmount amount={displayPnl} currency={displayCurrency} />
            </strong>
          </div>

          {netCashflowDisplay !== undefined ? (
            <div className="kr-month-stat">
              <span className="kr-month-stat-label">{tr.overview.netCashflowLabel.replace(":", "")}</span>
              <strong className="kr-month-stat-value kr-tabular">
                <MaskedAmount amount={netCashflowDisplay} currency={displayCurrency} />
              </strong>
            </div>
          ) : null}

          {savingsRatePct !== undefined ? (
            <div className="kr-month-stat">
              <div className="flex items-center justify-between gap-1">
                <span className="kr-month-stat-label">Tasarruf Oranı</span>
                <CalculationInfoButton
                  payload={savingsPayload}
                  tone="hero"
                  testId="xray-savings-rate-info-btn"
                />
              </div>
              <strong className="kr-month-stat-value kr-tabular">
                <MaskedMetric value={savingsRatePct} isPercentage maskWhenPrivate={false} />
              </strong>
            </div>
          ) : null}
        </div>

        {onOpenTradeSheet || onOpenPortfolioTab ? (
          <div className="kr-hero-actions">
            {onOpenTradeSheet ? (
              <button
                type="button"
                data-testid="overview-add-asset-btn"
                onClick={onOpenTradeSheet}
                className="kr-btn-linen kr-touch-target"
              >
                {tr.overview.addAssetBtn}
              </button>
            ) : null}
            {onOpenPortfolioTab ? (
              <button
                type="button"
                data-testid="overview-go-portfolio-btn"
                onClick={onOpenPortfolioTab}
                className="kr-btn-ghost-linen kr-touch-target"
              >
                <span>Varlıklarımı gör</span>
                <span aria-hidden="true">→</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
