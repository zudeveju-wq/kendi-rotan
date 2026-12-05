"use client";

import React, { useState } from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import type { PortfolioAllocationSummary } from "@/core/finance";
import {
  ALLOCATION_SEGMENT_COLORS,
  AllocationDonutChart,
} from "./AllocationDonutChart";

export type AllocationViewMode = "donut" | "bar";

export interface StackedAllocationCardProps {
  summary: PortfolioAllocationSummary;
  forcePrivate?: boolean;
  defaultViewMode?: AllocationViewMode;
}

/**
 * Tek varlıkta da çok varlıkta da temiz görünen erişilebilir
 * Etkileşimli Halka (Donut) ve Yatay Yığılmış Dağılım Çubuğu kartı.
 */
export function StackedAllocationCard({
  summary,
  forcePrivate,
  defaultViewMode = "donut",
}: StackedAllocationCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;
  const [viewMode, setViewMode] = useState<AllocationViewMode>(defaultViewMode);
  const [selectedAssetClass, setSelectedAssetClass] = useState<string | null>(null);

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

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Dağılım görünümü">
            <button
              type="button"
              data-testid="allocation-view-donut"
              aria-pressed={viewMode === "donut"}
              onClick={() => setViewMode("donut")}
              className={`kr-touch-target inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border px-3 text-xs font-semibold ${
                viewMode === "donut"
                  ? "kr-chip-active"
                  : "border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Halka
            </button>
            <button
              type="button"
              data-testid="allocation-view-bar"
              aria-pressed={viewMode === "bar"}
              onClick={() => setViewMode("bar")}
              className={`kr-touch-target inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border px-3 text-xs font-semibold ${
                viewMode === "bar"
                  ? "kr-chip-active"
                  : "border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Çubuk
            </button>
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
      </div>

      {viewMode === "donut" ? (
        <AllocationDonutChart
          items={summary.items}
          totalValueTry={summary.totalValueTry}
          masked={masked}
          selectedAssetClass={selectedAssetClass}
          onSelectAssetClass={setSelectedAssetClass}
        />
      ) : (
        <div
          role="img"
          aria-label="Varlık sınıfı yatay dağılım çubuğu"
          className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200"
        >
          {summary.items.map((item, idx) => {
            const pct = Math.max(0, Math.min(100, Number(item.allocationPct) || 0));
            const color = ALLOCATION_SEGMENT_COLORS[idx % ALLOCATION_SEGMENT_COLORS.length];
            const isSelected = selectedAssetClass === item.assetClass;
            const isDimmed = selectedAssetClass !== null && !isSelected;
            return (
              <div
                key={item.assetClass}
                data-testid={`allocation-bar-${item.assetClass}`}
                style={{
                  width: `${pct}%`,
                  minWidth: pct > 0 ? "6px" : "0px",
                  backgroundColor: color,
                  opacity: isDimmed ? 0.45 : 1,
                }}
                title={`${item.label}: %${item.allocationPct}`}
              />
            );
          })}
        </div>
      )}

      <ul className="space-y-2">
        {summary.items.map((item, idx) => {
          const color = ALLOCATION_SEGMENT_COLORS[idx % ALLOCATION_SEGMENT_COLORS.length];
          const isSelected = selectedAssetClass === item.assetClass;
          return (
            <li
              key={item.assetClass}
              data-testid={`allocation-legend-${item.assetClass}`}
              data-highlighted={isSelected ? "true" : "false"}
              onMouseEnter={() => setSelectedAssetClass(item.assetClass)}
              onMouseLeave={() => setSelectedAssetClass(null)}
              onClick={() =>
                setSelectedAssetClass(isSelected ? null : item.assetClass)
              }
              className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs transition-colors cursor-pointer ${
                isSelected
                  ? "border-slate-400 bg-slate-100"
                  : "border-slate-100 bg-slate-50"
              }`}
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
