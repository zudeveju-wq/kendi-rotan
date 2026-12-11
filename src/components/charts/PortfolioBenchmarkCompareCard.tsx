"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BenchmarkCompareChartSvg,
  formatSignedPctTr,
} from "@/components/charts/BenchmarkCompareChartSvg";
import {
  clearBenchmarkHistoryCache,
  fetchBenchmarkHistoryCached,
} from "@/components/charts/benchmarkHistoryClient";
import { useRealPortfolioHistory } from "@/components/charts/useRealPortfolioHistory";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { trMacro } from "@/content/trMacro";
import {
  BENCHMARK_DEFINITIONS,
  BENCHMARK_RANGES,
  buildBenchmarkScopeOptions,
  computeBenchmarkComparison,
  computeBenchmarkSvgGeometry,
  deriveGramGoldTrySeries,
  filterHoldingsByBenchmarkScope,
  getBenchmarkDefinition,
  mapBenchmarkRangeToHistoryTimeframe,
  sumScopeMarketValueTry,
  type BenchmarkId,
  type BenchmarkRange,
  type BenchmarkScopeId,
  type ChartTimeframe,
  type CurrencyCode,
  type CustomPortfolio,
  type OhlcPoint,
  type PortfolioFilterId,
} from "@/core/finance";

export { clearBenchmarkHistoryCache };

function initialRangeFromTimeframe(tf?: ChartTimeframe): BenchmarkRange {
  if (tf === "1Y" || tf === "TÜMÜ" || tf === "1A") return tf;
  return "1A";
}

export interface PortfolioBenchmarkCompareCardProps {
  portfolioPoints: ReadonlyArray<OhlcPoint>;
  timeframe?: ChartTimeframe;
  defaultRange?: BenchmarkRange;
  portfolioScopeLabel?: string;
  defaultBenchmarkId?: BenchmarkId;
  benchmarkHistoriesOverride?: Partial<Record<BenchmarkId, ReadonlyArray<OhlcPoint>>>;
  holdings?: ReadonlyArray<HoldingRecord>;
  usdTryRate?: string;
  displayCurrency?: CurrencyCode;
  currentPortfolioTry?: string;
  besStateVestingRatio?: string;
  customPortfolios?: ReadonlyArray<CustomPortfolio>;
  activePortfolioId?: PortfolioFilterId;
  scopePortfolioPointsOverride?: Partial<Record<BenchmarkScopeId, ReadonlyArray<OhlcPoint>>>;
}

const chipClass = (active: boolean) =>
  `kr-touch-target shrink-0 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition-colors ${
    active ? "kr-chip-active" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
  }`;

const rangeBtnClass = (active: boolean) =>
  `kr-touch-target shrink-0 whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors ${
    active
      ? "bg-slate-900 text-white shadow-sm"
      : "bg-transparent text-slate-600 hover:bg-slate-200/70"
  }`;

function pctColor(raw: string | null): string {
  if (!raw) return "var(--text-primary)";
  const num = Number(raw);
  if (!Number.isFinite(num) || num === 0) return "var(--text-primary)";
  return num > 0 ? "var(--positive-text)" : "var(--negative-text)";
}

/**
 * %0 başlangıç bazlı portföy vs. benchmark kıyaslama kartı.
 * Bağımsız zaman aralığı (1A · 3A · 6A · YBB · 1Y · TÜMÜ), kapsam seçici
 * (Tümü / aktif varlık sınıfları / özel portföyler) ve tam genişlik Y eksenli SVG grafik sunar.
 */
