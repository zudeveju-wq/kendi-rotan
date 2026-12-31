"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BENCHMARK_SVG_FRAME,
  BenchmarkCompareChartSvg,
  type BenchmarkHoverReadout,
} from "@/components/charts/BenchmarkCompareChartSvg";
import { BenchmarkSummaryReadout } from "@/components/charts/BenchmarkSummaryReadout";
import {
  buildBenchmarkExplanation,
  resolveBenchmarkSeries,
} from "@/components/explanation/buildExplanations";
import { CalculationInfoButton } from "@/components/explanation/CalculationInfoButton";
import {
  clearBenchmarkHistoryCache,
  fetchBenchmarkHistoryCached,
} from "@/components/charts/benchmarkHistoryClient";
import { useRealPortfolioHistory } from "@/components/charts/useRealPortfolioHistory";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { tr } from "@/content/tr";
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

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400/70";

const chipClass = (active: boolean) =>
  `kr-filter-chip kr-touch-target shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-semibold ${FOCUS_RING} ${
    active ? "is-selected" : ""
  }`;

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
  const [fetchedState, setFetchedState] = useState<{ key: string; points: OhlcPoint[] } | null>(null);
  const [loadingBench, setLoadingBench] = useState<boolean>(false);
  const [hoverReadout, setHoverReadout] = useState<BenchmarkHoverReadout | null>(null);
  const [showSelectors, setShowSelectors] = useState<boolean>(false);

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
  const requestKey = `${selectedId}:${historyTimeframe}`;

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
        setFetchedState({ key: requestKey, points: deriveGramGoldTrySeries(goldPts, fxPts) });
      } else {
        const pts = await fetchBenchmarkHistoryCached(
          selectedDef.historyMarket,
          selectedDef.historySymbol,
          historyTimeframe,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setFetchedState({ key: requestKey, points: pts });
      }
    };

    load().finally(() => {
      if (!controller.signal.aborted) setLoadingBench(false);
    });

    return () => controller.abort();
  }, [overriddenBenchPoints, selectedDef, historyTimeframe, requestKey]);

  const loading = loadingBench || (useDynamicScopeHistory && scopedHistory.loading);
  const { points: activeBenchmarkPoints, ready: benchReady } = resolveBenchmarkSeries(
    overriddenBenchPoints,
    fetchedState,
    requestKey,
    loading,
  );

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
      computeBenchmarkSvgGeometry(
        comparison.points,
        BENCHMARK_SVG_FRAME.width,
        BENCHMARK_SVG_FRAME.height,
        BENCHMARK_SVG_FRAME.padding,
      ),
    [comparison.points],
  );

  return (
    <div
      data-testid="portfolio-benchmark-compare-card"
      data-kr-card="true"
      className="kr-card mt-3 min-w-0 space-y-2.5 p-4 sm:p-5"
    >
      <div className="kr-card-head-divider flex min-w-0 items-end justify-between gap-2 pb-2.5">
        <div className="min-w-0">
          <p className="kr-eyebrow">{tr.overview.benchmarkEyebrow}</p>
          <h3 className="kr-card-serif-title min-w-0 truncate">{trMacro.benchmark.title}</h3>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <p data-testid="benchmark-active-meta" className="text-xs text-slate-600">
            {resolvedScopeLabel} · {trMacro.benchmark.chips[selectedId]} · {selectedRange}
          </p>
          <CalculationInfoButton
            payload={buildBenchmarkExplanation({
              comparison,
              displayCurrency,
              benchmarkCurrency: selectedDef.currency,
              ready: benchReady,
            })}
            tone="subtle"
            testId="benchmark-info-btn"
          />
        </div>
      </div>

      <BenchmarkSummaryReadout
        comparison={comparison}
        hover={hoverReadout}
        scopeLabel={resolvedScopeLabel}
      />

      <div
        role="group"
        aria-label={trMacro.benchmark.rangeSelectorAria}
        data-testid="benchmark-range-group"
        className="flex max-w-full flex-nowrap gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {BENCHMARK_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            data-testid={`benchmark-range-${r}`}
            aria-pressed={selectedRange === r}
            onClick={() => setSelectedRange(r)}
            className={chipClass(selectedRange === r)}
          >
            {trMacro.benchmark.ranges[r]}
          </button>
        ))}
      </div>

      <div>
        <button
          type="button"
          data-testid="benchmark-toggle-selectors"
          aria-expanded={showSelectors}
          onClick={() => setShowSelectors((prev) => !prev)}
          className="kr-filter-chip kr-touch-target min-h-[48px]"
        >
          {tr.overview.benchmarkToggleLabel}
        </button>
      </div>

      {showSelectors ? (
        <div data-testid="benchmark-selectors-panel" className="space-y-2 pt-1">
          {scopeOptions.length > 1 ? (
            <div
              role="group"
              aria-label={trMacro.benchmark.scopeSelectorAria}
              data-testid="benchmark-scope-group"
              className="flex max-w-full flex-nowrap gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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

          <div
            role="group"
            aria-label={trMacro.benchmark.selectorAria}
            data-testid="benchmark-chip-group"
            className="flex max-w-full flex-nowrap gap-1.5 overflow-x-auto pb-0.5"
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
      ) : null}

      {loading && !comparison.hasEnoughData ? (
        <div
          data-testid="benchmark-loading-state"
          className="kr-chart-empty animate-pulse rounded-lg bg-slate-50 px-3 py-6 text-center text-xs text-slate-500"
        >
          {trMacro.benchmark.loading}
        </div>
      ) : !comparison.hasEnoughData ? (
        <div
          data-testid="benchmark-empty-state"
          className="kr-chart-empty rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-5 text-center text-xs text-slate-500"
        >
          {trMacro.benchmark.emptyInsufficient}
        </div>
      ) : (
        <BenchmarkCompareChartSvg
          comparison={comparison}
          geometry={geometry}
          scopeLabel={resolvedScopeLabel}
          onHoverReadout={setHoverReadout}
        />
      )}
    </div>
  );
}
