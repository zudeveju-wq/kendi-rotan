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
  type Time,
} from "lightweight-charts";
import {
  CHART_TIMEFRAMES,
  CHART_VIEW_MODES,
  PRIVACY_MASK,
  chartSeriesPriceFormat,
  formatApproxTry,
  formatAxisQuote,
  formatQuotePrice,
  quotePeriodChangePct,
  type ChartTimeframe,
  type ChartViewMode,
  type CurrencyCode,
  type OhlcPoint,
} from "@/core/finance";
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
  statusBadge?: {
    label: string;
    tone: "live" | "connecting" | "fallback";
  };
  loading?: boolean;
  intervalLabel?: string;
  height?: number;
  forcePrivate?: boolean;
  headerRightSlot?: React.ReactNode;
}

interface CrosshairReadout {
  time: string;
  price: number;
}

function toSafeChartData(points: ReadonlyArray<OhlcPoint>, viewMode: ChartViewMode) {
  const candle = viewMode === "candlestick";
  const draft: Array<{ sec: number; day: string | null; p: OhlcPoint }> = [];
  for (const p of points) {
    const vals = candle ? [p.open, p.high, p.low, p.close] : [p.value];
    if (vals.some((n) => typeof n !== "number" || !Number.isFinite(n))) continue;
    const raw = typeof p.time === "string" ? p.time.trim() : p.time;
    let sec = NaN;
    let day: string | null = null;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) sec = Math.floor(raw > 1e12 ? raw / 1000 : raw);
    else if (typeof raw === "string" && /^\d+$/.test(raw)) {
      const n = Number(raw);
      if (n > 0) sec = Math.floor(n > 1e12 ? n / 1000 : n);
    } else if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}/.test(raw)) {
      const ms = Date.parse(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
      if (Number.isFinite(ms)) {
        sec = Math.floor(ms / 1000);
        day = raw.length === 10 ? raw : null;
      }
    }
    if (sec > 0) draft.push({ sec, day, p });
  }
  const unix = draft.some((row) => row.day === null);
  const map = new Map<number | string, (typeof draft)[number]>();
  for (const row of draft) map.set(unix || row.day === null ? row.sec : row.day, row);
  const out: object[] = [];
  let prev = -Infinity;
  for (const row of [...map.values()].sort((a, b) => a.sec - b.sec)) {
    if (!(row.sec > prev)) continue;
    prev = row.sec;
    const time = (unix || row.day === null ? row.sec : row.day) as Time;
    out.push(candle ? { time, open: row.p.open, high: row.p.high, low: row.p.low, close: row.p.close } : { time, value: row.p.value });
  }
  return out;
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
  statusBadge,
  loading = false,
  intervalLabel,
  height = 280,
  forcePrivate,
  headerRightSlot,
}: LightweightMarketChartProps) {
  const { isPrivacyMode } = usePrivacy();
  const { resolvedTheme } = useTheme();
  const masked = forcePrivate ?? isPrivacyMode;

  const [viewMode, setViewMode] = useState<ChartViewMode>(defaultViewMode);
  const [hovered, setHovered] = useState<CrosshairReadout | null>(null);

  useEffect(() => {
    setViewMode(defaultViewMode);
  }, [defaultViewMode]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<{ applyOptions: (options: object) => void } | null>(null);
  const themeRef = useRef(resolvedTheme);
  themeRef.current = resolvedTheme;

  const latestPoint = points.length > 0 ? points[points.length - 1] : null;
  const firstPoint = points.length > 0 ? points[0] : null;

  const periodChangePct = useMemo(() => {
    if (!firstPoint || !latestPoint) return null;
    return quotePeriodChangePct(firstPoint.close, latestPoint.close);
  }, [firstPoint, latestPoint]);
  const isNegativePeriod = periodChangePct !== null && periodChangePct.startsWith("-");

  useEffect(() => {
    const container = containerRef.current;
    if (!container || points.length === 0) return;

    const initialWidth = Math.max(1, Math.floor(container.clientWidth));
    const palette = chartPaletteFor(themeRef.current);
    const chrome = chartChromeOptions(palette);
    const priceFormat = chartSeriesPriceFormat(points);

    const chart = createChart(container, {
      width: initialWidth,
      height,
      ...chrome,
      layout: {
        ...chrome.layout,
        background: { type: ColorType.Solid, color: palette.background },
      },
      crosshair: {
        ...chrome.crosshair,
        mode: CrosshairMode.Normal,
      },
      localization: {
        priceFormatter: (price: number) =>
          masked ? PRIVACY_MASK : formatAxisQuote(price, currency),
      },
      timeScale: { ...chrome.timeScale, rightOffset: 8, fixLeftEdge: false, fixRightEdge: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
      handleScale: { axisPressedMouseMove: true, pinch: true, mouseWheel: false },
    });

    chartRef.current = chart;
    container.setAttribute("data-chart-background", palette.background);

    const seriesDef =
      viewMode === "candlestick" ? CandlestickSeries : viewMode === "line" ? LineSeries : AreaSeries;
    const activeSeries = chart.addSeries(seriesDef, {
      ...seriesPaintOptions(palette, viewMode, isNegativePeriod),
      priceFormat,
    } as never);
    try {
      activeSeries.setData(toSafeChartData(points, viewMode) as never);
    } catch { /* lightweight-charts setData hatası uygulamayı düşürmesin */ }

    seriesRef.current = activeSeries;
    chart.timeScale().fitContent();
    if (timeframe === "TÜMÜ") {
      const logical = chart.timeScale().getVisibleLogicalRange();
      if (logical) chart.timeScale().setVisibleLogicalRange({ from: logical.from - 1, to: logical.to });
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHovered(null);
        return;
      }
      const item = param.seriesData.get(activeSeries) as
        | { value?: number; close?: number }
        | undefined;
      const numeric = item?.close ?? item?.value;
      if (typeof numeric === "number" && Number.isFinite(numeric)) {
        setHovered({
          time: String(param.time),
          price: numeric,
        });
      } else {
        setHovered(null);
      }
    });

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            const width = Math.floor(entries[0]?.contentRect.width ?? container.clientWidth);
            if (width > 0) {
              chart.applyOptions({ width });
              chart.resize(width, height);
            }
          })
        : null;

    if (observer) {
      observer.observe(container);
    }

    return () => {
      observer?.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      setHovered(null);
    };
  }, [points, viewMode, currency, height, masked, isNegativePeriod, timeframe]);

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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {statusBadge ? (
              <span
                data-testid="chart-feed-status"
                data-feed-status={statusBadge.tone}
                className={badgeToneClass}
              >
                {statusBadge.label}
              </span>
            ) : null}
          </div>
          {subtitle ? <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p> : null}
          {intervalLabel ? (
            <p data-testid="chart-interval-label" className="mt-0.5 text-[11px] font-medium text-slate-500">
              {intervalLabel}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col items-end gap-1.5">
          <span
            data-testid="chart-active-price"
            className="kr-tabular text-lg font-bold text-slate-900"
          >
            {formattedDisplayPrice}
          </span>
          {approxTryLabel ? (
            <span data-testid="chart-try-equivalent" className="kr-tabular text-xs font-medium text-slate-500">
              {approxTryLabel}
            </span>
          ) : null}
          {hovered ? (
            <span className="kr-tabular text-xs text-slate-600">{`Tarih: ${hovered.time}`}</span>
          ) : periodChangePct !== null ? (
            <span
              data-testid="chart-period-change"
              data-trend={isNegativePeriod ? "negative" : "positive"}
              className="kr-tabular rounded border px-1.5 py-0.5 text-xs font-semibold"
              style={
                masked
                  ? undefined
                  : {
                      color: isNegativePeriod ? "var(--negative)" : "var(--positive)",
                      backgroundColor: "var(--bg-surface-1)",
                      borderColor: "var(--border-subtle)",
                    }
              }
            >
              {masked
                ? `Dönem Değişimi: ${PRIVACY_MASK}`
                : `Dönem: ${periodChangePct.startsWith("-") ? periodChangePct : `+${periodChangePct}`}%`}
            </span>
          ) : null}
        </div>
      </div>

      {headerRightSlot ? <div className="mt-3">{headerRightSlot}</div> : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Zaman aralığı" className="flex flex-wrap gap-1.5">
          {CHART_TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onTimeframeChange(tf)}
              aria-pressed={timeframe === tf}
              data-testid={`timeframe-${tf}`}
              className={`kr-touch-target kr-tabular rounded-md border px-3 text-xs font-semibold ${
                timeframe === tf
                  ? "kr-chip-active"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {tf}
            </button>
          ))}
        </div>

        <div role="group" aria-label="Grafik görünüm modu" className="flex flex-wrap gap-1.5">
          {CHART_VIEW_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setViewMode(mode.id)}
              aria-pressed={viewMode === mode.id}
              data-testid={`view-mode-${mode.id}`}
              className={`kr-touch-target rounded-md border px-3 text-xs font-semibold ${
                viewMode === mode.id
                  ? "kr-chip-active"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {points.length === 0 ? (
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
          className="kr-chart-host mt-3 min-w-0 w-full overflow-hidden rounded-md border border-slate-200 bg-white"
          style={{ minHeight: `${height}px` }}
        />
      )}
    </section>
  );
}
