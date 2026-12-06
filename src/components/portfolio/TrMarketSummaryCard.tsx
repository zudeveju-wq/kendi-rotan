"use client";

import React from "react";
import { tr } from "@/content/tr";
import type { BesSettings } from "@/components/dashboard/portfolioStoreDefaults";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import type {
  BesNetWorthBreakdown,
  BesPortfolioSummary,
  DividendSummary,
  IpoCeilingResult,
  RealPortfolioReturnResult,
} from "@/core/finance";

export interface TrMarketSummaryCardProps {
  dividendSummary: DividendSummary;
  besSummary: BesPortfolioSummary;
  realReturn: RealPortfolioReturnResult;
  ipoScenario: IpoCeilingResult;
  isLiveData?: boolean;
  besBreakdown?: BesNetWorthBreakdown | null;
  besContracts?: ReadonlyArray<{ id: string }>;
  besSettings?: BesSettings;
  onUpdateBesSettings?: (patch: Partial<BesSettings>) => void;
}

export function TrMarketSummaryCard({
  dividendSummary,
  besSummary,
  realReturn,
  ipoScenario,
  isLiveData = false,
  besBreakdown = null,
  besContracts = [],
  besSettings,
  onUpdateBesSettings,
}: TrMarketSummaryCardProps) {
  const hasStateFunds = Boolean(besBreakdown?.hasStateContributionFunds);
  const besPrimaryAmount = hasStateFunds
    ? besBreakdown!.vestedStateContributionTry
    : besSummary.totalEligibleStateMatch;
  const besVestingPct = besBreakdown ? besBreakdown.vestingRatePct : besSummary.vestingRatePct;

  return (
    <section
      aria-label={tr.settings.trSummaryAria}
      data-testid="tr-market-summary-card"
      data-live-vault={isLiveData ? "true" : "false"}
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          {tr.settings.trSummaryTitle}
        </h2>
        <span className={isLiveData ? "kr-badge-emerald" : "kr-badge-neutral"}>
          {isLiveData ? tr.settings.liveVaultBadge : tr.settings.demoSimulationBadge}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs uppercase text-slate-500">{tr.settings.netDividendLabel}</p>
          <p className="kr-tabular mt-1 text-lg font-semibold text-slate-900">
            <MaskedAmount amount={dividendSummary.totalNetTry} currency="TRY" />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            {tr.settings.yieldOnCostLabel}{" "}
            <MaskedMetric
              value={dividendSummary.yieldOnCostPct ?? "0.00"}
              isPercentage
              maskWhenPrivate={false}
            />
          </p>
        </div>

        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs uppercase text-slate-500">{tr.settings.besMatchLabel}</p>
          <p className="kr-tabular mt-1 text-lg font-semibold text-slate-900">
            <MaskedAmount amount={besPrimaryAmount} currency="TRY" />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            {tr.settings.besVestingLabel}{" "}
            <MaskedMetric
              value={besVestingPct}
              isPercentage
              maskWhenPrivate={false}
            />
          </p>
        </div>

        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs uppercase text-slate-500">{tr.settings.cpiRealReturnLabel}</p>
          <p className="kr-tabular mt-1 text-lg font-semibold text-slate-900">
            <MaskedMetric
              value={realReturn.realReturnPct}
              isPercentage
              maskWhenPrivate={false}
            />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            {tr.settings.realValueLabel} <MaskedAmount amount={realReturn.realEndingValueTry} currency="TRY" />
          </p>
        </div>

        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs uppercase text-slate-500">
              Halka Arz ({ipoScenario.scenarios.length} Tavan)
            </p>
            <span data-testid="ipo-calculator-badge" className="kr-badge-neutral shrink-0">
              Hesaplayıcı
            </span>
          </div>
          <p className="kr-tabular mt-1 text-lg font-semibold text-slate-900">
            <MaskedAmount amount={ipoScenario.finalNetProfitTry} currency="TRY" />
          </p>
          <p className="kr-tabular mt-1 text-xs text-slate-600">
            Tavan Fiyat: <MaskedAmount amount={ipoScenario.finalCeilingPrice} currency="TRY" />
          </p>
        </div>
      </div>

      {hasStateFunds && besBreakdown ? (
        <div
          data-testid="befas-vesting-breakdown"
          className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-900">
                BEFAS Devlet Katkısı Hak Ediş Ayrımı (
                {besBreakdown.stateContributionHoldings.map((h) => h.symbol).join(", ")})
              </p>
              <p className="text-[11px] text-slate-500">
                Hak edilmeyen devlet katkısı tutarı net varlığınızdan otomatik ayrıştırılır.
              </p>
            </div>
            <span className="kr-badge-neutral">Hak Ediş: %{besBreakdown.vestingRatePct}</span>
          </div>

          <div className="grid gap-2 text-xs sm:grid-cols-3">
            <div className="rounded border border-slate-200 bg-white p-2">
              <span className="text-slate-500">Brüt Devlet Katkısı</span>
              <p className="kr-tabular mt-0.5 font-semibold text-slate-900">
                <MaskedAmount amount={besBreakdown.stateContributionGrossTry} currency="TRY" />
              </p>
            </div>
            <div className="rounded border border-slate-200 bg-white p-2">
              <span className="text-slate-500">Net Varlığa Dahil (Hak Edilen)</span>
              <p className="kr-tabular mt-0.5 font-semibold" style={{ color: "var(--positive-text)" }}>
                <MaskedAmount amount={besBreakdown.vestedStateContributionTry} currency="TRY" />
              </p>
            </div>
            <div className="rounded border border-slate-200 bg-white p-2">
              <span className="text-slate-500">Hak Edilmemiş (Ayrıştırılan)</span>
              <p className="kr-tabular mt-0.5 font-semibold text-amber-700">
                <MaskedAmount amount={besBreakdown.unvestedStateContributionTry} currency="TRY" />
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {besContracts.length > 0 ? (
        <p data-testid="bes-contract-vesting-note" className="border-t border-slate-100 pt-3 text-xs text-slate-600">
          {tr.settings.besContractVestingNote}
        </p>
      ) : besSettings && onUpdateBesSettings ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <label className="flex items-center gap-2">
            <span>BES Sistemde Kalış (Yıl):</span>
            <input
              type="number"
              min={0}
              max={60}
              step={1}
              data-testid="bes-tenure-years-input"
              value={besSettings.tenureYears}
              onChange={(e) => onUpdateBesSettings({ tenureYears: e.target.value })}
              className="input-field w-20 py-1 text-xs"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="bes-retired-checkbox"
              checked={besSettings.isRetired}
              onChange={(e) => onUpdateBesSettings({ isRetired: e.target.checked })}
            />
            <span>Emeklilik (%100 hak ediş)</span>
          </label>
        </div>
      ) : null}
    </section>
  );
}
