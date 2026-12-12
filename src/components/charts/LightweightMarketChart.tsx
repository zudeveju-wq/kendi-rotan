"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  createChart,
  type IChartApi,
} from "lightweight-charts";
import {
  CHART_TIMEFRAMES,
  CHART_VIEW_MODES,
  PRIVACY_MASK,
  chartSeriesPriceFormat,
  formatApproxTry,
  formatAxisQuote,
  formatQuotePrice,
  formatSignedTrPercent,
  lockActiveChartSeries,
  type ChartTimeframe,
  type ChartViewMode,
  type CurrencyCode,
  type OhlcPoint,
} from "@/core/finance";
import { ChartRangeMinMaxBar } from "./ChartRangeMinMaxBar";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  applyChartTheme,
  chartChromeOptions,
  chartPaletteFor,
  seriesPaintOptions,
} from "@/components/theme/themeTokens";

export interface LightweightMarketChartProps {
  title: string;
  subtitle?: string;
  points: ReadonlyArray<OhlcPoint>;
  currency?: CurrencyCode;
  showTryEquivalent?: boolean;
  usdTryRate?: string;
  timeframe: ChartTimeframe;
  onTimeframeChange: (tf: ChartTimeframe) => void;
  defaultViewMode?: ChartViewMode;
  allowedViewModes?: ReadonlyArray<ChartViewMode>;
  statusBadge?: {
    label: string;
    tone: "live" | "connecting" | "fallback";
  };
  loading?: boolean;
  intervalLabel?: string;
  height?: number;
  forcePrivate?: boolean;
  headerRightSlot?: React.ReactNode;
  leadingSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
  showRangeMinMaxBar?: boolean;
  periodChangePctOverride?: string | null;
  periodChangeLabel?: string;
}

interface CrosshairReadout {
  time: string;
  price: number;
}

interface ChartSeriesHandle {
  applyOptions: (options: object) => void;
  setData: (data: object[]) => void;
}

function publishSeriesData(series: ChartSeriesHandle, data: object[], signatureRef: { current: string }) {
  const signature = JSON.stringify(data);
  if (signature === signatureRef.current) return;
  try {
    series.setData(data);
    signatureRef.current = signature;
  } catch { /* lightweight-charts setData hatası uygulamayı düşürmesin */ }
}

function fitChartContent(chart: IChartApi, timeframe: ChartTimeframe, bars = 0) {
  const scale = chart.timeScale();
  if (timeframe === "TÜMÜ" && bars > 0) scale.setVisibleLogicalRange({ from: -1, to: bars - 1 + chart.options().timeScale.rightOffset });
  else scale.fitContent();
}

