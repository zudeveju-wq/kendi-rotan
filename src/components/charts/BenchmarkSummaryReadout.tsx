"use client";

import React from "react";
import {
  formatSignedPctTr,
  type BenchmarkHoverReadout,
} from "@/components/charts/BenchmarkCompareChartSvg";
import { trMacro } from "@/content/trMacro";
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
export function BenchmarkSummaryReadout({
  comparison,
  hover,
}: {
  comparison: BenchmarkComparisonResult;
  hover: BenchmarkHoverReadout | null;
}) {
  if (!comparison.hasEnoughData) return null;

  if (hover) {
    return (
      <p
        data-testid="benchmark-hover-readout"
        className="kr-tabular flex items-center gap-x-2.5 overflow-hidden whitespace-nowrap text-xs font-semibold text-slate-800"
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
    );
  }

  return (
    <div
      data-testid="benchmark-summary-badges"
      className="kr-tabular flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs"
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
}
