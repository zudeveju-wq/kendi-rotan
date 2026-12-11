"use client";

import React, { useEffect, useMemo, useState } from "react";
import { trMacro } from "@/content/trMacro";
import {
  BENCHMARK_DEFINITIONS,
  computeBenchmarkComparison,
  computeBenchmarkSvgGeometry,
  deriveGramGoldTrySeries,
  getBenchmarkDefinition,
  type BenchmarkId,
} from "@/core/finance/benchmarkComparisonEngine";
import type { ChartTimeframe, OhlcPoint } from "@/core/finance/marketChartData";
import { toDecimal } from "@/core/finance";

const BENCHMARK_CACHE_TTL_MS = 5 * 60 * 1000;
const benchmarkHistoryCache = new Map<string, { expiresAt: number; points: OhlcPoint[] }>();

export function clearBenchmarkHistoryCache(): void {
  benchmarkHistoryCache.clear();
}

async function fetchBenchmarkHistoryCached(
  market: string,
  symbol: string,
  timeframe: ChartTimeframe,
  signal: AbortSignal,
): Promise<OhlcPoint[]> {
  const key = `${market}:${symbol}:${timeframe}`;
  const now = Date.now();
  const cached = benchmarkHistoryCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.points;
  }

  const url = `/api/market-prices/history?symbol=${encodeURIComponent(
    symbol,
  )}&market=${encodeURIComponent(market)}&timeframe=${encodeURIComponent(timeframe)}`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return [];
    const json = (await res.json()) as { found?: boolean; points?: OhlcPoint[] };
    const points = json?.found && Array.isArray(json.points) ? json.points : [];
    if (points.length > 0) {
      benchmarkHistoryCache.set(key, { expiresAt: now + BENCHMARK_CACHE_TTL_MS, points });
    }
    return points;
  } catch {
    return [];
  }
}

export interface PortfolioBenchmarkCompareCardProps {
  portfolioPoints: ReadonlyArray<OhlcPoint>;
  timeframe: ChartTimeframe;
  portfolioScopeLabel?: string;
  defaultBenchmarkId?: BenchmarkId;
  benchmarkHistoriesOverride?: Partial<Record<BenchmarkId, ReadonlyArray<OhlcPoint>>>;
}

const chipClass = (active: boolean) =>
  `kr-touch-target shrink-0 whitespace-nowrap rounded-md border px-3 text-xs font-semibold transition-colors ${
    active ? "kr-chip-active" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
  }`;

function pctColor(raw: string | null): string {
  if (!raw) return "var(--text-primary)";
  const num = Number(raw);
  if (!Number.isFinite(num) || num === 0) return "var(--text-primary)";
  return num > 0 ? "var(--positive-text)" : "var(--negative-text)";
}

function formatSignedPctTr(raw: string | null): string {
  if (!raw) return "%0,00";
  const dec = toDecimal(raw);
  const absFormatted = dec.abs().toFixed(2).replace(".", ",");
  if (dec.gt(0)) return `+%${absFormatted}`;
  if (dec.lt(0)) return `-%${absFormatted}`;
  return `%${absFormatted}`;
}

/**
 * %0 başlangıç bazlı portföy vs. benchmark kıyaslama kartı.
 * LightweightMarketChart.tsx'e dokunmadan saf responsive SVG ile 2 eğri + %0 kesikli çizgi çizer.
 */
