"use client";

import React from "react";
import { tr } from "@/content/tr";
import { convertTryToDisplay, type DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { metricTone, signedPctLabel } from "@/components/portfolio/portfolioPresentation";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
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
  besBreakdown?: BesNetWorthBreakdown | null;
  dailySummary?: PortfolioDailyPerformanceSummary | null;
  humanSummary?: ReadonlyArray<string>;
}

/**
 * Özet sekmesi 1. kartı: Net Varlık özeti.
 * Toplam net varlık, ≈ USD karşılığı, günlük değişim, BES hak ediş notu ve nakit akışı özeti.
 */
export function FinancialXRayCard({
  xray,
  displayCurrency,
  usdTryRate,
  netCashflowDisplay,
  savingsRatePct,
  besBreakdown = null,
  dailySummary,
  humanSummary = [],
}: FinancialXRayCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const resolvedDaily = dailySummary ?? xray.dailyPerformance ?? null;
  const dailyTone = resolvedDaily ? metricTone(resolvedDaily.dailyChangePct) : "flat";
  const dailyColor =
    dailyTone === "positive"
      ? "var(--positive-text)"
      : dailyTone === "negative"
        ? "var(--negative-text)"
        : "var(--text-secondary)";
  const dailyPlus =
    resolvedDaily && !isPrivacyMode && toDecimal(resolvedDaily.dailyDelta).gt(0) ? "+" : "";
  const displayNetWorth = convertTryToDisplay(xray.netWorthTry, displayCurrency, usdTryRate);
  const approxUsdLabel = formatApproxUsd(xray.netWorthTry, usdTryRate, isPrivacyMode);
  const hasUnvestedBes = Boolean(
    besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0),
  );

  return (
    <section
      aria-label={tr.overview.totalNetWorth}
      data-testid="financial-xray-card"
      data-overview-card="true"
      className="kr-card p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-600">
            {tr.overview.totalNetWorth}
          </p>
          {hasUnvestedBes ? (
            <p
              data-testid="xray-net-bes-label"
              className="mt-0.5 text-[11px] font-medium text-slate-600"
            >
              {tr.overview.netWorthExcludingUnvestedBes}
            </p>
          ) : null}
          <p className="kr-tabular mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            <MaskedAmount amount={displayNetWorth} currency={displayCurrency} />
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {displayCurrency === "TRY" && approxUsdLabel ? (
              <p
                data-testid="xray-approx-usd"
                data-privacy-masked={isPrivacyMode ? "true" : "false"}
                aria-label={tr.overviewPolish.approxUsdAria}
                className="kr-tabular text-xs text-slate-500"
              >
                {approxUsdLabel}
              </p>
            ) : (
              <p data-testid="xray-approx-try" className="kr-tabular text-xs text-slate-500">
                <MaskedAmount amount={xray.netWorthTry} currency="TRY" />
              </p>
            )}
            {resolvedDaily ? (
              <p
                data-testid="xray-daily-change"
                className="kr-tabular inline-flex flex-wrap items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold"
                style={{
                  color: dailyColor,
                  backgroundColor: "var(--bg-surface-1)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <span>{tr.portfolio.todayLabel}</span>
                <span data-testid="xray-daily-pct">{signedPctLabel(resolvedDaily.dailyChangePct)}</span>
                <span data-testid="xray-daily-amt">
                  ({dailyPlus}
                  <MaskedAmount amount={resolvedDaily.dailyDelta} currency={resolvedDaily.currency} />)
                </span>
              </p>
            ) : null}
          </div>
        </div>

        <span className={xray.beatInflation ? "kr-badge-emerald" : "kr-badge-neutral"}>
          {xray.beatInflation ? tr.overview.xrayBadgeBeatInflation : tr.overview.xrayBadgeBalanced}
        </span>
      </div>

      {besBreakdown?.hasStateContributionFunds ? (
        <p
          data-testid="xray-bes-vesting-note"
          className="kr-tabular text-[11px] text-slate-500"
        >
          {tr.overview.grossLabel}{" "}
          <MaskedAmount
            amount={convertTryToDisplay(besBreakdown.grossPortfolioTry, displayCurrency, usdTryRate)}
            currency={displayCurrency}
          />{" "}
          · {tr.overview.unvestedBesLabel}{" "}
          <MaskedAmount
            amount={convertTryToDisplay(
              besBreakdown.unvestedStateContributionTry,
              displayCurrency,
              usdTryRate,
            )}
            currency={displayCurrency}
          />
        </p>
      ) : null}

      {humanSummary.length > 0 ? (
        <div
          aria-label={tr.overviewPolish.humanSummaryAria}
          data-testid="overview-human-summary"
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 space-y-0.5"
        >
          {humanSummary.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      ) : null}

      {netCashflowDisplay !== undefined ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
          <span className="kr-tabular">
            {tr.overview.netCashflowLabel}{" "}
            <strong className="font-semibold text-slate-900">
              <MaskedAmount amount={netCashflowDisplay} currency={displayCurrency} />
            </strong>
          </span>
          {savingsRatePct !== undefined ? (
            <span className="kr-tabular">
              Tasarruf Oranı:{" "}
              <strong className="font-semibold text-slate-900">
                <MaskedMetric value={savingsRatePct} isPercentage maskWhenPrivate={false} />
              </strong>
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
