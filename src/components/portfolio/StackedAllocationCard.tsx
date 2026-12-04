"use client";

import React from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import type { PortfolioAllocationSummary } from "@/core/finance";

export interface StackedAllocationCardProps {
  summary: PortfolioAllocationSummary;
  forcePrivate?: boolean;
}

const SEGMENT_COLORS = [
  "var(--accent-primary)",
  "var(--positive)",
  "var(--accent-gold)",
  "var(--negative)",
  "var(--text-secondary)",
] as const;

/**
 * Tek varlikta da cok varlikta da temiz gorunen erisilebilir
 * Yatay Yigilmis Dagilim Cubugu (Stacked Allocation Bar) ve aciklamali gosterge.
 */
export function StackedAllocationCard({ summary, forcePrivate }: StackedAllocationCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  if (summary.items.length === 0) {
    return (
      <section
        aria-label="Portföy Dağılım Grafiği"
        data-testid="stacked-allocation-card"
        data-allocation-state="empty"
        className="kr-card p-4"
      >
        <h3 className="text-base font-semibold text-slate-900">Portföy Dağılımı</h3>
        <p className="mt-3 text-sm text-slate-500">Portföyde henüz varlık bulunmuyor.</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Portföy Dağılım Grafiği"
      data-testid="stacked-allocation-card"
      data-allocation-state="ready"
      data-privacy-masked={masked ? "true" : "false"}
      className="kr-card p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Portföy Dağılımı</h3>
          <p className="text-xs text-slate-600">{summary.holdingCount} pozisyon</p>
        </div>
        <div className="text-right">
          <p className="kr-tabular text-sm font-semibold text-slate-900">
            <MaskedAmount amount={summary.totalValueTry} currency="TRY" forcePrivate={masked} />
          </p>
          <p className="kr-tabular text-xs text-slate-600">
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

      <div
        role="img"
        aria-label="Varlık sınıfı yatay dağılım çubuğu"
        className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200"
      >
        {summary.items.map((item, idx) => {
          const pct = Math.max(0, Math.min(100, Number(item.allocationPct) || 0));
          const color = SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
          return (
            <div
              key={item.assetClass}
              data-testid={`allocation-bar-${item.assetClass}`}
              style={{
                width: `${pct}%`,
                minWidth: pct > 0 ? "6px" : "0px",
                backgroundColor: color,
              }}
              title={`${item.label}: %${item.allocationPct}`}
            />
          );
        })}
      </div>

      <ul className="space-y-2">
        {summary.items.map((item, idx) => {
          const color = SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
          return (
            <li
              key={item.assetClass}
              data-testid={`allocation-legend-${item.assetClass}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="font-medium text-slate-900">{item.label}</span>
              </div>
              <div className="kr-tabular flex items-baseline gap-2">
                <span className="font-semibold text-slate-900">
                  <MaskedAmount amount={item.valueTry} currency="TRY" forcePrivate={masked} />
                </span>
                <span className="text-slate-600">%{item.allocationPct}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