export function PortfolioBenchmarkCompareCard({
  portfolioPoints,
  timeframe = "1A",
  defaultRange,
  portfolioScopeLabel,
  defaultBenchmarkId = "GOLD",
  benchmarkHistoriesOverride,
  holdings = [],
  usdTryRate = "1",
  displayCurrency = "TRY",
  currentPortfolioTry,
  besStateVestingRatio,
  customPortfolios = [],
  activePortfolioId,
  scopePortfolioPointsOverride,
}: PortfolioBenchmarkCompareCardProps) {
  const [selectedId, setSelectedId] = useState<BenchmarkId>(defaultBenchmarkId);
  const [selectedRange, setSelectedRange] = useState<BenchmarkRange>(
    () => defaultRange ?? initialRangeFromTimeframe(timeframe),
  );
  const [fetchedPoints, setFetchedPoints] = useState<OhlcPoint[]>([]);
  const [loadingBench, setLoadingBench] = useState<boolean>(false);

  const scopeOptions = useMemo(
    () => buildBenchmarkScopeOptions(holdings, customPortfolios),
    [holdings, customPortfolios],
  );

  const [selectedScopeId, setSelectedScopeId] = useState<BenchmarkScopeId>(() => {
    if (activePortfolioId && activePortfolioId !== "ALL") {
      const candidate: BenchmarkScopeId = `PORTFOLIO:${activePortfolioId}`;
      if (scopeOptions.some((opt) => opt.id === candidate)) return candidate;
    }
    return "ALL";
  });

  useEffect(() => {
    if (!scopeOptions.some((opt) => opt.id === selectedScopeId)) {
      setSelectedScopeId("ALL");
    }
  }, [scopeOptions, selectedScopeId]);

  const activeScopeOption = useMemo(
    () => scopeOptions.find((opt) => opt.id === selectedScopeId) ?? scopeOptions[0]!,
    [scopeOptions, selectedScopeId],
  );

  const resolvedScopeLabel =
    selectedScopeId === "ALL" && portfolioScopeLabel
      ? portfolioScopeLabel
      : activeScopeOption.label;

  const historyTimeframe = useMemo(
    () => mapBenchmarkRangeToHistoryTimeframe(selectedRange),
    [selectedRange],
  );

  const scopedHoldings = useMemo(
    () => filterHoldingsByBenchmarkScope(holdings, selectedScopeId, customPortfolios),
    [holdings, selectedScopeId, customPortfolios],
  );

  const scopedCurrentTry = useMemo(() => {
    if (selectedScopeId === "ALL" && currentPortfolioTry !== undefined) {
      return currentPortfolioTry;
    }
    return sumScopeMarketValueTry(scopedHoldings);
  }, [currentPortfolioTry, scopedHoldings, selectedScopeId]);

  const useDynamicScopeHistory =
    scopePortfolioPointsOverride?.[selectedScopeId] === undefined && scopedHoldings.length > 0;

  const scopedHistory = useRealPortfolioHistory({
    holdings: useDynamicScopeHistory ? scopedHoldings : [],
    timeframe: historyTimeframe,
    currentPortfolioTry: useDynamicScopeHistory ? scopedCurrentTry : "0",
    usdTryRate,
    displayCurrency,
    assetClassFilter: "ALL",
    besStateVestingRatio: selectedScopeId === "ALL" ? besStateVestingRatio : "1",
  });

  const activePortfolioPoints = useMemo(() => {
    const overridden = scopePortfolioPointsOverride?.[selectedScopeId];
    if (overridden !== undefined) return overridden;
    if (useDynamicScopeHistory && scopedHistory.points.length >= 2) {
      return scopedHistory.points;
    }
    return selectedScopeId === "ALL" ? portfolioPoints : scopedHistory.points;
  }, [
    portfolioPoints,
    scopePortfolioPointsOverride,
    scopedHistory.points,
    selectedScopeId,
    useDynamicScopeHistory,
  ]);

  const selectedDef = useMemo(() => getBenchmarkDefinition(selectedId), [selectedId]);
  const overriddenBenchPoints = benchmarkHistoriesOverride?.[selectedId];

  useEffect(() => {
    if (overriddenBenchPoints !== undefined) {
      setLoadingBench(false);
      return;
    }

    const controller = new AbortController();
    setLoadingBench(true);

    const load = async () => {
      if (selectedDef.id === "GOLD") {
        const [goldPts, fxPts] = await Promise.all([
          fetchBenchmarkHistoryCached(
            selectedDef.historyMarket,
            selectedDef.historySymbol,
            historyTimeframe,
            controller.signal,
          ),
          fetchBenchmarkHistoryCached("FX", "USD", historyTimeframe, controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setFetchedPoints(deriveGramGoldTrySeries(goldPts, fxPts));
      } else {
        const pts = await fetchBenchmarkHistoryCached(
          selectedDef.historyMarket,
          selectedDef.historySymbol,
          historyTimeframe,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setFetchedPoints(pts);
      }
    };

    load().finally(() => {
      if (!controller.signal.aborted) setLoadingBench(false);
    });

    return () => controller.abort();
  }, [overriddenBenchPoints, selectedDef, historyTimeframe]);

  const activeBenchmarkPoints = overriddenBenchPoints ?? fetchedPoints;
  const loading = loadingBench || (useDynamicScopeHistory && scopedHistory.loading);

  const comparison = useMemo(
    () =>
      computeBenchmarkComparison({
        benchmarkId: selectedId,
        portfolioPoints: activePortfolioPoints,
        benchmarkPoints: activeBenchmarkPoints,
        range: selectedRange,
      }),
    [selectedId, activePortfolioPoints, activeBenchmarkPoints, selectedRange],
  );

  const geometry = useMemo(
    () =>
      computeBenchmarkSvgGeometry(comparison.points, 640, 200, {
        left: 58,
        right: 16,
        top: 18,
        bottom: 18,
      }),
    [comparison.points],
  );

  return (
    <div
      data-testid="portfolio-benchmark-compare-card"
      className="kr-card mt-3 min-w-0 space-y-3 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900">{trMacro.benchmark.title}</h3>
          <p data-testid="benchmark-active-meta" className="text-xs text-slate-600">
            {resolvedScopeLabel} · {selectedRange}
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

      {/* Kapsam Seçici (Tümü + aktif varlık sınıfları + özel portföyler) */}
      {scopeOptions.length > 1 ? (
        <div
          role="group"
          aria-label={trMacro.benchmark.scopeSelectorAria}
          data-testid="benchmark-scope-group"
          className="flex gap-1.5 overflow-x-auto pb-0.5"
        >
          {scopeOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`benchmark-scope-${opt.id}`}
              aria-pressed={selectedScopeId === opt.id}
              onClick={() => setSelectedScopeId(opt.id)}
              className={chipClass(selectedScopeId === opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Zaman Aralığı (1A · 3A · 6A · YBB · 1Y · TÜMÜ) + Benchmark Çipleri */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={trMacro.benchmark.rangeSelectorAria}
          data-testid="benchmark-range-group"
          className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1"
        >
          {BENCHMARK_RANGES.map((r) => (
            <button
              key={r}
              type="button"
              data-testid={`benchmark-range-${r}`}
              aria-pressed={selectedRange === r}
              onClick={() => setSelectedRange(r)}
              className={rangeBtnClass(selectedRange === r)}
            >
              {trMacro.benchmark.ranges[r]}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label={trMacro.benchmark.selectorAria}
          data-testid="benchmark-chip-group"
          className="flex max-w-full gap-1.5 overflow-x-auto pb-0.5"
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
      </div>

      {loading && !comparison.hasEnoughData ? (
        <div
          data-testid="benchmark-loading-state"
          className="animate-pulse rounded-lg bg-slate-50 px-3 py-6 text-center text-xs text-slate-500"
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
        <BenchmarkCompareChartSvg
          comparison={comparison}
          geometry={geometry}
          scopeLabel={resolvedScopeLabel}
        />
      )}
    </div>
  );
}