export function PortfolioBenchmarkCompareCard({
  portfolioPoints,
  timeframe,
  portfolioScopeLabel = trMacro.benchmark.portfolioScopeAll,
  defaultBenchmarkId = "GOLD",
  benchmarkHistoriesOverride,
}: PortfolioBenchmarkCompareCardProps) {
  const [selectedId, setSelectedId] = useState<BenchmarkId>(defaultBenchmarkId);
  const [fetchedPoints, setFetchedPoints] = useState<OhlcPoint[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const selectedDef = useMemo(() => getBenchmarkDefinition(selectedId), [selectedId]);
  const overriddenPoints = benchmarkHistoriesOverride?.[selectedId];

  useEffect(() => {
    if (overriddenPoints !== undefined) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);

    const load = async () => {
      if (selectedDef.id === "GOLD") {
        const [goldPts, fxPts] = await Promise.all([
          fetchBenchmarkHistoryCached(selectedDef.historyMarket, selectedDef.historySymbol, timeframe, controller.signal),
          fetchBenchmarkHistoryCached("FX", "USD", timeframe, controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setFetchedPoints(deriveGramGoldTrySeries(goldPts, fxPts));
      } else {
        const pts = await fetchBenchmarkHistoryCached(
          selectedDef.historyMarket,
          selectedDef.historySymbol,
          timeframe,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setFetchedPoints(pts);
      }
    };

    load().finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [overriddenPoints, selectedDef, timeframe]);

  const activeBenchmarkPoints = overriddenPoints ?? fetchedPoints;

  const comparison = useMemo(
    () =>
      computeBenchmarkComparison({
        benchmarkId: selectedId,
        portfolioPoints,
        benchmarkPoints: activeBenchmarkPoints,
      }),
    [selectedId, portfolioPoints, activeBenchmarkPoints],
  );

  const geometry = useMemo(
    () => computeBenchmarkSvgGeometry(comparison.points, 480, 170, 16),
    [comparison.points],
  );

  return (
    <div
      data-testid="portfolio-benchmark-compare-card"
      className="kr-card mt-3 min-w-0 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900">{trMacro.benchmark.title}</h3>
          <p className="text-xs text-slate-600">
            {portfolioScopeLabel} · {timeframe}
          </p>
        </div>

        {comparison.hasEnoughData ? (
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
        ) : null}
      </div>

      <div
        role="group"
        aria-label={trMacro.benchmark.selectorAria}
        data-testid="benchmark-chip-group"
        className="flex gap-1.5 overflow-x-auto pb-0.5"
      >
        {BENCHMARK_DEFINITIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`benchmark-chip-${item.id}`}
            aria-pressed={selectedId === item.id}
            onClick={() => setSelectedId(item.id)}
            className={chipClass(selectedId === item.id)}
          >
            {trMacro.benchmark.chips[item.id]}
          </button>
        ))}
      </div>

      {loading && !comparison.hasEnoughData ? (
        <div
          data-testid="benchmark-loading-state"
          className="rounded-lg bg-slate-50 px-3 py-6 text-center text-xs text-slate-500 animate-pulse"
        >
          {trMacro.benchmark.loading}
        </div>
      ) : !comparison.hasEnoughData ? (
        <div
          data-testid="benchmark-empty-state"
          className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-5 text-center text-xs text-slate-500"
        >
          {trMacro.benchmark.emptyInsufficient}
        </div>
      ) : (
        <div className="min-w-0 space-y-2">
          <svg
            viewBox="0 0 480 170"
            role="img"
            aria-label={`${portfolioScopeLabel} ve ${comparison.benchmarkLabel} %0 bazlı kıyaslama grafiği`}
            data-testid="benchmark-compare-svg"
            className="h-40 w-full rounded-lg bg-slate-50/70"
          >
            <line
              x1="16"
              x2="464"
              y1={geometry.zeroY}
              y2={geometry.zeroY}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="4 4"
              data-testid="benchmark-zero-baseline"
            />
            <polyline
              fill="none"
              stroke="#f59e0b"
              strokeWidth="2"
              points={geometry.benchmarkPolyline}
              data-testid="benchmark-target-line"
            />
            <polyline
              fill="none"
              stroke="var(--positive)"
              strokeWidth="2.5"
              points={geometry.portfolioPolyline}
              data-testid="benchmark-portfolio-line"
            />
          </svg>

          <div className="kr-tabular flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: "var(--positive)" }} />
                {trMacro.benchmark.portfolioLegend}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-amber-500" />
                {comparison.benchmarkLabel} ({comparison.benchmarkSymbol})
              </span>
              <span>{trMacro.benchmark.baselineLabel}</span>
            </div>
            <span>
              {comparison.startIsoDate} → {comparison.endIsoDate}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
