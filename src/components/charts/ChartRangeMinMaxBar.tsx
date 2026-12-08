"use client";

import React, { useMemo } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import { toDecimal, type CurrencyCode, type OhlcPoint } from "@/core/finance";

export interface ChartPeriodRange {
  min: string;
  max: string;
}

/**
 * Grafik noktalarının seçili dönemdeki En Düşük ve En Yüksek değerlerini
 * kayan nokta hatası olmadan `decimal.js` ile hesaplar.
 */
export function computeChartPeriodRange(
  points: ReadonlyArray<OhlcPoint>,
): ChartPeriodRange | null {
  let minDec: ReturnType<typeof toDecimal> | null = null;
  let maxDec: ReturnType<typeof toDecimal> | null = null;

  for (const point of points) {
    const lowRaw = Number.isFinite(point.low) ? point.low : point.value;
    const highRaw = Number.isFinite(point.high) ? point.high : point.value;
    if (!Number.isFinite(lowRaw) || !Number.isFinite(highRaw)) {
      continue;
    }
    const lowDec = toDecimal(lowRaw);
    const highDec = toDecimal(highRaw);
    if (minDec === null || lowDec.lt(minDec)) {
      minDec = lowDec;
    }
    if (maxDec === null || highDec.gt(maxDec)) {
      maxDec = highDec;
    }
  }

  if (!minDec || !maxDec) {
    return null;
  }
  return {
    min: minDec.toFixed(2),
    max: maxDec.toFixed(2),
  };
}

export interface ChartRangeMinMaxBarProps {
  points: ReadonlyArray<OhlcPoint>;
  currency: CurrencyCode;
  forcePrivate?: boolean;
}

/**
 * Portföy değer grafiğinin hemen altında seçili dönem için En Düşük · En Yüksek tek satır özeti.
 */
export function ChartRangeMinMaxBar({
  points,
  currency,
  forcePrivate,
}: ChartRangeMinMaxBarProps) {
  const range = useMemo(() => computeChartPeriodRange(points), [points]);
  if (!range) {
    return null;
  }

  return (
    <div
      data-testid="chart-period-minmax"
      className="kr-tabular mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs text-slate-600"
    >
      <span data-testid="chart-period-min">
        {tr.overviewPolish.chartMinLabel}:{" "}
        <strong className="font-semibold text-slate-800">
          <MaskedAmount amount={range.min} currency={currency} forcePrivate={forcePrivate} />
        </strong>
      </span>
      <span aria-hidden="true" className="hidden text-slate-400 sm:inline">
        ·
      </span>
      <span data-testid="chart-period-max">
        {tr.overviewPolish.chartMaxLabel}:{" "}
        <strong className="font-semibold text-slate-800">
          <MaskedAmount amount={range.max} currency={currency} forcePrivate={forcePrivate} />
        </strong>
      </span>
    </div>
  );
}
