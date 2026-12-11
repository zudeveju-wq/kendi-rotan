"use client";

import React, { useEffect, useMemo, useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import type { AssetClass, PortfolioAllocationSummary } from "@/core/finance";
import {
  buildAllocationStripModel,
  type AllocationStripModel,
} from "./allocationChartHelpers";
import { formatCompactPct } from "./portfolioPresentation";

export interface PortfolioAllocationStripProps {
  model?: AllocationStripModel | null;
  summary?: PortfolioAllocationSummary;
  selectedAssetClass?: AssetClass | null;
  onSelectAssetClass?: (assetClass: AssetClass | null) => void;
}

/**
 * Portföy ("Tümü"), kategori ("BIST", "Kripto", vb.) ve kategori-içi portföy
 * görünümleri için dinamik yatay dağılım çubuğu.
 * İlk 5 öğeyi ve varsa kalanları nötr "Diğer" diliminde gösterir;
 * dokununca ilgili dilimi ve etiketi öne çıkarır, tekrar dokununca sıfırlar.
 */
export function PortfolioAllocationStrip({
  model,
  summary,
  selectedAssetClass = null,
  onSelectAssetClass,
}: PortfolioAllocationStripProps) {
  const effectiveModel = useMemo(() => {
    if (model) return model;
    if (!summary) return null;
    return buildAllocationStripModel({
      summary,
      scopedHoldings: [],
      categoryFilter: "ALL",
      activePortfolioName: null,
      categoryPortfolioFilter: null,
      portfolios: [],
    });
  }, [model, summary]);

  const [selectedKey, setSelectedKey] = useState<string | null>(selectedAssetClass);
  const scopeKey = effectiveModel?.scopeKey ?? "";

  useEffect(() => {
    setSelectedKey(selectedAssetClass ?? null);
  }, [scopeKey, selectedAssetClass]);

  if (!effectiveModel || effectiveModel.items.length === 0) {
    return null;
  }

  const handleToggle = (key: string) => {
    const next = selectedKey === key ? null : key;
    setSelectedKey(next);
    if (onSelectAssetClass) {
      onSelectAssetClass(next as AssetClass | null);
    }
  };

  return (
    <section
      aria-label={effectiveModel.title}
      data-testid="portfolio-allocation-strip"
      data-scope-key={effectiveModel.scopeKey}
      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span data-testid="allocation-strip-title" className="font-semibold text-slate-700">
          {effectiveModel.title}
        </span>
        <span
          data-testid="allocation-strip-total"
          className="kr-tabular font-bold text-slate-900"
        >
          {tr.portfolio.allocationStripTotalLabel}:{" "}
          <MaskedAmount amount={effectiveModel.totalValueTry} currency="TRY" />
        </span>
      </div>

      <div
        role="img"
        aria-label={effectiveModel.title}
        data-testid="allocation-strip-bar"
        className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200"
      >
        {effectiveModel.items.map((item) => {
          const isSelected = selectedKey === item.key;
          const isDimmed = selectedKey !== null && !isSelected;
          return (
            <button
              key={item.key}
              type="button"
              aria-label={`${item.label} %${formatCompactPct(item.allocationPct)}`}
              data-testid={`allocation-strip-segment-${item.key}`}
              data-segment-color={item.color}
              data-selected={isSelected ? "true" : "false"}
              onClick={() => handleToggle(item.key)}
              className="h-full transition-opacity focus-visible:outline-none"
              style={{
                width: `${item.visualWidthPct}%`,
                backgroundColor: item.color,
                opacity: isDimmed ? 0.35 : 1,
              }}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5" data-testid="allocation-strip-chips">
        {effectiveModel.items.map((item) => {
          const isSelected = selectedKey === item.key;
          const isDimmed = selectedKey !== null && !isSelected;
          return (
            <button
              key={item.key}
              type="button"
              data-testid={`allocation-strip-item-${item.key}`}
              data-selected={isSelected ? "true" : "false"}
              aria-pressed={isSelected}
              onClick={() => handleToggle(item.key)}
              style={{ opacity: isDimmed ? 0.45 : 1 }}
              className={`inline-flex items-center gap-1.5 rounded-md border-0 px-2.5 py-1 text-xs font-medium transition-all ${
                isSelected
                  ? "kr-chip-active"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              <span
                aria-hidden="true"
                data-testid={`allocation-strip-dot-${item.key}`}
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              <span>{item.label}</span>
              <span className="kr-tabular font-semibold">%{formatCompactPct(item.allocationPct)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
