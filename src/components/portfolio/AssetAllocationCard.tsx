"use client";

import React from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import type { PortfolioAllocationSummary } from "@/core/finance";

export interface AssetAllocationCardProps {
  summary: PortfolioAllocationSummary;
  forcePrivate?: boolean;
}

/**
 * Tum varlik siniflari, TL/Fon alt kirilimlari ve 15 dk gecikmeli kaynak
 * rozetlerini Gizlilik Modu (****) uyumlu sekilde gosterir.
 */
export function AssetAllocationCard({ summary, forcePrivate }: AssetAllocationCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  if (summary.items.length === 0) {
    return (
      <section
        aria-label="Varlik Sinifi Dagilimi"
        data-allocation-state="empty"
        className="rounded-lg border border-slate-200 bg-white p-4"
      >
        <h2 className="text-base font-semibold text-slate-900">Varlik Sinifi Dagilimi</h2>
        <p className="mt-3 text-sm text-slate-500">Portfoyde henuz varlik bulunmuyor.</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Varlik Sinifi Dagilimi"
      data-allocation-state="ready"
      data-privacy-masked={masked ? "true" : "false"}
      className="rounded-lg border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Varlik Sinifi Dagilimi</h2>
          <p className="text-xs text-slate-500">{summary.holdingCount} pozisyon</p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-slate-900">
            <MaskedAmount amount={summary.totalValueTry} currency="TRY" forcePrivate={masked} />
          </p>
          <p className="text-xs text-slate-500">
            Getiri:{" "}
            <MaskedMetric
              value={summary.returnPct}
              isPercentage
              maskWhenPrivate={false}
              forcePrivate={masked}
            />
          </p>
        </div>
      </div>

      <ul className="mt-3 space-y-3">
        {summary.items.map((item) => (
          <li
            key={item.assetClass}
            data-asset-class={item.assetClass}
            className="rounded-md border border-slate-100 bg-slate-50 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-slate-900">{item.label}</span>
                {item.delayedCount > 0 ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                    15 dk gecikmeli
                  </span>
                ) : null}
                {item.staleCount > 0 ? (
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-800">
                    Bayat veri
                  </span>
                ) : null}
              </div>
              <div className="text-right text-sm">
                <span className="font-semibold text-slate-900">
                  <MaskedAmount amount={item.valueTry} currency="TRY" forcePrivate={masked} />
                </span>
                <span className="ml-2 text-xs text-slate-500">%{item.allocationPct}</span>
              </div>
            </div>

            {item.subBreakdowns.length > 0 ? (
              <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-600">
                {item.subBreakdowns.map((sub) => (
                  <li
                    key={sub.subType}
                    data-sub-type={sub.subType}
                    className="flex items-center justify-between"
                  >
                    <span>{sub.label}</span>
                    <span>
                      <MaskedAmount amount={sub.valueTry} currency="TRY" forcePrivate={masked} />{" "}
                      <span className="text-slate-600">(%{sub.allocationPct})</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
