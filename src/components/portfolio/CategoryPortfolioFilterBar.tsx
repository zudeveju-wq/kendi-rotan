"use client";

import React, { useMemo } from "react";
import Decimal from "decimal.js";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { tr } from "@/content/tr";
import {
  calculatePortfolioDailyPerformance,
  resolveFallbackPortfolioId,
  toDecimal,
  type AssetClass,
  type CustomPortfolio,
  type DailyDisplayCurrency,
  type PortfolioSortKey,
} from "@/core/finance";
import { metricTone, signedPctLabel, type MetricTone } from "./portfolioPresentation";
import { EMPTY_DAILY_CHANGE_INDEX, type DailyChangeIndex } from "./useDailyMarketChanges";

export interface CategoryPortfolioBucket {
  portfolioId: string;
  portfolioName: string;
  holdings: HoldingRecord[];
  totalValueTry: string;
  totalCostTry: string;
  pnlTry: string;
  pnlPct: string;
}

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

function holdingPnlPct(holding: HoldingRecord): Decimal {
  const val = toDecimal(holding.marketValueTry);
  const cost = toDecimal(holding.costTry);
  if (cost.lte(0)) return ZERO;
  return val.minus(cost).div(cost).mul(HUNDRED);
}

function compareHoldings(a: HoldingRecord, b: HoldingRecord, sortBy: PortfolioSortKey): number {
  switch (sortBy) {
    case "pnl_pct_desc": {
      const diff = holdingPnlPct(b).minus(holdingPnlPct(a));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return toDecimal(b.marketValueTry).minus(toDecimal(a.marketValueTry)).toNumber();
    }
    case "cost_desc": {
      const diff = toDecimal(b.costTry).minus(toDecimal(a.costTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.symbol.localeCompare(b.symbol, "tr");
    }
    case "symbol_asc":
      return a.symbol.localeCompare(b.symbol, "tr");
    case "value_desc":
    default: {
      const diff = toDecimal(b.marketValueTry).minus(toDecimal(a.marketValueTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.symbol.localeCompare(b.symbol, "tr");
    }
  }
}

function toneTextColor(tone: MetricTone): string {
  return tone === "positive"
    ? "var(--positive-text)"
    : tone === "negative"
      ? "var(--negative-text)"
      : "var(--text-secondary)";
}

/**
 * Belirli bir varlık sınıfındaki açık pozisyonları portföy bazında gruplar,
 * her portföyün bağımsız değer/maliyet/K-Z özetini Decimal hassasiyetinde hesaplar.
 */
export function buildCategoryPortfolioBuckets(
  rawScopedHoldings: ReadonlyArray<HoldingRecord>,
  assetClass: AssetClass,
  safePortfolios: ReadonlyArray<CustomPortfolio>,
  sortBy: PortfolioSortKey = "value_desc",
): CategoryPortfolioBucket[] {
  if (safePortfolios.length < 2) return [];

  const fallbackId = resolveFallbackPortfolioId(safePortfolios);
  const validIds = new Set(safePortfolios.map((p) => p.id));
  const grouped = new Map<string, HoldingRecord[]>();

  for (const holding of rawScopedHoldings) {
    if (holding.assetClass !== assetClass) continue;
    try {
      if (toDecimal(holding.quantity).lte(0)) continue;
    } catch {
      continue;
    }
    const rawId = typeof holding.portfolioId === "string" ? holding.portfolioId.trim() : "";
    const resolvedId = rawId && validIds.has(rawId) ? rawId : fallbackId;
    const list = grouped.get(resolvedId);
    if (list) list.push(holding);
    else grouped.set(resolvedId, [holding]);
  }

  const buckets: CategoryPortfolioBucket[] = [];
  for (const portfolio of safePortfolios) {
    const list = grouped.get(portfolio.id);
    if (!list || list.length === 0) continue;

    const sorted = [...list].sort((a, b) => compareHoldings(a, b, sortBy));
    let totalVal = ZERO;
    let totalCost = ZERO;
    for (const item of sorted) {
      totalVal = totalVal.plus(toDecimal(item.marketValueTry));
      totalCost = totalCost.plus(toDecimal(item.costTry));
    }
    const pnl = totalVal.minus(totalCost);
    const pnlPct = totalCost.gt(0) ? pnl.div(totalCost).mul(HUNDRED) : ZERO;

    buckets.push({
      portfolioId: portfolio.id,
      portfolioName: portfolio.name,
      holdings: sorted,
      totalValueTry: totalVal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      totalCostTry: totalCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      pnlTry: pnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      pnlPct: pnlPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    });
  }

  return buckets.sort((a, b) => {
    const diff = toDecimal(b.totalValueTry).minus(toDecimal(a.totalValueTry));
    if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
    return a.portfolioName.localeCompare(b.portfolioName, "tr");
  });
}

export interface CategoryPortfolioFilterBarProps {
  assetClass: AssetClass;
  assetClassLabel: string;
  totalCount: number;
  buckets: ReadonlyArray<CategoryPortfolioBucket>;
  selectedPortfolioId: string | "ALL";
  onSelectPortfolio: (portfolioId: string | "ALL") => void;
  dailyChanges?: DailyChangeIndex;
  displayCurrency?: DailyDisplayCurrency;
  usdTryRate?: string;
}

export function CategoryPortfolioFilterBar({
  assetClass,
  assetClassLabel,
  totalCount,
  buckets,
  selectedPortfolioId,
  onSelectPortfolio,
  dailyChanges = EMPTY_DAILY_CHANGE_INDEX,
  displayCurrency = "TRY",
  usdTryRate,
}: CategoryPortfolioFilterBarProps) {
  const { isPrivacyMode } = usePrivacy();

  const activeBucket =
    selectedPortfolioId === "ALL"
      ? null
      : buckets.find((bucket) => bucket.portfolioId === selectedPortfolioId) ?? null;

  const bucketDaily = useMemo(() => {
    if (!activeBucket) return null;
    const report = calculatePortfolioDailyPerformance(activeBucket.holdings, dailyChanges, {
      displayCurrency,
      usdTryRate,
    });
    return {
      currency: report.currency,
      entry: report.byAssetClass.get(assetClass) ?? null,
    };
  }, [activeBucket, assetClass, dailyChanges, displayCurrency, usdTryRate]);

  if (buckets.length < 2) return null;

  const isPnlPositive = activeBucket ? toDecimal(activeBucket.pnlTry).gte(0) : true;
  const dailyEntry = bucketDaily?.entry ?? null;
  const dailyTone: MetricTone = dailyEntry ? metricTone(dailyEntry.dailyChangePct) : "flat";
  const dailyPositivePrefix =
    dailyEntry && !isPrivacyMode && toDecimal(dailyEntry.dailyDelta).gt(0) ? "+" : "";

  return (
    <div
      data-testid={`category-portfolio-filter-${assetClass}`}
      className="space-y-2 border-b border-slate-100 bg-white px-3 py-2"
    >
      <div
        role="group"
        aria-label={`${assetClassLabel} portföy filtresi`}
        className="flex items-center gap-2 overflow-x-auto scrollbar-none"
      >
        <button
          type="button"
          data-testid={`category-pf-chip-${assetClass}-ALL`}
          aria-pressed={selectedPortfolioId === "ALL"}
          onClick={() => onSelectPortfolio("ALL")}
          className={`kr-touch-btn box-border inline-flex h-12 min-h-[48px] shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold leading-none ${
            selectedPortfolioId === "ALL" ? "kr-chip-active" : "kr-btn-secondary"
          }`}
        >
          {tr.common.all} ({totalCount})
        </button>

        {buckets.map((bucket) => {
          const active = selectedPortfolioId === bucket.portfolioId;
          return (
            <button
              key={bucket.portfolioId}
              type="button"
              data-testid={`category-pf-chip-${assetClass}-${bucket.portfolioId}`}
              aria-pressed={active}
              onClick={() => onSelectPortfolio(bucket.portfolioId)}
              className={`kr-touch-btn box-border inline-flex h-12 min-h-[48px] shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold leading-none ${
                active ? "kr-chip-active" : "kr-btn-secondary"
              }`}
            >
              {bucket.portfolioName} ({bucket.holdings.length})
            </button>
          );
        })}
      </div>

      {activeBucket ? (
        <div
          data-testid={`category-pf-summary-${assetClass}`}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
        >
          <span className="font-semibold text-slate-800">
            {activeBucket.portfolioName} · {assetClassLabel}
          </span>

          <div className="kr-tabular flex flex-wrap items-center gap-3">
            <span className="text-slate-600">
              Değer:{" "}
              <strong className="font-bold text-slate-900">
                <MaskedAmount amount={activeBucket.totalValueTry} currency="TRY" />
              </strong>
            </span>

            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>

            <span
              className="font-semibold"
              style={{ color: isPnlPositive ? "var(--positive-text)" : "var(--negative-text)" }}
            >
              Net K/Z:{" "}
              <MaskedAmount amount={activeBucket.pnlTry} currency="TRY" /> (
              <MaskedMetric value={activeBucket.pnlPct} isPercentage maskWhenPrivate={false} />)
            </span>

            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>

            <span
              className="font-semibold"
              style={{ color: dailyEntry ? toneTextColor(dailyTone) : "var(--text-secondary)" }}
            >
              {tr.portfolio.todayLabel}:{" "}
              {dailyEntry && bucketDaily ? (
                <>
                  {dailyPositivePrefix}
                  <MaskedAmount amount={dailyEntry.dailyDelta} currency={bucketDaily.currency} /> (
                  {signedPctLabel(dailyEntry.dailyChangePct)})
                </>
              ) : (
                tr.portfolio.dailyUnavailable
              )}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
