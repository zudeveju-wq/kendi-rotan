"use client";

import React, { useMemo, useState } from "react";
import { tr } from "@/content/tr";
import { trMacro } from "@/content/trMacro";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { useMacroCpiData } from "@/components/dashboard/useMacroCpiData";
import { convertTryToDisplay, type DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { metricTone } from "@/components/portfolio/portfolioPresentation";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { toDecimal, type FinancialXRayResult } from "@/core/finance";
import { formatPeriodYmTr, type MacroCpiPayload } from "@/core/finance/cpiFallbackSeries";
import {
  calculateTimeWeightedPurchasingPower,
  formatElapsedMonthsTr,
  type InflationMode,
} from "@/core/finance/cpiPurchasingPower";

export interface RealPerformanceInflationCardProps {
  xray: FinancialXRayResult;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  holdings?: ReadonlyArray<HoldingRecord>;
  cpiPayload?: MacroCpiPayload | null;
}

const modeTabClass = (active: boolean) =>
  `kr-touch-target flex-1 rounded px-2.5 text-xs font-semibold transition-colors ${
    active
      ? "border text-slate-900"
      : "border border-transparent bg-transparent text-slate-500 hover:text-slate-800"
  }`;

/**
 * Özet sekmesi 3. kartı: Gerçek Performans & Enflasyon.
 * Zaman ağırlıklı kümülatif alım gücü ([TL Enflasyonu | Dolar Enflasyonu])
 * ve Kendi Katkın vs. Piyasa Büyümesi.
 */
export function RealPerformanceInflationCard({
  xray,
  displayCurrency,
  usdTryRate,
  holdings = [],
  cpiPayload = null,
}: RealPerformanceInflationCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const [inflationMode, setInflationMode] = useState<InflationMode>("TRY");
  const cpiData = useMacroCpiData(cpiPayload, { enabled: holdings.length > 0 });

  const purchasingPower = useMemo(
    () =>
      calculateTimeWeightedPurchasingPower({
        holdings,
        mode: inflationMode,
        cpiSeries: inflationMode === "USD" ? cpiData.usCpi : cpiData.trCpi,
        currentUsdTryRate: usdTryRate,
      }),
    [holdings, inflationMode, cpiData.trCpi, cpiData.usCpi, usdTryRate],
  );

  const useTimeWeighted = purchasingPower.hasData;
  const activeCurrency: DisplayCurrency = useTimeWeighted
    ? purchasingPower.currency
    : inflationMode === "USD"
      ? "USD"
      : displayCurrency;

  const requiredAmount = useTimeWeighted
    ? purchasingPower.inflationAdjustedCost
    : convertTryToDisplay(xray.inflationBreakevenTry, activeCurrency, usdTryRate);
  const currentPortfolioAmount = useTimeWeighted
    ? purchasingPower.currentValue
    : convertTryToDisplay(xray.netWorthTry, activeCurrency, usdTryRate);
  const realGapAmount = useTimeWeighted
    ? purchasingPower.realGapAmount
    : convertTryToDisplay(xray.inflationGapTry, activeCurrency, usdTryRate);
  const realReturnPct = useTimeWeighted ? purchasingPower.realReturnPct : xray.cpiRealReturnPct;
  const beatInflation = useTimeWeighted ? purchasingPower.beatInflation : xray.beatInflation;

  const gapDec = toDecimal(realGapAmount);
  const gapTone = metricTone(realReturnPct);
  const gapColor =
    gapTone === "positive"
      ? "var(--positive-text)"
      : gapTone === "negative"
        ? "var(--negative-text)"
        : "var(--text-primary)";

  const latestPeriodYm =
    (useTimeWeighted ? purchasingPower.latestPeriodYm : null) ??
    (inflationMode === "USD" ? cpiData.latestUsPeriodYm : cpiData.latestTrPeriodYm);
  const sourceLabel =
    inflationMode === "USD" ? trMacro.inflation.sourceUsd : trMacro.inflation.sourceTry;
  const elapsedLabel =
    useTimeWeighted && purchasingPower.elapsedMonths > 0
      ? formatElapsedMonthsTr(purchasingPower.elapsedMonths)
      : null;

  const contribCurrency: DisplayCurrency = inflationMode === "USD" ? "USD" : "TRY";
  const displayOwnContrib = useTimeWeighted
    ? purchasingPower.nominalCost
    : convertTryToDisplay(xray.ownContributionTry, contribCurrency, usdTryRate);
  const displayMarketGrowth = useTimeWeighted
    ? purchasingPower.marketGrowthAmount
    : convertTryToDisplay(xray.marketGrowthTry, contribCurrency, usdTryRate);
  const ownSharePctText = useTimeWeighted
    ? purchasingPower.ownContributionSharePct
    : xray.ownContributionSharePct;
  const marketSharePctText = useTimeWeighted
    ? purchasingPower.marketGrowthSharePct
    : xray.marketGrowthSharePct;
  const displayPurchasingPower = convertTryToDisplay(xray.purchasingPowerTry, displayCurrency, usdTryRate);
  const displayPurchasingErosion = convertTryToDisplay(
    xray.purchasingPowerErosionTry,
    displayCurrency,
    usdTryRate,
  );
  const hasNetWorth = toDecimal(xray.netWorthTry).gt(0);
  const marketGrowthDec = toDecimal(displayMarketGrowth);
  const marketGrowthColor = marketGrowthDec.gt(0)
    ? "var(--positive-text)"
    : marketGrowthDec.lt(0)
      ? "var(--negative-text)"
      : "var(--text-primary)";
  const ownShareNum = Math.max(0, Math.min(100, Number(ownSharePctText) || 0));

  return (
    <section
      aria-label="Gerçek Performans & Enflasyon"
      data-testid="overview-performance-inflation-card"
      data-overview-card="true"
      className="kr-card p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">
            Gerçek Performans &amp; Enflasyon
          </h2>
          <p className="text-xs text-slate-600">{xray.calmStatusMessage}</p>
        </div>
        <span className={`${beatInflation ? "kr-badge-emerald" : "kr-badge-neutral"} shrink-0`}>
          {beatInflation ? tr.overview.xrayBadgeBeatInflation : tr.overview.xrayBadgeBalanced}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div
          data-testid="xray-inflation-card"
          className="rounded-md p-3 space-y-2.5"
          style={{ backgroundColor: "var(--bg-elevated)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase text-slate-600">
              {tr.overview.realReturnTitle}
            </p>
            {useTimeWeighted ? (
              <span className="kr-tabular text-[11px] text-slate-500">
                {trMacro.inflation.cumulativeInflationPrefix}: %{purchasingPower.cumulativeInflationPct.replace(".", ",")}
              </span>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label={trMacro.inflation.modeSwitchAria}
            className="flex gap-1 rounded-md border p-0.5"
            style={{ backgroundColor: "var(--bg-surface-1)", borderColor: "var(--border-subtle)" }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={inflationMode === "TRY"}
              data-testid="inflation-mode-TRY"
              onClick={() => setInflationMode("TRY")}
              className={modeTabClass(inflationMode === "TRY")}
              style={inflationMode === "TRY" ? { backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-strong)" } : undefined}
            >
              {trMacro.inflation.tabTry}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inflationMode === "USD"}
              data-testid="inflation-mode-USD"
              onClick={() => setInflationMode("USD")}
              className={modeTabClass(inflationMode === "USD")}
              style={inflationMode === "USD" ? { backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-strong)" } : undefined}
            >
              {trMacro.inflation.tabUsd}
            </button>
          </div>

          <div className="kr-tabular space-y-1.5 text-xs">
            <div
              data-testid="inflation-required-cost"
              className="flex items-center justify-between gap-2"
            >
              <span className="text-slate-600">{trMacro.inflation.requiredToPreserveLabel}</span>
              <strong className="font-semibold text-slate-800 whitespace-nowrap">
                <MaskedAmount amount={requiredAmount} currency={activeCurrency} />
              </strong>
            </div>

            <div
              data-testid="inflation-current-value"
              className="flex items-center justify-between gap-2"
            >
              <span className="text-slate-600">
                {trMacro.inflation.currentPortfolioValueLabel}
                {useTimeWeighted ? " (Brüt)" : ""}
              </span>
              <strong className="font-semibold text-slate-900 whitespace-nowrap">
                <MaskedAmount amount={currentPortfolioAmount} currency={activeCurrency} />
              </strong>
            </div>

            <div
              data-testid="xray-inflation-gap"
              className="flex items-center justify-between gap-2 border-t border-slate-200 pt-1.5"
            >
              <span className="font-medium text-slate-700">
                {trMacro.inflation.realGapLabel}
                {!useTimeWeighted ? (
                  <span className="sr-only">
                    {" "}
                    ({gapDec.gte(0) ? tr.overviewPolish.inflationGainLabel : tr.overviewPolish.inflationLossLabel})
                  </span>
                ) : null}
              </span>
              <strong
                data-testid="inflation-real-gap-value"
                className="font-bold whitespace-nowrap"
                style={{ color: gapColor }}
              >
                {!isPrivacyMode && gapDec.gt(0) ? "+" : ""}
                <MaskedAmount amount={realGapAmount} currency={activeCurrency} />{" "}
                <span className="text-[11px] font-semibold">
                  (<MaskedMetric value={realReturnPct} isPercentage maskWhenPrivate={false} />)
                </span>
              </strong>
            </div>
          </div>

          {!useTimeWeighted && hasNetWorth ? (
            <div
              data-testid="xray-purchasing-power"
              className="kr-tabular space-y-0.5 border-t border-slate-200 pt-1.5 text-[11px] text-slate-600"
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

          <p
            data-testid="inflation-source-footer"
            className="kr-tabular border-t border-slate-200/80 pt-1.5 text-[11px] text-slate-500"
          >
            {sourceLabel} · {trMacro.inflation.updatedPrefix}: {formatPeriodYmTr(latestPeriodYm)}
            {elapsedLabel ? ` · ${elapsedLabel}` : ""}
          </p>
        </div>

        <div
          data-testid="xray-contribution-card"
          className="rounded-md p-3 flex flex-col justify-between"
          style={{ backgroundColor: "var(--bg-elevated)" }}
        >
          <div>
            <p className="text-xs font-medium uppercase text-slate-600">
              {tr.overview.contributionVsMarketTitle}
            </p>
            <div className="mt-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                <span className="text-slate-600">{tr.overview.contributionLabel}</span>
                <span
                  data-testid="xray-contribution-amount"
                  className="kr-tabular font-semibold text-slate-800"
                >
                  <MaskedAmount amount={displayOwnContrib} currency={contribCurrency} />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                <span className="text-slate-600">{tr.overview.growthLabel}</span>
                <span
                  data-testid="xray-growth-amount"
                  className="kr-tabular font-semibold"
                  style={{ color: marketGrowthColor }}
                >
                  <MaskedAmount amount={displayMarketGrowth} currency={contribCurrency} />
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
            <p data-testid="xray-contribution-share" className="kr-tabular mt-1.5 text-xs text-slate-600">
              {marketGrowthDec.lt(0)
                ? `Piyasa etkisi negatif · Katkı payı %${ownSharePctText.replace(".", ",")}`
                : `%${ownSharePctText.replace(".", ",")} ${tr.overview.contributionLabel} · %${marketSharePctText.replace(".", ",")} Piyasa`}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
