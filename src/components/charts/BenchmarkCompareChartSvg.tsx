"use client";

import React, { useEffect, useRef, useState } from "react";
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

/** Y etiketleri solda, tarih etiketleri altta kalacak viewBox ve kenar boşlukları. */
export const BENCHMARK_SVG_FRAME = {
  width: 640,
  height: 228,
  padding: { left: 78, right: 18, top: 14, bottom: 34 },
} as const;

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

function groupThousandsTr(rawFixed: string): string {
  const [intPart, frac] = rawFixed.split(".");
  const grouped = (intPart ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return frac !== undefined ? `${grouped},${frac}` : grouped;
}

export function formatSignedPctTr(raw: string | null): string {
  if (!raw) return "%0,00";
  try {
    const dec = toDecimal(raw);
    if (!dec.isFinite()) return "%0,00";
    const absFormatted = groupThousandsTr(dec.abs().toFixed(2));
    if (dec.gt(0)) return `+%${absFormatted}`;
    if (dec.lt(0)) return `-%${absFormatted}`;
    return `%${absFormatted}`;
  } catch {
    return "%0,00";
  }
}

export function formatAxisPctTr(raw: string): string {
  try {
    const dec = toDecimal(raw);
    if (!dec.isFinite() || dec.isZero()) return "%0";
    const abs = dec.abs();
    const digits = abs.gte("0.1") ? 1 : 2;
    const absFormatted = groupThousandsTr(abs.toFixed(digits));
    return dec.gt(0) ? `+%${absFormatted}` : `-%${absFormatted}`;
  } catch {
    return "%0";
  }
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
  const viewX = ((clientX - rectLeft) / rectWidth) * BENCHMARK_SVG_FRAME.width;
  const inner = Math.max(1, plotRight - plotLeft);
  const ratio = (viewX - plotLeft) / inner;
  const idx = Math.round(ratio * Math.max(1, pointCount - 1));
  return Math.min(pointCount - 1, Math.max(0, idx));
}

function polylineX(polyline: string, index: number): number {
  const x = Number((polyline.split(" ")[index] ?? "").split(",")[0]);
  return Number.isFinite(x) ? x : 0;
}

function finiteCoord(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function safePolyline(points: string): string {
  if (!points || points.includes("NaN") || points.includes("Infinity")) return "";
  return points;
}

function shortTrDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match ? `${match[3]}.${match[2]}` : iso;
}

function placeYLabels(geometry: BenchmarkSvgGeometry) {
  const maxText = formatAxisPctTr(geometry.maxPct);
  const minText = formatAxisPctTr(geometry.minPct);
  const labelX = Math.max(36, finiteCoord(geometry.plotLeft, 78) - 8);
  const maxY = Math.max(12, finiteCoord(geometry.plotTop, 14) + 11);
  const minY = Math.max(maxY + 16, finiteCoord(geometry.plotBottom, 190) - 4);
  let zeroY = finiteCoord(geometry.zeroY, (maxY + minY) / 2) + 4;
  if (Math.abs(zeroY - maxY) < 14) zeroY = maxY + 14;
  if (Math.abs(zeroY - minY) < 14) zeroY = minY - 14;
  const low = Math.min(maxY + 12, minY - 12);
  const high = Math.max(maxY + 12, minY - 12);
  zeroY = Math.min(high, Math.max(low, zeroY));
  return {
    labelX,
    maxY,
    minY,
    zeroY,
    maxText,
    minText,
  };
}

function confirmLine(comparison: BenchmarkComparisonResult, masked: boolean): string | null {
  const start = comparison.benchmarkStartPrice;
  const end = comparison.benchmarkEndPrice;
  if (!start || !end) return null;
  const suffix =
    comparison.benchmarkId === "BIST100"
      ? " puan"
      : getBenchmarkDefinition(comparison.benchmarkId).currency === "TRY"
        ? " TL"
        : "";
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
  const yLabels = placeYLabels(geometry);
  const portfolioLine = safePolyline(geometry.portfolioPolyline);
  const benchmarkLine = safePolyline(geometry.benchmarkPolyline);
  const firstIso = comparison.points[0]?.isoDate ?? comparison.startIsoDate;
  const lastIso = comparison.points[comparison.points.length - 1]?.isoDate ?? comparison.endIsoDate;
  const midIso =
    comparison.points.length > 2
      ? comparison.points[Math.floor((comparison.points.length - 1) / 2)]?.isoDate
      : null;
  const dateY = BENCHMARK_SVG_FRAME.height - 10;
  const plotLeft = finiteCoord(geometry.plotLeft, BENCHMARK_SVG_FRAME.padding.left);
  const plotRight = finiteCoord(geometry.plotRight, BENCHMARK_SVG_FRAME.width - BENCHMARK_SVG_FRAME.padding.right);
  const plotTop = finiteCoord(geometry.plotTop, BENCHMARK_SVG_FRAME.padding.top);
  const plotBottom = finiteCoord(geometry.plotBottom, BENCHMARK_SVG_FRAME.height - BENCHMARK_SVG_FRAME.padding.bottom);
  const zeroY = finiteCoord(geometry.zeroY, (plotTop + plotBottom) / 2);

  return (
    <div className="min-w-0 space-y-2">
      <svg
        viewBox={`0 0 ${BENCHMARK_SVG_FRAME.width} ${BENCHMARK_SVG_FRAME.height}`}
        role="img"
        aria-label={`${scopeLabel} ve ${comparison.benchmarkLabel} %0 bazlı kıyaslama grafiği`}
        data-testid="benchmark-compare-svg"
        className="kr-benchmark-svg block h-48 w-full rounded-lg bg-slate-50/70 sm:h-52"
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
      >
        {/* Yatay yardımcı çizgiler (üst ve alt sınır) */}
        <line x1={plotLeft} x2={plotRight} y1={plotTop} y2={plotTop} stroke="var(--kr-paper-line, #e2e8f0)" strokeWidth="1" />
        <line x1={plotLeft} x2={plotRight} y1={plotBottom} y2={plotBottom} stroke="var(--kr-paper-line, #e2e8f0)" strokeWidth="1" />
        <line
          x1={plotLeft}
          x2={plotRight}
          y1={zeroY}
          y2={zeroY}
          stroke={BENCHMARK_ZERO_COLOR}
          strokeWidth="1.25"
          strokeDasharray="4 4"
          data-testid="benchmark-zero-baseline"
        />
        <text x={yLabels.labelX} y={yLabels.maxY} textAnchor="end" fontSize="11" fill="var(--kr-paper-muted, #94a3b8)" className="kr-tabular" data-testid="benchmark-y-max" visibility={yLabels.maxText === "%0" ? "hidden" : "visible"}>
          {yLabels.maxText}
        </text>
        <text x={yLabels.labelX} y={yLabels.zeroY} textAnchor="end" fontSize="11" fontWeight="600" fill={BENCHMARK_ZERO_COLOR} className="kr-tabular" data-testid="benchmark-y-zero">
          %0
        </text>
        <text x={yLabels.labelX} y={yLabels.minY} textAnchor="end" fontSize="11" fill="var(--kr-paper-muted, #94a3b8)" className="kr-tabular" data-testid="benchmark-y-min" visibility={yLabels.minText === "%0" ? "hidden" : "visible"}>
          {yLabels.minText}
        </text>
        <text x={plotLeft} y={dateY} textAnchor="start" fontSize="11" fill="var(--kr-paper-muted, #64748b)" className="kr-tabular" data-testid="benchmark-x-start">
          {shortTrDate(firstIso)}
        </text>
        {midIso ? (
          <text x={(plotLeft + plotRight) / 2} y={dateY} textAnchor="middle" fontSize="11" fill="var(--kr-paper-muted, #64748b)" className="kr-tabular" data-testid="benchmark-x-mid">
            {shortTrDate(midIso)}
          </text>
        ) : null}
        <text x={plotRight} y={dateY} textAnchor="end" fontSize="11" fill="var(--kr-paper-muted, #64748b)" className="kr-tabular" data-testid="benchmark-x-end">
          {shortTrDate(lastIso)}
        </text>
        {benchmarkLine ? (
          <polyline fill="none" stroke={BENCHMARK_TARGET_COLOR} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={benchmarkLine} data-testid="benchmark-target-line" />
        ) : null}
        {portfolioLine ? (
          <polyline fill="none" stroke={BENCHMARK_PORTFOLIO_COLOR} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" points={portfolioLine} data-testid="benchmark-portfolio-line" />
        ) : null}
        {guideX !== null && Number.isFinite(guideX) ? (
          <line x1={guideX} x2={guideX} y1={plotTop} y2={plotBottom} stroke={BENCHMARK_ZERO_COLOR} strokeWidth="1" pointerEvents="none" data-testid="benchmark-hover-guide" />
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
