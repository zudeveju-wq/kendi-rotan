"use client";

import React, { useEffect, useRef, useState } from "react";
import { trMacro } from "@/content/trMacro";
import { PRIVACY_MASK, toDecimal } from "@/core/finance";
import {
  getBenchmarkDefinition,
  type BenchmarkComparisonResult,
  type BenchmarkSvgGeometry,
} from "@/core/finance/benchmarkComparisonEngine";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";

export const BENCHMARK_PORTFOLIO_COLOR = "#3B82F6";
export const BENCHMARK_TARGET_COLOR = "#F59E0B";
export const BENCHMARK_ZERO_COLOR = "#94A3B8";
const VIEWBOX_WIDTH = 640;

export interface BenchmarkHoverReadout {
  isoDate: string;
  portfolioPct: string;
  benchmarkPct: string;
}

export function formatBenchmarkQuoteTr(raw: string): string {
  const dec = toDecimal(raw);
  const absFixed = dec.abs().toDecimalPlaces(2).toFixed(2);
  const [intPart, frac] = absFixed.split(".");
  const grouped = (intPart ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${dec.isNegative() ? "-" : ""}${grouped},${frac ?? "00"}`;
}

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
  onHoverReadout?: (hover: BenchmarkHoverReadout | null) => void;
}

function nearestPointIndex(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  plotLeft: number,
  plotRight: number,
  pointCount: number,
): number {
  if (pointCount <= 1 || rectWidth <= 0) return 0;
  const viewX = ((clientX - rectLeft) / rectWidth) * VIEWBOX_WIDTH;
  const inner = Math.max(1, plotRight - plotLeft);
  const ratio = (viewX - plotLeft) / inner;
  const idx = Math.round(ratio * Math.max(1, pointCount - 1));
  return Math.min(pointCount - 1, Math.max(0, idx));
}

function polylineX(polyline: string, index: number): number {
  const x = Number((polyline.split(" ")[index] ?? "").split(",")[0]);
  return Number.isFinite(x) ? x : 0;
}

function LegendCapsule({ color, testId }: { color: string; testId: string }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="3"
      viewBox="0 0 16 3"
      data-testid={testId}
      className="inline-block h-[3px] w-4 shrink-0 rounded-full"
    >
      <rect width="16" height="3" rx="1.5" fill={color} />
    </svg>
  );
}

function confirmLine(comparison: BenchmarkComparisonResult, masked: boolean): string | null {
  const start = comparison.benchmarkStartPrice;
  const end = comparison.benchmarkEndPrice;
  if (!start || !end) return null;
  const suffix = getBenchmarkDefinition(comparison.benchmarkId).currency === "TRY" ? " TL" : "";
  if (masked) return `${comparison.benchmarkLabel}: ${PRIVACY_MASK} → ${PRIVACY_MASK}`;
  return `${comparison.benchmarkLabel}: ${formatBenchmarkQuoteTr(start)} → ${formatBenchmarkQuoteTr(end)}${suffix}`;
}

/**
 * Tam genişlik (%100) responsive SVG benchmark kıyaslama grafiği:
 * Sol kenarda Y ekseni yüzde etiketleri, sabit mavi/amber eğriler,
 * kesikli açık gri %0 çizgisi (#94A3B8) ve SVG lejant kapsülleri.
 */
export function BenchmarkCompareChartSvg({
  comparison,
  geometry,
  scopeLabel,
  onHoverReadout,
}: BenchmarkCompareChartSvgProps) {
  const { isPrivacyMode } = usePrivacy();
  const [guideX, setGuideX] = useState<number | null>(null);
  const hoverIndexRef = useRef<number | null>(null);
  const onHoverRef = useRef(onHoverReadout);
  onHoverRef.current = onHoverReadout;

  useEffect(() => {
    hoverIndexRef.current = null;
    setGuideX(null);
    onHoverRef.current?.(null);
  }, [comparison]);

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const idx = nearestPointIndex(
      event.clientX,
      rect.left,
      rect.width,
      geometry.plotLeft,
      geometry.plotRight,
      comparison.points.length,
    );
    if (hoverIndexRef.current === idx) return;
    const point = comparison.points[idx];
    if (!point) return;
    hoverIndexRef.current = idx;
    setGuideX(polylineX(geometry.portfolioPolyline, idx));
    onHoverRef.current?.({
      isoDate: point.isoDate,
      portfolioPct: point.portfolioPct,
      benchmarkPct: point.benchmarkPct,
    });
  };

  const onPointerLeave = () => {
    hoverIndexRef.current = null;
    setGuideX(null);
    onHoverRef.current?.(null);
  };

  const priceText = confirmLine(comparison, isPrivacyMode);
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
            <LegendCapsule color={BENCHMARK_PORTFOLIO_COLOR} testId="benchmark-legend-portfolio-swatch" />
            {trMacro.benchmark.portfolioLegend} ({scopeLabel})
          </span>

          <span
            data-testid="benchmark-legend-target"
            className="inline-flex items-center gap-1.5 font-medium text-slate-800"
          >
            <LegendCapsule color={BENCHMARK_TARGET_COLOR} testId="benchmark-legend-target-swatch" />
            {comparison.benchmarkLabel} ({comparison.benchmarkSymbol})
          </span>

          <span
            data-testid="benchmark-legend-baseline"
            className="inline-flex items-center gap-1.5 text-slate-500"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="3"
              viewBox="0 0 16 3"
              data-testid="benchmark-legend-zero-swatch"
              className="inline-block h-[3px] w-4 shrink-0"
            >
              <line
                x1="0"
                y1="1.5"
                x2="16"
                y2="1.5"
                stroke={BENCHMARK_ZERO_COLOR}
                strokeWidth="1.5"
                strokeDasharray="3 2"
              />
            </svg>
            {trMacro.benchmark.baselineLabel}
          </span>
        </div>

        <span data-testid="benchmark-date-range" className="text-slate-500">
          {comparison.startIsoDate} → {comparison.endIsoDate}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${VIEWBOX_WIDTH} 200`}
        role="img"
        aria-label={`${scopeLabel} ve ${comparison.benchmarkLabel} %0 bazlı kıyaslama grafiği`}
        data-testid="benchmark-compare-svg"
        className="block h-48 w-full rounded-lg bg-slate-50/70 sm:h-52"
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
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

        {guideX !== null ? (
          <line
            x1={guideX}
            x2={guideX}
            y1={geometry.plotTop}
            y2={geometry.plotBottom}
            stroke={BENCHMARK_ZERO_COLOR}
            strokeWidth="1"
            pointerEvents="none"
            data-testid="benchmark-hover-guide"
          />
        ) : null}
      </svg>

      {priceText ? (
        <p data-testid="benchmark-price-confirm" className="kr-tabular text-xs text-slate-600">
          {priceText}
        </p>
      ) : null}
    </div>
  );
}
