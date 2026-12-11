import Decimal from "decimal.js";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { tr } from "@/content/tr";
import {
  ASSET_CLASS_LABELS,
  resolveFallbackPortfolioId,
  toDecimal,
  type AssetClass,
  type CustomPortfolio,
  type PortfolioAllocationSummary,
} from "@/core/finance";
import { holdingDisplaySymbol } from "./portfolioPresentation";

/**
 * K/Z yeşil-kırmızısından bilinçli olarak ayrışan sabit kategorik palet.
 * Açık ve koyu temada yüksek okunabilirlik sağlar.
 */
export const CATEGORICAL_PALETTE = [
  "#6366f1", // Indigo
  "#f59e0b", // Amber
  "#8b5cf6", // Menekşe
  "#06b6d4", // Camgöbeği
  "#f97316", // Mercan
  "#64748b", // Kayrak
] as const;

export const OTHER_SLICE_COLOR = "#94a3b8";
export const STRIP_VISIBLE_LIMIT = 5;
export const STRIP_OTHER_KEY = "DIGER";
const MIN_VISUAL_WIDTH_PCT = 4;

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export function allocationSegmentColor(index: number, key?: string): string {
  if (key === STRIP_OTHER_KEY) return OTHER_SLICE_COLOR;
  return CATEGORICAL_PALETTE[index % CATEGORICAL_PALETTE.length] ?? CATEGORICAL_PALETTE[0];
}

export interface AllocationStripItem {
  key: string;
  label: string;
  valueTry: string;
  allocationPct: string;
  visualWidthPct: number;
  color: string;
  isOther?: boolean;
}

export interface AllocationStripModel {
  title: string;
  scopeKey: string;
  totalValueTry: string;
  items: AllocationStripItem[];
}

function buildTopSlices(
  rawItems: ReadonlyArray<{ key: string; label: string; value: Decimal }>,
): AllocationStripItem[] {
  const ranked = rawItems
    .filter((item) => item.value.gt(0))
    .sort((a, b) => {
      const diff = b.value.minus(a.value);
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.label.localeCompare(b.label, "tr");
    });

  if (ranked.length === 0) return [];

  const total = ranked.reduce((acc, item) => acc.plus(item.value), ZERO);
  const needsOther = ranked.length > STRIP_VISIBLE_LIMIT;
  const head = needsOther ? ranked.slice(0, STRIP_VISIBLE_LIMIT) : ranked;
  const tail = needsOther ? ranked.slice(STRIP_VISIBLE_LIMIT) : [];

  const grouped = head.map((item, idx) => ({
    key: item.key,
    label: item.label,
    value: item.value,
    color: allocationSegmentColor(idx, item.key),
    isOther: false,
  }));

  if (tail.length > 0) {
    grouped.push({
      key: STRIP_OTHER_KEY,
      label: tr.portfolio.allocationStripOtherLabel,
      value: tail.reduce((acc, item) => acc.plus(item.value), ZERO),
      color: OTHER_SLICE_COLOR,
      isOther: true,
    });
  }

  const realPcts = grouped.map((item) =>
    total.gt(0) ? item.value.div(total).mul(HUNDRED) : ZERO,
  );
  const clamped = realPcts.map((pct) => Math.max(MIN_VISUAL_WIDTH_PCT, pct.toNumber()));
  const clampedSum = clamped.reduce((acc, val) => acc + val, 0);

  return grouped.map((item, idx) => ({
    key: item.key,
    label: item.label,
    valueTry: item.value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    allocationPct: realPcts[idx].toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    visualWidthPct: clampedSum > 0 ? Number(((clamped[idx] / clampedSum) * 100).toFixed(2)) : 0,
    color: item.color,
    isOther: item.isOther,
  }));
}

export interface CategoryPortfolioSelection {
  assetClass: AssetClass;
  portfolioId: string;
  portfolioName: string;
}

export function buildAllocationStripModel(params: {
  summary: PortfolioAllocationSummary | undefined;
  scopedHoldings: ReadonlyArray<HoldingRecord>;
  categoryFilter: AssetClass | "ALL";
  activePortfolioName: string | null;
  categoryPortfolioFilter: CategoryPortfolioSelection | null;
  portfolios: ReadonlyArray<CustomPortfolio>;
}): AllocationStripModel | null {
  const {
    summary,
    scopedHoldings,
    categoryFilter,
    activePortfolioName,
    categoryPortfolioFilter,
    portfolios,
  } = params;

  const targetCategory =
    categoryPortfolioFilter?.assetClass ?? (categoryFilter !== "ALL" ? categoryFilter : null);

  if (targetCategory) {
    const validIds = new Set(portfolios.map((p) => p.id));
    const fallbackId = portfolios.length > 0 ? resolveFallbackPortfolioId(portfolios) : undefined;
    const bySymbol = new Map<string, Decimal>();
    let totalDec = ZERO;

    for (const h of scopedHoldings) {
      if (h.assetClass !== targetCategory) continue;
      try {
        if (toDecimal(h.quantity).lte(0)) continue;
      } catch {
        continue;
      }
      if (categoryPortfolioFilter) {
        const pid = h.portfolioId && validIds.has(h.portfolioId) ? h.portfolioId : fallbackId;
        if (pid !== categoryPortfolioFilter.portfolioId) continue;
      }
      const val = toDecimal(h.marketValueTry);
      if (val.lte(0)) continue;
      const sym = holdingDisplaySymbol(h.symbol);
      bySymbol.set(sym, (bySymbol.get(sym) ?? ZERO).plus(val));
      totalDec = totalDec.plus(val);
    }

    const items = buildTopSlices(
      Array.from(bySymbol.entries()).map(([sym, value]) => ({
        key: sym,
        label: sym,
        value,
      })),
    );
    if (items.length === 0) return null;

    const catLabel = ASSET_CLASS_LABELS[targetCategory] ?? targetCategory;
    const pfLabel = categoryPortfolioFilter?.portfolioName ?? activePortfolioName;
    const title = pfLabel
      ? `${catLabel} · ${pfLabel} ${tr.portfolio.allocationStripCategorySuffix}`
      : `${catLabel} ${tr.portfolio.allocationStripCategorySuffix}`;

    return {
      title,
      scopeKey: `${targetCategory}:${categoryPortfolioFilter?.portfolioId ?? activePortfolioName ?? "ALL"}`,
      totalValueTry: totalDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      items,
    };
  }

  if (!summary || summary.items.length === 0) return null;
  const items = buildTopSlices(
    summary.items.map((item) => ({
      key: item.assetClass,
      label: item.label,
      value: toDecimal(item.valueTry),
    })),
  );
  if (items.length === 0) return null;

  const title = activePortfolioName
    ? `${activePortfolioName} ${tr.portfolio.allocationStripCategorySuffix}`
    : tr.portfolio.allocationStripTitle;

  return {
    title,
    scopeKey: `ALL:${activePortfolioName ?? "ALL"}`,
    totalValueTry: summary.totalValueTry,
    items,
  };
}
