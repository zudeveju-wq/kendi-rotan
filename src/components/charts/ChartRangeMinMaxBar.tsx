"use client";

import React, { useMemo } from "react";
import { MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import {
  lockActiveChartSeries,
  type ChartViewMode,
  type CurrencyCode,
  type OhlcPoint,
} from "@/core/finance";

export interface ChartPeriodRange {
  min: string;
  max: string;
}

/**
 * Grafik noktalarının seçili dönemdeki En Düşük ve En Yüksek değerlerini
 * aktif grafik serisiyle birebir aynı kanonik noktalar üzerinden `decimal.js` ile hesaplar.
 */
export function computeChartPeriodRange(
  points: ReadonlyArray<OhlcPoint>,
  viewMode: ChartViewMode = "candlestick",
): ChartPeriodRange | null {
  const locked = lockActiveChartSeries(points, viewMode);
  if (locked.minValue === null || locked.maxValue === null) {
    return null;
  }
  return {
    min: locked.minValue,
    max: locked.maxValue,
  };
}

export interface ChartRangeMinMaxBarProps {
  points: ReadonlyArray<OhlcPoint>;
  currency: CurrencyCode;
  viewMode?: ChartViewMode;
  forcePrivate?: boolean;
}

/**
 * Portföy değer grafiğinin hemen altında seçili dönem için En Düşük · En Yüksek tek satır özeti.
 */
export function ChartRangeMinMaxBar({
  points,
  currency,
  viewMode = "candlestick",
  forcePrivate,
}: ChartRangeMinMaxBarProps) {
  const range = useMemo(() => computeChartPeriodRange(points, viewMode), [points, viewMode]);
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
          <MaskedUnitPrice amount={range.min} currency={currency} forcePrivate={forcePrivate} />
        </strong>
      </span>
      <span aria-hidden="true" className="hidden text-slate-400 sm:inline">
        ·
      </span>
      <span data-testid="chart-period-max">
        {tr.overviewPolish.chartMaxLabel}:{" "}
        <strong className="font-semibold text-slate-800">
          <MaskedUnitPrice amount={range.max} currency={currency} forcePrivate={forcePrivate} />
        </strong>
      </span>
    </div>
  );
}
