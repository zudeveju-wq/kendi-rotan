import Decimal from "decimal.js";
import {
  ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  type AssetClass,
  type AssetSubType,
} from "./assetClasses";
import type { DecimalInput } from "./index";
import { normalizeMatchSymbol } from "./marketValuation";
import type { PortfolioTradeRecord } from "./portfolioTradeEngine";

export type PortfolioSortKey =
  | "value_desc"
  | "pnl_pct_desc"
  | "cost_desc"
  | "symbol_asc";

export interface GroupableHoldingLike {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  quantity: DecimalInput;
  marketValueTry: DecimalInput;
  costTry: DecimalInput;
  costUsdHistorical?: string;
  averageCostTry?: string;
  averageCostUsdHistorical?: string;
  realizedPnlTry?: string;
  realizedPnlUsd?: string;
  trades?: PortfolioTradeRecord[];
  portfolioId?: string;
  priceAsOf?: string | null;
  staleSince?: string | null;
}

export type ConsolidatedHolding<T extends GroupableHoldingLike> = T & {
  isConsolidated?: boolean;
  constituentHoldings?: T[];
};

export interface PortfolioHoldingGroup<T extends GroupableHoldingLike> {
  assetClass: AssetClass;
  label: string;
  holdings: T[];
  holdingCount: number;
  totalValueTry: string;
  totalCostTry: string;
  pnlTry: string;
  pnlPct: string;
  allocationPct: string;
}

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

function safeDecimal(raw: DecimalInput): Decimal {
  try {
    const dec = new Decimal(raw);
    return dec.isFinite() ? dec : ZERO;
  } catch {
    return ZERO;
  }
}

function holdingPnlPct(holding: GroupableHoldingLike): Decimal {
  const val = safeDecimal(holding.marketValueTry);
  const cost = safeDecimal(holding.costTry);
  if (cost.lte(0)) {
    return ZERO;
  }
  return val.minus(cost).div(cost).mul(HUNDRED);
}

