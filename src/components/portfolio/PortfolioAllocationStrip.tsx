"use client";

import React from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import {
  toDecimal,
  type AssetClass,
  type PortfolioAllocationSummary,
} from "@/core/finance";
import { allocationSegmentColor } from "./AllocationDonutChart";

export interface PortfolioAllocationStripProps {
  summary: PortfolioAllocationSummary;
  selectedAssetClass: AssetClass | null;
  onSelectAssetClass: (assetClass: AssetClass | null) => void;
}

function formatCompactPct(rawPct: string): string {
  try {
    return toDecimal(rawPct)
      .toDecimalPlaces(1, 4)
      .toFixed(1)
      .replace(".", ",");
  } catch {
    return "0,0";
  }
}

/**
 * Portföy sekmesi için kompakt tek satırlık yatay dağılım çubuğu.
 * Toplam portföy değerini (Gizlilik Modu uyumlu), kategori renk segmentlerini
 * ve tıklanınca kategori filtresini seçen kompakt etiketleri sunar.
 */
export function PortfolioAllocationStrip({
  summary,
  selectedAssetClass,
  onSelectAssetClass,
}: PortfolioAllocationStripProps) {
  if (summary.items.length === 0) {
    return null;
  }

  return (
    <section
      aria-label={tr.portfolio.allocationStripTitle}
      data-testid="portfolio-allocation-strip"
      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700">
          {tr.portfolio.allocationStripTitle}
        </span>
        <span
          data-testid="allocation-strip-total"
          className="kr-tabular font-bold text-slate-900"
        >
          {tr.portfolio.allocationStripTotalLabel}:{" "}
          <MaskedAmount amount={summary.totalValueTry} currency="TRY" />
        </span>
      </div>

      <div
        role="img"
        aria-label={tr.portfolio.allocationStripTitle}
        data-testid="allocation-strip-bar"
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
      >
        {summary.items.map((item, idx) => {
          const widthPct = Math.max(0, Math.min(100, Number(item.allocationPct) || 0));
          const isSelected = selectedAssetClass === item.assetClass;
          const isDimmed = selectedAssetClass !== null && !isSelected;
          return (
            <button
              key={item.assetClass}
              type="button"
              aria-label={`${item.label} %${formatCompactPct(item.allocationPct)}`}
              data-testid={`allocation-strip-segment-${item.assetClass}`}
              onClick={() => onSelectAssetClass(isSelected ? null : item.assetClass)}
              className="h-full transition-opacity focus-visible:outline-none"
              style={{
                width: `${widthPct}%`,
                backgroundColor: allocationSegmentColor(idx),
                opacity: isDimmed ? 0.35 : 1,
              }}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5" data-testid="allocation-strip-chips">
        {summary.items.map((item, idx) => {
          const isSelected = selectedAssetClass === item.assetClass;
          return (
            <button
              key={item.assetClass}
              type="button"
              data-testid={`allocation-strip-item-${item.assetClass}`}
              aria-pressed={isSelected}
              onClick={() => onSelectAssetClass(isSelected ? null : item.assetClass)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                isSelected
                  ? "kr-chip-active"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: allocationSegmentColor(idx) }}
              />
              <span>{item.label}</span>
              <span className="kr-tabular font-semibold">
                %{formatCompactPct(item.allocationPct)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
