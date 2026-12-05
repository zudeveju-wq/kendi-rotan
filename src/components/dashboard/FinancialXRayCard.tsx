"use client";

import React from "react";
import { convertTryToDisplay, type DisplayCurrency } from "@/components/dashboard/usePortfolioStore";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import type { BesNetWorthBreakdown, FinancialXRayResult } from "@/core/finance";

export interface FinancialXRayCardProps {
  xray: FinancialXRayResult;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  netCashflowDisplay?: string;
  savingsRatePct?: string;
  besBreakdown?: BesNetWorthBreakdown | null;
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
}: FinancialXRayCardProps) {
  const displayNetWorth = convertTryToDisplay(xray.netWorthTry, displayCurrency, usdTryRate);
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

  const ownShareNum = Math.max(0, Math.min(100, Number(xray.ownContributionSharePct) || 0));
  const fireProgressNum = Math.max(0, Math.min(100, Number(xray.fireProgressPct) || 0));

  return (
    <section
      aria-label="Finansal Röntgen"
      data-testid="financial-xray-card"
      className="kr-card p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Finansal Röntgen</h2>
          <p className="text-xs text-slate-600">{xray.calmStatusMessage}</p>
        </div>
        <span className={xray.beatInflation ? "kr-badge-emerald" : "kr-badge-neutral"}>
          {xray.beatInflation ? "Enflasyon Üstü Reel Büyüme" : "Dengeli Birikim"}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase text-slate-600">Toplam Net Varlık</p>
          <p className="kr-tabular mt-1 text-xl font-bold text-slate-900">
            <MaskedAmount amount={displayNetWorth} currency={displayCurrency} />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            USD Karşılığı: <MaskedAmount amount={xray.netWorthUsd} currency="USD" />
          </p>
          {besBreakdown?.hasStateContributionFunds ? (
            <p
              data-testid="xray-bes-vesting-note"
              className="kr-tabular mt-1 text-[11px] text-slate-500"
            >
              Brüt:{" "}
              <MaskedAmount
                amount={convertTryToDisplay(besBreakdown.grossPortfolioTry, displayCurrency, usdTryRate)}
                currency={displayCurrency}
              />{" "}
              · Hak Edilmeyen BES:{" "}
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

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase text-slate-600">TÜFE &amp; USD Reel Getiri</p>
          <p className="kr-tabular mt-1 text-xl font-bold text-slate-900">
            <MaskedMetric value={xray.cpiRealReturnPct} isPercentage maskWhenPrivate={false} />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            USD Bazlı:{" "}
            <MaskedMetric value={xray.usdRealReturnPct} isPercentage maskWhenPrivate={false} />
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase text-slate-600">
            Kendi Katkın vs. Piyasa Büyümesi
          </p>
          <div className="mt-1 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="text-slate-600">Katkı</span>
              <span className="kr-tabular font-semibold text-slate-800">
                <MaskedAmount amount={displayOwnContrib} currency={displayCurrency} />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="text-slate-600">Büyüme</span>
              <span className="kr-tabular font-semibold text-slate-800">
                <MaskedAmount amount={displayMarketGrowth} currency={displayCurrency} />
              </span>
            </div>
          </div>
          <div
            aria-label="Katkı ve piyasa büyümesi oranı"
            className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-200"
          >
            <div
              style={{ width: `${ownShareNum}%`, backgroundColor: "var(--text-secondary)" }}
              title="Kendi Katkın"
            />
            <div
              style={{ width: `${Math.max(0, 100 - ownShareNum)}%`, backgroundColor: "var(--positive)" }}
              title="Piyasa Büyümesi"
            />
          </div>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            %{xray.ownContributionSharePct} Katkı · %{xray.marketGrowthSharePct} Piyasa
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase text-slate-600">FIRE Pisti (Runway)</p>
          <p className="kr-tabular mt-1 text-xl font-bold text-slate-900">
            {xray.fireRunwayLabel}
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              style={{ width: `${fireProgressNum}%`, backgroundColor: "var(--positive)", height: "100%" }}
            />
          </div>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            Hedef İlerlemesi:{" "}
            <MaskedMetric value={xray.fireProgressPct} isPercentage maskWhenPrivate={false} />
          </p>
        </div>
      </div>

      {netCashflowDisplay !== undefined ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span className="kr-tabular">
            Net Nakit Akışı:{" "}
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