export function LightweightMarketChart({
  title,
  subtitle,
  points,
  currency = "TRY",
  showTryEquivalent = false,
  usdTryRate,
  timeframe,
  onTimeframeChange,
  defaultViewMode = "area",
  allowedViewModes,
  statusBadge,
  loading = false,
  intervalLabel,
  height = 280,
  forcePrivate,
  headerRightSlot,
  leadingSlot,
  footerSlot,
  showRangeMinMaxBar = false,
  periodChangePctOverride,
  periodChangeLabel,
}: LightweightMarketChartProps) {
  const { isPrivacyMode } = usePrivacy();
  const { resolvedTheme } = useTheme();
  const masked = forcePrivate ?? isPrivacyMode;

  const visibleViewModes = useMemo(() => {
    if (!allowedViewModes || allowedViewModes.length === 0) return CHART_VIEW_MODES;
    const filtered = CHART_VIEW_MODES.filter((mode) => allowedViewModes.includes(mode.id));
    return filtered.length > 0 ? filtered : CHART_VIEW_MODES;
  }, [allowedViewModes]);

  const resolvedDefaultViewMode: ChartViewMode = visibleViewModes.some(
    (m) => m.id === defaultViewMode,
  )
    ? defaultViewMode
    : (visibleViewModes[0]?.id ?? "area");

  const [viewMode, setViewMode] = useState<ChartViewMode>(resolvedDefaultViewMode);
  const [hovered, setHovered] = useState<CrosshairReadout | null>(null);

  useEffect(() => {
    setViewMode(resolvedDefaultViewMode);
  }, [resolvedDefaultViewMode]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ChartSeriesHandle | null>(null);
  const lockedSeries = useMemo(
    () => lockActiveChartSeries(points, viewMode),
    [points, viewMode],
  );
  const lockedSeriesRef = useRef(lockedSeries);
  const timeframeRef = useRef(timeframe);
  const dataSignatureRef = useRef("");
  const fittedSpanRef = useRef("");
  const themeRef = useRef(resolvedTheme);
  lockedSeriesRef.current = lockedSeries;
  timeframeRef.current = timeframe;
  themeRef.current = resolvedTheme;
  const hasPoints = lockedSeries.points.length > 0;
  const latestPoint = lockedSeries.latestPoint;
  const periodChangePct =
    periodChangePctOverride !== undefined
      ? periodChangePctOverride
      : lockedSeries.periodChangePct;
  const isNegativePeriod = periodChangePct !== null && periodChangePct.startsWith("-");

  useEffect(() => {
    const container = containerRef.current;
    const initialLocked = lockedSeriesRef.current;
    if (!container || !hasPoints || initialLocked.points.length === 0) return;

    const initialWidth = Math.max(1, Math.floor(container.clientWidth));
    const palette = chartPaletteFor(themeRef.current);
    const chrome = chartChromeOptions(palette);
    const priceFormat = chartSeriesPriceFormat(initialLocked.points);
    const chart = createChart(container, {
      width: initialWidth,
      height,
      ...chrome,
      layout: {
        ...chrome.layout,
        background: { type: ColorType.Solid, color: palette.background },
      },
      crosshair: { ...chrome.crosshair, mode: CrosshairMode.Normal },
      localization: {
        priceFormatter: (price: number) => (masked ? PRIVACY_MASK : formatAxisQuote(price, currency)),
      },
      timeScale: { ...chrome.timeScale, rightOffset: 8, fixLeftEdge: false, fixRightEdge: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
      handleScale: { axisPressedMouseMove: true, pinch: true, mouseWheel: false },
    });

    chartRef.current = chart;
    container.setAttribute("data-chart-background", palette.background);
    const seriesDef = viewMode === "candlestick" ? CandlestickSeries : viewMode === "line" ? LineSeries : AreaSeries;
    const activeSeries = chart.addSeries(seriesDef, {
      ...seriesPaintOptions(palette, viewMode, isNegativePeriod),
      priceFormat,
    } as never);
    const handle = activeSeries as unknown as ChartSeriesHandle;
    publishSeriesData(handle, initialLocked.chartData, dataSignatureRef);
    seriesRef.current = handle;
    fitChartContent(chart, timeframeRef.current, initialLocked.points.length);

    chart.subscribeCrosshairMove((param) => {
      const item = param.seriesData?.get(activeSeries) as { value?: number; close?: number } | undefined;
      const numeric = item?.close ?? item?.value;
      const nextTime = param.time ? String(param.time) : null;
      const nextPrice = typeof numeric === "number" && Number.isFinite(numeric) ? numeric : null;
      setHovered((prev) => {
        if (!param.time || !param.seriesData || nextTime === null || nextPrice === null) return null;
        if (prev !== null && prev.time === nextTime && prev.price === nextPrice) return prev;
        return { time: nextTime, price: nextPrice };
      });
    });

    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver((entries) => {
          const width = Math.floor(entries[0]?.contentRect.width ?? container.clientWidth);
          if (width > 0) {
            chart.applyOptions({ width });
            chart.resize(width, height);
          }
        })
      : null;
    observer?.observe(container);

    return () => {
      observer?.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      dataSignatureRef.current = "";
      setHovered(null);
    };
  }, [hasPoints, viewMode, currency, height, masked, isNegativePeriod]);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    const pts = lockedSeries.points;
    if (!series || !chart || pts.length === 0) return;
    const span = `${timeframe}|${pts.map((p) => p.time).join(",")}`;
    const prev = fittedSpanRef.current;
    const tailAppend = prev.startsWith(`${timeframe}|`) && span.startsWith(`${prev},`);
    publishSeriesData(series, lockedSeries.chartData, dataSignatureRef);
    if (prev && !tailAppend && prev !== span) fitChartContent(chart, timeframe, pts.length);
    fittedSpanRef.current = span;
  }, [lockedSeries, timeframe]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) {
      return;
    }
    const palette = chartPaletteFor(resolvedTheme);
    applyChartTheme(
      chart as { applyOptions: (options: object) => void },
      series,
      palette,
      viewMode,
      isNegativePeriod,
    );
    chart.applyOptions({
      localization: {
        priceFormatter: (price: number) =>
          masked ? PRIVACY_MASK : formatAxisQuote(price, currency),
      },
    });
    containerRef.current?.setAttribute("data-chart-background", palette.background);
  }, [resolvedTheme, viewMode, masked, currency, isNegativePeriod]);

  const activeDisplayPrice = hovered?.price ?? latestPoint?.close ?? null;
  const formattedDisplayPrice = activeDisplayPrice !== null
    ? formatQuotePrice(activeDisplayPrice, currency, masked)
    : masked ? PRIVACY_MASK : "—";
  const approxTryLabel =
    showTryEquivalent && !masked && activeDisplayPrice !== null && usdTryRate
      ? formatApproxTry(activeDisplayPrice, usdTryRate)
      : null;

  const badgeToneClass =
    statusBadge?.tone === "live"
      ? "kr-badge-emerald"
      : statusBadge?.tone === "connecting"
        ? "kr-badge-neutral"
        : "kr-badge-amber";

  return (
    <section
      aria-label={title}
      data-testid="lightweight-chart-card"
      data-chart-engine="lightweight-charts"
      data-privacy-masked={masked ? "true" : "false"}
      className="kr-card min-w-0 w-full overflow-hidden p-4"
    >
      {leadingSlot}
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-nowrap items-center gap-2">
            <h3 className="min-w-0 text-base font-semibold text-slate-900">{title}</h3>
            {statusBadge ? (
              <span data-testid="chart-feed-status" data-feed-status={statusBadge.tone} className={`${badgeToneClass} whitespace-nowrap shrink-0`}>
                {statusBadge.label}
              </span>
            ) : null}
          </div>
          {subtitle ? <p className="mt-0.5 truncate text-xs text-slate-600">{subtitle}</p> : null}
          {intervalLabel ? (
            <p data-testid="chart-interval-label" className="mt-0.5 text-[11px] font-medium text-slate-500">
              {intervalLabel}
            </p>
          ) : null}
        </div>
        <div data-testid="chart-price-column" className="flex shrink-0 flex-col items-end gap-1.5">
          <span data-testid="chart-active-price" className="kr-tabular whitespace-nowrap text-lg font-bold leading-6 text-slate-900">
            {formattedDisplayPrice}
          </span>
          {showTryEquivalent ? (
            <span
              data-testid="chart-try-equivalent"
              className={`kr-tabular whitespace-nowrap text-xs font-medium leading-4 text-slate-500 ${approxTryLabel ? "" : "invisible"}`}
            >
              {approxTryLabel ?? "≈ —"}
            </span>
          ) : null}
          <div data-testid="chart-readout-slot" className="flex flex-col items-end gap-1">
            {hovered && hovered.time ? (
              <span
                data-testid="chart-hover-time"
                className="kr-tabular whitespace-nowrap text-xs leading-4 text-slate-600"
              >
                {`Tarih: ${hovered.time}`}
              </span>
            ) : null}
            <span
              data-testid="chart-period-change"
              data-trend={isNegativePeriod ? "negative" : "positive"}
              className={`kr-tabular whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-semibold leading-4 ${periodChangePct === null ? "invisible" : ""}`}
              style={
                masked || periodChangePct === null
                  ? undefined
                  : {
                      color: isNegativePeriod ? "var(--negative-text)" : "var(--positive-text)",
                      backgroundColor: "var(--bg-surface-1)",
                      borderColor: "var(--border-subtle)",
                    }
              }
            >
              {periodChangePct === null
                ? `${periodChangeLabel ?? "Dönem"}: —`
                : masked
                  ? `${periodChangeLabel ?? "Dönem Değişimi"}: ${PRIVACY_MASK}`
                  : `${periodChangeLabel ?? "Dönem"}: ${formatSignedTrPercent(periodChangePct)}`}
            </span>
          </div>
        </div>
      </div>

      {headerRightSlot ? <div className="mt-3">{headerRightSlot}</div> : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Zaman aralığı" className="flex flex-wrap gap-1.5">
          {CHART_TIMEFRAMES.map((tf) => (
            <button key={tf} type="button" onClick={() => onTimeframeChange(tf)} aria-pressed={timeframe === tf} data-testid={`timeframe-${tf}`} className={`kr-touch-target kr-tabular rounded-md border px-3 text-xs font-semibold ${timeframe === tf ? "kr-chip-active" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}>
              {tf}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Grafik görünüm modu" className="inline-flex gap-1 rounded-md border p-0.5" style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}>
          {visibleViewModes.map((mode) => (
            <button key={mode.id} type="button" onClick={() => setViewMode(mode.id)} aria-pressed={viewMode === mode.id} data-testid={`view-mode-${mode.id}`} className={`kr-touch-target rounded px-3 text-xs font-semibold ${viewMode === mode.id ? "border text-slate-900" : "border border-transparent text-slate-500 hover:text-slate-800"}`} style={viewMode === mode.id ? { backgroundColor: "var(--bg-surface-1)", borderColor: "var(--border-strong)" } : undefined}>
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {lockedSeries.points.length === 0 ? (
        <div
          data-chart-state={loading && !masked ? "loading" : "empty"}
          className={`mt-3 flex h-[220px] items-center justify-center rounded-md border border-slate-200 text-sm text-slate-600 ${loading && !masked ? "animate-pulse bg-slate-200" : "bg-slate-50"}`}
        >
          {loading && !masked ? <span className="sr-only">Grafik yükleniyor</span> : "Henüz grafik verisi bulunmuyor."}
        </div>
      ) : (
        <div
          ref={containerRef}
          data-testid="lightweight-chart-canvas"
          data-right-price-scale="visible"
          className="kr-chart-host mt-3 min-w-0 w-full overflow-hidden rounded-md border border-slate-200 bg-white"
          style={{ minHeight: `${height}px` }}
        />
      )}
      {showRangeMinMaxBar ? (
        <ChartRangeMinMaxBar
          points={lockedSeries.points}
          currency={currency}
          viewMode={viewMode}
          forcePrivate={forcePrivate}
        />
      ) : null}
      {footerSlot}
    </section>
  );
}
