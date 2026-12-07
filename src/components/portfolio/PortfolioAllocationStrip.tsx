"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import {
  toDecimal,
  type AssetClass,
  type PortfolioAllocationSummary,
  type PortfolioHoldingGroup,
} from "@/core/finance";
import { allocationSegmentColor } from "./AllocationDonutChart";
import {
  formatCompactPct,
  holdingCategorySharePct,
  holdingDisplaySymbol,
} from "./portfolioPresentation";

export interface PortfolioAllocationStripProps {
  summary: PortfolioAllocationSummary;
  selectedAssetClass: AssetClass | null;
  selectedGroup?: PortfolioHoldingGroup<HoldingRecord> | null;
  onSelectAssetClass: (assetClass: AssetClass | null) => void;
}

interface ProductBreakdownItem {
  key: string;
  label: string;
  allocationPct: string;
}

function buildProductBreakdown(
  group: PortfolioHoldingGroup<HoldingRecord>,
): ProductBreakdownItem[] {
  const ranked = group.holdings
    .filter((h) => toDecimal(h.marketValueTry).gt(0))
    .sort((a, b) => {
      const diff = toDecimal(b.marketValueTry).minus(toDecimal(a.marketValueTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.symbol.localeCompare(b.symbol, "tr");
    });

  const needsOther = ranked.length > 5;
  const visible = needsOther ? ranked.slice(0, 4) : ranked;
  const tail = needsOther ? ranked.slice(4) : [];

  const items: ProductBreakdownItem[] = visible.map((h) => ({
    key: h.id,
    label: holdingDisplaySymbol(h.symbol),
    allocationPct: holdingCategorySharePct(String(h.marketValueTry), group.totalValueTry),
  }));

  if (tail.length > 0) {
    const tailTotal = tail
      .reduce((acc, h) => acc.plus(toDecimal(h.marketValueTry)), toDecimal("0"))
      .toFixed(2);
    items.push({
      key: "OTHER",
      label: tr.portfolio.allocationStripOtherLabel,
      allocationPct: holdingCategorySharePct(tailTotal, group.totalValueTry),
    });
  }

  return items;
}

/**
 * Portföy sekmesi için kompakt yatay dağılım çubuğu.
 * Tüm portföy seçiliyken makro kategorileri; bir kategori seçiliyken
 * o kategorideki ürünlerin (ilk 4 + Diğer) dağılımını gösterir.
 */
export function PortfolioAllocationStrip({
  summary,
  selectedAssetClass,
  selectedGroup = null,
  onSelectAssetClass,
}: PortfolioAllocationStripProps) {
  if (summary.items.length === 0) return null;

  const isCategoryMode =
    selectedAssetClass !== null && selectedGroup !== null && selectedGroup.holdings.length > 0;
  const productItems = isCategoryMode ? buildProductBreakdown(selectedGroup) : [];
  const headerTitle = isCategoryMode
    ? `${selectedGroup.label} ${tr.portfolio.allocationStripCategorySuffix}`
    : tr.portfolio.allocationStripTitle;
  const headerTotalTry = isCategoryMode ? selectedGroup.totalValueTry : summary.totalValueTry;

  return (
    <section
      aria-label={headerTitle}
      data-testid="portfolio-allocation-strip"
      data-mode={isCategoryMode ? "category" : "portfolio"}
      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <span data-testid="allocation-strip-title" className="font-semibold text-slate-700">
            {headerTitle}
          </span>
          {isCategoryMode ? (
            <button
              type="button"
              data-testid={`allocation-strip-item-${selectedAssetClass}`}
              aria-pressed="true"
              onClick={() => onSelectAssetClass(null)}
              className="kr-chip-active inline-flex min-h-[28px] items-center rounded-full px-2 py-0.5 text-[11px] font-semibold"
            >
              {selectedGroup.label}
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span data-testid="allocation-strip-total" className="kr-tabular font-bold text-slate-900">
            {tr.portfolio.allocationStripTotalLabel}:{" "}
            <MaskedAmount amount={headerTotalTry} currency="TRY" />
          </span>
          {isCategoryMode ? (
            <button
              type="button"
              data-testid="allocation-strip-reset"
              aria-label={tr.portfolio.allocationStripResetAria}
              onClick={() => onSelectAssetClass(null)}
              className="inline-flex min-h-[28px] items-center rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              ← {tr.portfolio.allocationStripResetLabel}
            </button>
          ) : null}
        </div>
      </div>

      <div
        role="img"
        aria-label={headerTitle}
        data-testid="allocation-strip-bar"
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
      >
        {isCategoryMode
          ? productItems.map((item, idx) => {
              const widthPct = Math.max(0, Math.min(100, Number(item.allocationPct) || 0));
              return (
                <span
                  key={item.key}
                  aria-label={`${item.label} %${formatCompactPct(item.allocationPct)}`}
                  data-testid={`allocation-strip-product-segment-${item.key}`}
                  className="h-full"
                  style={{ width: `${widthPct}%`, backgroundColor: allocationSegmentColor(idx) }}
                />
              );
            })
          : summary.items.map((item, idx) => {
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
        {isCategoryMode
          ? productItems.map((item, idx) => (
              <span
                key={item.key}
                data-testid={`allocation-strip-product-item-${item.key}`}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: allocationSegmentColor(idx) }}
                />
                <span>{item.label}</span>
                <span className="kr-tabular font-semibold">%{formatCompactPct(item.allocationPct)}</span>
              </span>
            ))
          : summary.items.map((item, idx) => {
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
                  <span className="kr-tabular font-semibold">%{formatCompactPct(item.allocationPct)}</span>
                </button>
              );
            })}
      </div>
    </section>
  );
}
