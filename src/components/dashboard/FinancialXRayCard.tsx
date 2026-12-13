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
  const displayPnl = convertTryToDisplay(xray.marketGrowthTry, displayCurrency, usdTryRate);
  const approxUsdLabel = formatApproxUsd(xray.netWorthTry, usdTryRate, isPrivacyMode);
  const pnlTone = toDecimal(xray.marketGrowthTry).gt(0)
    ? "positive"
    : toDecimal(xray.marketGrowthTry).lt(0)
      ? "negative"
      : "neutral";
  const pnlColor =
    pnlTone === "positive"
      ? "var(--positive-text)"
      : pnlTone === "negative"
        ? "var(--negative-text)"
        : "var(--text-secondary)";

  return (
    <section
      aria-label={tr.overview.totalNetWorth}
      data-testid="financial-xray-card"
      data-overview-card="true"
      className="kr-card space-y-3 p-4"
    >
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-600">{tr.overview.totalNetWorth}</p>
            {besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0) ? (
              <p data-testid="xray-net-bes-label" className="text-[11px] text-slate-500">
                {tr.overview.netWorthExcludingUnvestedBes}
              </p>
            ) : null}
          </div>
          <span
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-slate-600"
            style={{ backgroundColor: "var(--bg-elevated)" }}
          >
            <span className="kr-status-dot" data-tone={xray.beatInflation ? "positive" : "neutral"} aria-hidden="true" />
            {xray.beatInflation ? tr.overview.xrayBadgeBeatInflation : tr.overview.xrayBadgeBalanced}
          </span>
        </div>

        <p className="kr-tabular text-2xl font-bold tracking-tight text-slate-900">
          <MaskedAmount amount={displayNetWorth} currency={displayCurrency} />
        </p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {displayCurrency === "TRY" && approxUsdLabel ? (
            <p
              data-testid="xray-approx-usd"
              data-privacy-masked={isPrivacyMode ? "true" : "false"}
              aria-label={tr.overviewPolish.approxUsdAria}
              className="kr-tabular text-slate-500"
            >
              {approxUsdLabel}
            </p>
          ) : (
            <p data-testid="xray-approx-try" className="kr-tabular text-slate-500">
              <MaskedAmount amount={xray.netWorthTry} currency="TRY" />
            </p>
          )}
          {resolvedDaily ? (
            <p data-testid="xray-daily-change" className="kr-tabular inline-flex items-center gap-1 text-slate-500">
              <span>{tr.portfolio.todayLabel}</span>
              <span className="font-medium" style={{ color: dailyColor }}>
                <span data-testid="xray-daily-pct">{signedPctLabel(resolvedDaily.dailyChangePct)}</span>{" "}
                <span data-testid="xray-daily-amt">
                  ({dailyPlus}
                  <MaskedAmount amount={resolvedDaily.dailyDelta} currency={resolvedDaily.currency} />)
                </span>
              </span>
            </p>
          ) : null}
        </div>

        <p data-testid="xray-total-pnl" className="kr-tabular flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
          <span>
            {besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0)
              ? "Toplam K/Z (Net):"
              : "Toplam K/Z:"}
          </span>
          <span className="font-medium" style={{ color: pnlColor }}>
            <MaskedAmount amount={displayPnl} currency={displayCurrency} />
          </span>
        </p>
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

      {xray.termDepositActiveCount > 0 ? (
        <p
          data-testid="xray-term-deposit-note"
          className="kr-tabular text-[11px] text-slate-500"
        >
          Vadeli Mevduat ({xray.termDepositActiveCount}):{" "}
          <MaskedAmount
            amount={convertTryToDisplay(xray.termDepositTotalTry, displayCurrency, usdTryRate)}
            currency={displayCurrency}
          />{" "}
          · Vade Sonu Tahminî Net:{" "}
          <MaskedAmount
            amount={convertTryToDisplay(
              xray.termDepositMaturityNetInterestTry,
              displayCurrency,
              usdTryRate,
            )}
            currency={displayCurrency}
          />
        </p>
      ) : null}

      {xray.debtActiveCount > 0 ? (
        <p
          data-testid="xray-debt-note"
          className="kr-tabular text-[11px] text-slate-500"
        >
          Brüt:{" "}
          <MaskedAmount
            amount={convertTryToDisplay(xray.grossWorthTry, displayCurrency, usdTryRate)}
            currency={displayCurrency}
          />{" "}
          · Aktif Borç ({xray.debtActiveCount}):{" "}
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
          className="space-y-0.5 rounded-md px-3 py-2 text-xs text-slate-700"
          style={{ backgroundColor: "var(--bg-elevated)" }}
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
