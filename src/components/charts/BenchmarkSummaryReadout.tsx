"use client";

import React from "react";
import {
  BENCHMARK_PORTFOLIO_COLOR,
  BENCHMARK_TARGET_COLOR,
  BENCHMARK_ZERO_COLOR,
  formatSignedPctTr,
  type BenchmarkHoverReadout,
} from "@/components/charts/BenchmarkCompareChartSvg";
import { trMacro } from "@/content/trMacro";
import { toDecimal } from "@/core/finance";
import type { BenchmarkComparisonResult } from "@/core/finance/benchmarkComparisonEngine";

function pctColor(raw: string | null): string {
  if (!raw) return "var(--text-primary)";
  const num = Number(raw);
  if (!Number.isFinite(num) || num === 0) return "var(--text-primary)";
  return num > 0 ? "var(--positive-text)" : "var(--negative-text)";
}

/**
 * Dönem özeti ile imleç okumasını aynı satırda değiştirir.
 * Ayrılınca dönem yüzdelerine döner; satır yüksekliği sabit kalır.
 */
function LineSwatch({ color, testId, dashed = false }: { color: string; testId: string; dashed?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="3"
      viewBox="0 0 16 3"
      data-testid={testId}
      className={`inline-block h-[3px] w-4 shrink-0 ${dashed ? "" : "rounded-full"}`}
    >
      {dashed ? (
        <line x1="0" y1="1.5" x2="16" y2="1.5" stroke={color} strokeWidth="1.5" strokeDasharray="3 2" />
      ) : (
        <rect width="16" height="3" rx="1.5" fill={color} />
      )}
    </svg>
  );
}

export function BenchmarkSummaryReadout({
  comparison,
  hover,
  scopeLabel,
}: {
  comparison: BenchmarkComparisonResult;
  hover: BenchmarkHoverReadout | null;
  scopeLabel: string;
}) {
  if (!comparison.hasEnoughData) return null;

  const metrics = hover ? (
    <p
      data-testid="benchmark-hover-readout"
      className="kr-tabular flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-800"
    >
      <span>{hover.isoDate}</span>
      <span className="text-slate-300">·</span>
      <span>
        {trMacro.benchmark.portfolioLegend}: {formatSignedPctTr(hover.portfolioPct)}
      </span>
      <span className="text-slate-300">·</span>
      <span>
        {comparison.benchmarkLabel}: {formatSignedPctTr(hover.benchmarkPct)}
      </span>
    </p>
  ) : (
    <div
      data-testid="benchmark-summary-badges"
      className="kr-tabular flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs"
    >
      <span data-testid="benchmark-portfolio-pct" className="font-semibold text-slate-800">
        {trMacro.benchmark.portfolioLegend}:{" "}
        <strong style={{ color: pctColor(comparison.portfolioReturnPct) }}>
          {formatSignedPctTr(comparison.portfolioReturnPct)}
        </strong>
      </span>
      <span className="text-slate-300">·</span>
      <span data-testid="benchmark-target-pct" className="font-semibold text-slate-800">
        {comparison.benchmarkLabel}:{" "}
        <strong style={{ color: pctColor(comparison.benchmarkReturnPct) }}>
          {formatSignedPctTr(comparison.benchmarkReturnPct)}
        </strong>
      </span>
      <span className="text-slate-300">·</span>
      <span data-testid="benchmark-alpha-pct" className="font-semibold text-slate-800">
        {trMacro.benchmark.diffLabel}:{" "}
        <strong style={{ color: pctColor(comparison.alphaPct) }}>
          {formatSignedPctTr(comparison.alphaPct)}
        </strong>
      </span>
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div
        data-testid="benchmark-legend"
        className="kr-tabular flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600"
      >
        <span data-testid="benchmark-legend-portfolio" className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-800">
          <LineSwatch color={BENCHMARK_PORTFOLIO_COLOR} testId="benchmark-legend-portfolio-swatch" />
          {trMacro.benchmark.portfolioLegend} ({scopeLabel})
        </span>
        <span data-testid="benchmark-legend-target" className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-800">
          <LineSwatch color={BENCHMARK_TARGET_COLOR} testId="benchmark-legend-target-swatch" />
          {comparison.benchmarkLabel} ({comparison.benchmarkSymbol})
        </span>
        <span data-testid="benchmark-legend-baseline" className="inline-flex items-center gap-1.5 text-slate-500">
          <LineSwatch color={BENCHMARK_ZERO_COLOR} testId="benchmark-legend-zero-swatch" dashed />
          {trMacro.benchmark.baselineLabel}
        </span>
        <span data-testid="benchmark-date-range" className="min-w-0 text-slate-500">
          {comparison.startIsoDate} → {comparison.endIsoDate}
        </span>
      </div>
      {metrics}
      {!hover && toDecimal(comparison.portfolioReturnPct ?? 0).abs().gte(500) ? (
        <p data-testid="benchmark-cashflow-note" className="text-[11px] text-slate-500">
          Dönem içi nakit girişi içerir; doğrudan piyasa getirisi (TWR) kıyası değildir.
        </p>
      ) : null}
    </div>
  );
}
