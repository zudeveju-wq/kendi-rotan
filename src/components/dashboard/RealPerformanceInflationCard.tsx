"use client";

import React from "react";
import { tr } from "@/content/tr";
import { convertTryToDisplay, type DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { metricTone } from "@/components/portfolio/portfolioPresentation";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { toDecimal, type FinancialXRayResult } from "@/core/finance";

export interface RealPerformanceInflationCardProps {
  xray: FinancialXRayResult;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
}

/**
 * Özet sekmesi 3. kartı: Gerçek Performans & Enflasyon.
 * TÜFE & USD reel getiri, alım gücü aşınması ve Kendi Katkın vs. Piyasa Büyümesi.
 */
export function RealPerformanceInflationCard({
  xray,
  displayCurrency,
  usdTryRate,
}: RealPerformanceInflationCardProps) {
  const { isPrivacyMode } = usePrivacy();

  const displayOwnContrib = convertTryToDisplay(xray.ownContributionTry, displayCurrency, usdTryRate);
  const displayMarketGrowth = convertTryToDisplay(xray.marketGrowthTry, displayCurrency, usdTryRate);
  const displayPurchasingPower = convertTryToDisplay(xray.purchasingPowerTry, displayCurrency, usdTryRate);
  const displayPurchasingErosion = convertTryToDisplay(
    xray.purchasingPowerErosionTry,
    displayCurrency,
    usdTryRate,
  );
  const displayInflationGap = convertTryToDisplay(xray.inflationGapTry, displayCurrency, usdTryRate);

  const inflationGapDec = toDecimal(xray.inflationGapTry);
  const hasCostBase = toDecimal(xray.ownContributionTry).gt(0);
  const hasNetWorth = toDecimal(xray.netWorthTry).gt(0);
  const inflationTone = metricTone(xray.cpiRealReturnPct);
  const inflationColor =
    inflationTone === "positive"
      ? "var(--positive-text)"
      : inflationTone === "negative"
        ? "var(--negative-text)"
        : "var(--text-primary)";
  const inflationBasisLabel = toDecimal(xray.annualInflationPct).toDecimalPlaces(0).toFixed(0);
  const ownShareNum = Math.max(0, Math.min(100, Number(xray.ownContributionSharePct) || 0));

  return (
    <section
      aria-label="Gerçek Performans & Enflasyon"
      data-testid="overview-performance-inflation-card"
      data-overview-card="true"
      className="kr-card p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">
            Gerçek Performans &amp; Enflasyon
          </h2>
          <p className="text-xs text-slate-600">{xray.calmStatusMessage}</p>
        </div>
        <span className={xray.beatInflation ? "kr-badge-emerald" : "kr-badge-neutral"}>
          {xray.beatInflation ? tr.overview.xrayBadgeBeatInflation : tr.overview.xrayBadgeBalanced}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div
          data-testid="xray-inflation-card"
          className="rounded-lg border border-slate-200 bg-slate-50 p-3"
        >
          <p className="text-xs font-medium uppercase text-slate-600">{tr.overview.realReturnTitle}</p>
          <p className="kr-tabular mt-1 text-xl font-bold" style={{ color: inflationColor }}>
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

        <div
          data-testid="xray-contribution-card"
          className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-col justify-between"
        >
          <div>
            <p className="text-xs font-medium uppercase text-slate-600">
              {tr.overview.contributionVsMarketTitle}
            </p>
            <div className="mt-2 space-y-1.5 text-xs">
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
          </div>

          <div className="mt-3">
            <div
              aria-label={tr.overview.contributionShareAria}
              className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200"
            >
              <div
                style={{ width: `${ownShareNum}%`, backgroundColor: "var(--text-secondary)" }}
                title={tr.overview.contributionBarTitle}
              />
              <div
                style={{
                  width: `${Math.max(0, 100 - ownShareNum)}%`,
                  backgroundColor: "var(--positive)",
                }}
                title={tr.overview.growthBarTitle}
              />
            </div>
            <p className="kr-tabular mt-1.5 text-xs text-slate-600">
              %{xray.ownContributionSharePct} {tr.overview.contributionLabel} · %
              {xray.marketGrowthSharePct} Piyasa
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
