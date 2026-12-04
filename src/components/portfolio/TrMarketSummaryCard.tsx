"use client";

import React from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import type {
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
}

export function TrMarketSummaryCard({
  dividendSummary,
  besSummary,
  realReturn,
  ipoScenario,
}: TrMarketSummaryCardProps) {
  return (
    <section
      aria-label="Türkiye Piyasa Özeti"
      className="rounded-lg border border-slate-200 bg-white p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          Türkiye Piyasa Özeti
        </h2>
        <span className="kr-badge-neutral">Örnek Simülasyon</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs uppercase text-slate-500">Net Temettü</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">
            <MaskedAmount amount={dividendSummary.totalNetTry} currency="TRY" />
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Maliyet Verimi:{" "}
            <MaskedMetric
              value={dividendSummary.yieldOnCostPct ?? "0.00"}
              isPercentage
              maskWhenPrivate={false}
            />
          </p>
        </div>

        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs uppercase text-slate-500">BES %30 Devlet Katkısı</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">
            <MaskedAmount amount={besSummary.totalEligibleStateMatch} currency="TRY" />
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Hak Ediş:{" "}
            <MaskedMetric
              value={besSummary.vestingRatePct}
              isPercentage
              maskWhenPrivate={false}
            />
          </p>
        </div>

        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs uppercase text-slate-500">TÜFE Reel Getiri</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">
            <MaskedMetric
              value={realReturn.realReturnPct}
              isPercentage
              maskWhenPrivate={false}
            />
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Reel Değer: <MaskedAmount amount={realReturn.realEndingValueTry} currency="TRY" />
          </p>
        </div>

        <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs uppercase text-slate-500">
            Halka Arz ({ipoScenario.scenarios.length} Tavan)
          </p>
          <p className="mt-1 text-lg font-semibold text-slate-900">
            <MaskedAmount amount={ipoScenario.finalNetProfitTry} currency="TRY" />
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Tavan Fiyat: <MaskedAmount amount={ipoScenario.finalCeilingPrice} currency="TRY" />
          </p>
        </div>
      </div>
    </section>
  );
}
