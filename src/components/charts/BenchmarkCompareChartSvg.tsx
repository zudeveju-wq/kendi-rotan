"use client";

import React from "react";
import { trMacro } from "@/content/trMacro";
import { toDecimal } from "@/core/finance";
import type {
  BenchmarkComparisonResult,
  BenchmarkSvgGeometry,
} from "@/core/finance/benchmarkComparisonEngine";

export const BENCHMARK_PORTFOLIO_COLOR = "#3B82F6";
export const BENCHMARK_TARGET_COLOR = "#F59E0B";
export const BENCHMARK_ZERO_COLOR = "#64748B";

export function formatSignedPctTr(raw: string | null): string {
  if (!raw) return "%0,00";
  const dec = toDecimal(raw);
  const absFormatted = dec.abs().toFixed(2).replace(".", ",");
  if (dec.gt(0)) return `+%${absFormatted}`;
  if (dec.lt(0)) return `-%${absFormatted}`;
  return `%${absFormatted}`;
}

export function formatAxisPctTr(raw: string): string {
  const dec = toDecimal(raw);
  if (dec.isZero()) return "%0";
  const absFormatted = dec.abs().toFixed(1).replace(".", ",");
  return dec.gt(0) ? `+%${absFormatted}` : `-%${absFormatted}`;
}

export interface BenchmarkCompareChartSvgProps {
  comparison: BenchmarkComparisonResult;
  geometry: BenchmarkSvgGeometry;
  scopeLabel: string;
}

/**
 * Tam genişlik (%100) responsive SVG benchmark kıyaslama grafiği:
 * Sol kenarda Y ekseni yüzde etiketleri (max %, %0, min %),
 * sabit mavi portföy çizgisi (#3B82F6), sabit amber benchmark çizgisi (#F59E0B),
 * kesikli gri %0,00 referans çizgisi (#64748B) ve açık renkli lejant.
 */
export function BenchmarkCompareChartSvg({
  comparison,
  geometry,
  scopeLabel,
}: BenchmarkCompareChartSvgProps) {
  const labelX = Math.max(4, geometry.plotLeft - 8);
  const maxLabelY = geometry.plotTop + 4;
  const minLabelY = geometry.plotBottom + 3;
  const rawZeroY = geometry.zeroY + 4;
  const zeroLabelY =
    Math.abs(rawZeroY - maxLabelY) < 13
      ? maxLabelY + 13
      : Math.abs(rawZeroY - minLabelY) < 13
        ? minLabelY - 13
        : rawZeroY;

  return (
    <div className="min-w-0 space-y-2.5">
      <div
        data-testid="benchmark-legend"
        className="kr-tabular flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] text-slate-600"
      >
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span
            data-testid="benchmark-legend-portfolio"
            className="inline-flex items-center gap-1.5 font-medium text-slate-800"
          >
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-4 rounded-full"
              style={{ backgroundColor: BENCHMARK_PORTFOLIO_COLOR }}
            />
            {trMacro.benchmark.portfolioLegend} ({scopeLabel})
          </span>

          <span
            data-testid="benchmark-legend-target"
            className="inline-flex items-center gap-1.5 font-medium text-slate-800"
          >
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-4 rounded-full"
              style={{ backgroundColor: BENCHMARK_TARGET_COLOR }}
            />
            {comparison.benchmarkLabel} ({comparison.benchmarkSymbol})
          </span>

          <span
            data-testid="benchmark-legend-baseline"
            className="inline-flex items-center gap-1.5 text-slate-500"
          >
            <span
              aria-hidden="true"
              className="inline-block w-4 border-t-2 border-dashed"
              style={{ borderColor: BENCHMARK_ZERO_COLOR }}
            />
            {trMacro.benchmark.baselineLabel}
          </span>
        </div>

        <span data-testid="benchmark-date-range" className="text-slate-500">
          {comparison.startIsoDate} → {comparison.endIsoDate}
        </span>
      </div>

      <svg
        viewBox="0 0 640 200"
        role="img"
        aria-label={`${scopeLabel} ve ${comparison.benchmarkLabel} %0 bazlı kıyaslama grafiği`}
        data-testid="benchmark-compare-svg"
        className="block h-48 w-full rounded-lg bg-slate-50/70 sm:h-52"
      >
        {/* Yatay yardımcı çizgiler (üst ve alt sınır) */}
        <line
          x1={geometry.plotLeft}
          x2={geometry.plotRight}
          y1={geometry.plotTop}
          y2={geometry.plotTop}
          stroke="#e2e8f0"
          strokeWidth="1"
        />
        <line
          x1={geometry.plotLeft}
          x2={geometry.plotRight}
          y1={geometry.plotBottom}
          y2={geometry.plotBottom}
          stroke="#e2e8f0"
          strokeWidth="1"
        />

        {/* %0,00 kesikli referans çizgisi */}
        <line
          x1={geometry.plotLeft}
          x2={geometry.plotRight}
          y1={geometry.zeroY}
          y2={geometry.zeroY}
          stroke={BENCHMARK_ZERO_COLOR}
          strokeWidth="1.25"
          strokeDasharray="4 4"
          data-testid="benchmark-zero-baseline"
        />

        {/* Y ekseni yüzde etiketleri (max %, %0, min %) */}
        <text
          x={labelX}
          y={maxLabelY}
          textAnchor="end"
          fontSize="11"
          fill="#475569"
          data-testid="benchmark-y-max"
        >
          {formatAxisPctTr(geometry.maxPct)}
        </text>
        <text
          x={labelX}
          y={zeroLabelY}
          textAnchor="end"
          fontSize="11"
          fontWeight="600"
          fill={BENCHMARK_ZERO_COLOR}
          data-testid="benchmark-y-zero"
        >
          %0
        </text>
        <text
          x={labelX}
          y={minLabelY}
          textAnchor="end"
          fontSize="11"
          fill="#475569"
          data-testid="benchmark-y-min"
        >
          {formatAxisPctTr(geometry.minPct)}
        </text>

        {/* Benchmark eğrisi (sabit amber) */}
        <polyline
          fill="none"
          stroke={BENCHMARK_TARGET_COLOR}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={geometry.benchmarkPolyline}
          data-testid="benchmark-target-line"
        />

        {/* Portföy eğrisi (sabit mavi) */}
        <polyline
          fill="none"
          stroke={BENCHMARK_PORTFOLIO_COLOR}
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={geometry.portfolioPolyline}
          data-testid="benchmark-portfolio-line"
        />
      </svg>
    </div>
  );
}
