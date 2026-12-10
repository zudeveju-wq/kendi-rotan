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
 * Calm Fintech tek bakışta "Finansal Röntgen" kartı:
 * Net Varlık, TÜFE & USD Reel Getiri, Kendi Katkın vs. Piyasa Büyümesi, FIRE Pisti ve Nakit Akışı.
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
  const displayOwnContrib = convertTryToDisplay(
    xray.ownContributionTry,
    displayCurrency,
    usdTryRate,
  );
  const displayMarketGrowth = convertTryToDisplay(
    xray.marketGrowthTry,
    displayCurrency,
    usdTryRate,
  );
  const displayPurchasingPower = convertTryToDisplay(
    xray.purchasingPowerTry,
    displayCurrency,
    usdTryRate,
  );
  const displayPurchasingErosion = convertTryToDisplay(
    xray.purchasingPowerErosionTry,
    displayCurrency,
    usdTryRate,
  );
  const displayInflationGap = convertTryToDisplay(
    xray.inflationGapTry,
    displayCurrency,
    usdTryRate,
  );
  const inflationGapDec = toDecimal(xray.inflationGapTry);
  const hasCostBase = toDecimal(xray.ownContributionTry).gt(0);
  const hasNetWorth = toDecimal(xray.netWorthTry).gt(0);
  const hasUnvestedBes = Boolean(
    besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0),
  );
  const inflationTone = metricTone(xray.cpiRealReturnPct);
  const inflationColor =
    inflationTone === "positive"
      ? "var(--positive-text)"
      : inflationTone === "negative"
        ? "var(--negative-text)"
        : "var(--text-primary)";
  const inflationBasisLabel = toDecimal(xray.annualInflationPct).toDecimalPlaces(0).toFixed(0);

  const ownShareNum = Math.max(0, Math.min(100, Number(xray.ownContributionSharePct) || 0));
  const fireProgressNum = Math.max(0, Math.min(100, Number(xray.fireProgressPct) || 0));

  return (
    <section
      aria-label={tr.overview.xrayTitle}
      data-testid="financial-xray-card"
      className="kr-card p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{tr.overview.xrayTitle}</h2>
          <p className="text-xs text-slate-600">{xray.calmStatusMessage}</p>
        </div>
        <span className={xray.beatInflation ? "kr-badge-emerald" : "kr-badge-neutral"}>
          {xray.beatInflation ? tr.overview.xrayBadgeBeatInflation : tr.overview.xrayBadgeBalanced}
        </span>
      </div>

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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase text-slate-600">{tr.overview.totalNetWorth}</p>
          {hasUnvestedBes ? (
            <p
              data-testid="xray-net-bes-label"
              className="mt-0.5 text-[11px] font-medium text-slate-600"
            >
              {tr.overview.netWorthExcludingUnvestedBes}
            </p>
          ) : null}
          <p className="kr-tabular mt-1 text-xl font-bold text-slate-900">
            <MaskedAmount amount={displayNetWorth} currency={displayCurrency} />
          </p>
          {displayCurrency === "TRY" && approxUsdLabel ? (
            <p
              data-testid="xray-approx-usd"
              data-privacy-masked={isPrivacyMode ? "true" : "false"}
              aria-label={tr.overviewPolish.approxUsdAria}
              className="kr-tabular mt-0.5 text-xs text-slate-500"
            >
              {approxUsdLabel}
            </p>
          ) : (
            <p
              data-testid="xray-approx-try"
              className="kr-tabular mt-0.5 text-xs text-slate-500"
            >
              <MaskedAmount amount={xray.netWorthTry} currency="TRY" />
            </p>
          )}
          {resolvedDaily ? (
            <p
              data-testid="xray-daily-change"
              className="kr-tabular mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold"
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
          {besBreakdown?.hasStateContributionFunds ? (
            <p
              data-testid="xray-bes-vesting-note"
              className="kr-tabular mt-1 text-[11px] text-slate-500"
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
        </div>

        <div
          data-testid="xray-inflation-card"
          className="rounded-lg border border-slate-200 bg-slate-50 p-3"
        >
          <p className="text-xs font-medium uppercase text-slate-600">{tr.overview.realReturnTitle}</p>
          <p
            className="kr-tabular mt-1 text-xl font-bold"
            style={{ color: inflationColor }}
          >
            <MaskedMetric value={xray.cpiRealReturnPct} isPercentage maskWhenPrivate={false} />
          </p>
          {hasCostBase ? (
            <p
              data-testid="xray-inflation-gap"
              className="kr-tabular mt-1.5 flex items-center justify-between gap-1 text-xs"
            >
              <span className="text-slate-600">
                {inflationGapDec.gte(0)
                  ? tr.overviewPolish.inflationGainLabel
                  : tr.overviewPolish.inflationLossLabel}
              </span>
              <strong
                className="font-semibold"
                style={{
                  color: inflationGapDec.gte(0) ? "var(--positive-text)" : "var(--negative-text)",
                }}
              >
                {!isPrivacyMode && inflationGapDec.gt(0) ? "+" : ""}
                <MaskedAmount amount={displayInflationGap} currency={displayCurrency} />
              </strong>
            </p>
          ) : null}
          {hasNetWorth ? (
            <div
              data-testid="xray-purchasing-power"
              className="kr-tabular mt-1.5 space-y-0.5 border-t border-slate-200 pt-1.5 text-[11px] text-slate-600"
            >
              <p className="flex items-center justify-between gap-1">
                <span>{tr.overviewPolish.purchasingPowerNowLabel}</span>
                <strong className="font-semibold text-slate-800">
                  <MaskedAmount amount={displayPurchasingPower} currency={displayCurrency} />
                </strong>
              </p>
              <p className="flex items-center justify-between gap-1">
                <span>{tr.overviewPolish.purchasingPowerErosionLabel}</span>
                <strong className="font-semibold" style={{ color: "var(--negative-text)" }}>
                  {!isPrivacyMode && toDecimal(xray.purchasingPowerErosionTry).gt(0) ? "-" : ""}
                  <MaskedAmount amount={displayPurchasingErosion} currency={displayCurrency} />
                </strong>
              </p>
            </div>
          ) : null}
          <p className="kr-tabular mt-1.5 text-[11px] text-slate-500">
            {tr.overview.usdBasedLabel}{" "}
            <MaskedMetric value={xray.usdRealReturnPct} isPercentage maskWhenPrivate={false} /> ·{" "}
            {tr.overviewPolish.inflationBasisPrefix}: %{inflationBasisLabel}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase text-slate-600">
            {tr.overview.contributionVsMarketTitle}
          </p>
          <div className="mt-1 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="text-slate-600">{tr.overview.contributionLabel}</span>
              <span className="kr-tabular font-semibold text-slate-800">
                <MaskedAmount amount={displayOwnContrib} currency={displayCurrency} />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="text-slate-600">{tr.overview.growthLabel}</span>
              <span className="kr-tabular font-semibold text-slate-800">
                <MaskedAmount amount={displayMarketGrowth} currency={displayCurrency} />
              </span>
            </div>
          </div>
          <div
            aria-label={tr.overview.contributionShareAria}
            className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-200"
          >
            <div
              style={{ width: `${ownShareNum}%`, backgroundColor: "var(--text-secondary)" }}
              title={tr.overview.contributionBarTitle}
            />
            <div
              style={{ width: `${Math.max(0, 100 - ownShareNum)}%`, backgroundColor: "var(--positive)" }}
              title={tr.overview.growthBarTitle}
            />
          </div>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            %{xray.ownContributionSharePct} {tr.overview.contributionLabel} · %{xray.marketGrowthSharePct} Piyasa
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase text-slate-600">{tr.overview.fireRunwayTitle}</p>
          <p className="kr-tabular mt-1 text-xl font-bold text-slate-900">
            {xray.fireRunwayLabel}
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              style={{ width: `${fireProgressNum}%`, backgroundColor: "var(--positive)", height: "100%" }}
            />
          </div>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            {tr.overview.targetProgressLabel}{" "}
            <MaskedMetric value={xray.fireProgressPct} isPercentage maskWhenPrivate={false} />
          </p>
          <p className="mt-1 text-[11px] text-slate-500">{tr.overview.fireRunwayHint}</p>
        </div>
      </div>

      {netCashflowDisplay !== undefined ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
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