function compareHoldings<T extends GroupableHoldingLike>(
  a: T,
  b: T,
  sortBy: PortfolioSortKey,
): number {
  switch (sortBy) {
    case "pnl_pct_desc": {
      const diff = holdingPnlPct(b).minus(holdingPnlPct(a));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return safeDecimal(b.marketValueTry).minus(safeDecimal(a.marketValueTry)).toNumber();
    }
    case "cost_desc": {
      const diff = safeDecimal(b.costTry).minus(safeDecimal(a.costTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.symbol.localeCompare(b.symbol, "tr");
    }
    case "symbol_asc":
      return a.symbol.localeCompare(b.symbol, "tr");
    case "value_desc":
    default: {
      const diff = safeDecimal(b.marketValueTry).minus(safeDecimal(a.marketValueTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.symbol.localeCompare(b.symbol, "tr");
    }
  }
}

function compareGroups<T extends GroupableHoldingLike>(
  a: PortfolioHoldingGroup<T>,
  b: PortfolioHoldingGroup<T>,
  sortBy: PortfolioSortKey,
): number {
  switch (sortBy) {
    case "pnl_pct_desc": {
      const diff = safeDecimal(b.pnlPct).minus(safeDecimal(a.pnlPct));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return safeDecimal(b.totalValueTry).minus(safeDecimal(a.totalValueTry)).toNumber();
    }
    case "cost_desc": {
      const diff = safeDecimal(b.totalCostTry).minus(safeDecimal(a.totalCostTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.label.localeCompare(b.label, "tr");
    }
    case "symbol_asc":
      return a.label.localeCompare(b.label, "tr");
    case "value_desc":
    default: {
      const diff = safeDecimal(b.totalValueTry).minus(safeDecimal(a.totalValueTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.label.localeCompare(b.label, "tr");
    }
  }
}

function pickOldestIso(values: ReadonlyArray<string | null | undefined>): string | null {
  let oldestMs = Number.POSITIVE_INFINITY;
  let oldestIso: string | null = null;
  for (const raw of values) {
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms < oldestMs) {
      oldestMs = ms;
      oldestIso = raw;
    }
  }
  return oldestIso;
}

/**
 * "Tümü" portföy modunda farklı portföylerdeki aynı sembollü açık pozisyonları
 * Decimal hassasiyetiyle tek konsolide satırda birleştirir; alt kırılımı constituentHoldings'te korur.
 */
export function consolidateHoldingsBySymbol<T extends GroupableHoldingLike>(
  holdings: ReadonlyArray<T>,
): Array<ConsolidatedHolding<T>> {
  const openHoldings = holdings.filter((h) => safeDecimal(h.quantity).gt(0));
  const buckets = new Map<string, T[]>();

  for (const h of openHoldings) {
    const norm = normalizeMatchSymbol(h.symbol, h.assetClass, h.subType) || h.symbol.trim().toUpperCase();
    const key = `${h.assetClass}:${norm}`;
    const list = buckets.get(key);
    if (list) list.push(h);
    else buckets.set(key, [h]);
  }

  const out: Array<ConsolidatedHolding<T>> = [];
  for (const bucket of buckets.values()) {
    if (bucket.length === 1) {
      const only = bucket[0]!;
      out.push({ ...only, isConsolidated: false, constituentHoldings: [only] });
      continue;
    }

    const sorted = [...bucket].sort((a, b) => {
      const diff = safeDecimal(b.marketValueTry).minus(safeDecimal(a.marketValueTry));
      return diff.gt(0) ? 1 : diff.lt(0) ? -1 : a.id.localeCompare(b.id);
    });
    const lead = sorted[0]!;
    let totalQty = ZERO;
    let totalVal = ZERO;
    let totalCost = ZERO;
    let totalCostUsd = ZERO;
    let hasCostUsd = false;
    let totalRealizedTry = ZERO;
    let totalRealizedUsd = ZERO;
    const allTrades: PortfolioTradeRecord[] = [];

    for (const item of sorted) {
      totalQty = totalQty.plus(safeDecimal(item.quantity));
      totalVal = totalVal.plus(safeDecimal(item.marketValueTry));
      totalCost = totalCost.plus(safeDecimal(item.costTry));
      if (item.costUsdHistorical) {
        const usdDec = safeDecimal(item.costUsdHistorical);
        if (usdDec.gt(0)) {
          totalCostUsd = totalCostUsd.plus(usdDec);
          hasCostUsd = true;
        }
      }
      if (item.realizedPnlTry) totalRealizedTry = totalRealizedTry.plus(safeDecimal(item.realizedPnlTry));
      if (item.realizedPnlUsd) totalRealizedUsd = totalRealizedUsd.plus(safeDecimal(item.realizedPnlUsd));
      if (Array.isArray(item.trades)) allTrades.push(...item.trades);
    }

    allTrades.sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
    const avgCostTry = totalQty.gt(0) ? totalCost.div(totalQty).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4) : "0.0000";
    const avgCostUsd = hasCostUsd && totalQty.gt(0)
      ? totalCostUsd.div(totalQty).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4)
      : undefined;

    out.push({
      ...lead,
      quantity: totalQty.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(),
      marketValueTry: totalVal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      costTry: totalCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      averageCostTry: avgCostTry,
      ...(hasCostUsd ? { costUsdHistorical: totalCostUsd.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2) } : {}),
      ...(avgCostUsd ? { averageCostUsdHistorical: avgCostUsd } : {}),
      realizedPnlTry: totalRealizedTry.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      realizedPnlUsd: totalRealizedUsd.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      trades: allTrades,
      priceAsOf: pickOldestIso(sorted.map((item) => item.priceAsOf)),
      staleSince: pickOldestIso(sorted.map((item) => item.staleSince)),
      isConsolidated: true,
      constituentHoldings: sorted,
    });
  }

  return out;
}

/**
 * Acik portfoy pozisyonlarini varlik sinifina gore gruplar, Decimal hassasiyetiyle
 * grup toplamlarini/agirliklarini hesaplar ve secilen olcute gore siralar.
 */
export function groupPortfolioHoldings<T extends GroupableHoldingLike>(
  holdings: ReadonlyArray<T>,
  options?: {
    sortBy?: PortfolioSortKey;
    categoryFilter?: AssetClass | "ALL";
    consolidateBySymbol?: boolean;
  },
): PortfolioHoldingGroup<T>[] {
  const sortBy = options?.sortBy ?? "value_desc";
  const categoryFilter = options?.categoryFilter ?? "ALL";

  const openHoldings: T[] = options?.consolidateBySymbol
    ? (consolidateHoldingsBySymbol(holdings) as T[])
    : holdings.filter((h) => safeDecimal(h.quantity).gt(0));
  if (openHoldings.length === 0) {
    return [];
  }

  let totalPortfolioValue = ZERO;
  const buckets = new Map<AssetClass, T[]>();

  for (const h of openHoldings) {
    totalPortfolioValue = totalPortfolioValue.plus(safeDecimal(h.marketValueTry));
    const list = buckets.get(h.assetClass);
    if (list) {
      list.push(h);
    } else {
      buckets.set(h.assetClass, [h]);
    }
  }

  const groups: PortfolioHoldingGroup<T>[] = [];

  for (const assetClass of ASSET_CLASSES) {
    const bucket = buckets.get(assetClass);
    if (!bucket || bucket.length === 0) continue;
    if (categoryFilter !== "ALL" && categoryFilter !== assetClass) continue;

    let groupValue = ZERO;
    let groupCost = ZERO;
    for (const item of bucket) {
      groupValue = groupValue.plus(safeDecimal(item.marketValueTry));
      groupCost = groupCost.plus(safeDecimal(item.costTry));
    }

    const pnl = groupValue.minus(groupCost);
    const pnlPct = groupCost.gt(0)
      ? pnl.div(groupCost).mul(HUNDRED)
      : ZERO;
    const allocationPct = totalPortfolioValue.gt(0)
      ? groupValue.div(totalPortfolioValue).mul(HUNDRED)
      : ZERO;

    const sortedItems = [...bucket].sort((a, b) => compareHoldings(a, b, sortBy));

    groups.push({
      assetClass,
      label: ASSET_CLASS_LABELS[assetClass],
      holdings: sortedItems,
      holdingCount: sortedItems.length,
      totalValueTry: groupValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      totalCostTry: groupCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      pnlTry: pnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      pnlPct: pnlPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      allocationPct: allocationPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    });
  }

  return groups.sort((a, b) => compareGroups(a, b, sortBy));
}

export interface CategoryValuationSummary {
  assetClass: AssetClass;
  label: string;
  valueTry: string;
  costTry: string;
  pnlTry: string;
  pnlPct: string;
  count: number;
}

const CHART_CATEGORY_LABEL: Record<AssetClass, string> = {
  TL_CASH: "Nakit",
  BIST: "BIST",
  COMMODITY: "Emtia",
  FX: "Döviz",
  FUND: "Fon / BES",
  EUROBOND: "Eurobond",
  CRYPTO: "Kripto",
  US_EQUITY: "ABD Hisse",
};

/** Açık pozisyonu olan sınıfların Decimal değer, maliyet ve net K/Z özeti. */
export function listOpenCategoryValuations<T extends GroupableHoldingLike>(
  holdings: ReadonlyArray<T>,
): CategoryValuationSummary[] {
  return groupPortfolioHoldings(holdings).map((group) => ({
    assetClass: group.assetClass,
    label: CHART_CATEGORY_LABEL[group.assetClass],
    valueTry: group.totalValueTry,
    costTry: group.totalCostTry,
    pnlTry: group.pnlTry,
    pnlPct: group.pnlPct,
    count: group.holdingCount,
  }));
}
