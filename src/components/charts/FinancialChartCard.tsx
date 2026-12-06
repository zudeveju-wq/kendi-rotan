"use client";

import React from "react";
import {
  PRIVACY_MASK,
  computeSvgLineGeometry,
  formatMoney,
  type CurrencyCode,
  type PreparedChartSeries,
} from "@/core/finance";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";

export interface FinancialChartCardProps {
  title: string;
  series: PreparedChartSeries;
  currency?: CurrencyCode;
  emptyMessage?: string;
  forcePrivate?: boolean;
  loading?: boolean;
  loadingMessage?: string;
}

function formatAxisLabel(label?: string): string {
  if (!label) {
    return "";
  }
  if (label === "Baslangic") {
    return "Başlangıç";
  }
  return label.replace(/^(\d+)\.\s*Yil$/, "$1. Yıl");
}

/**
 * Portfoy, FIRE ve nakit akisi serileri icin guvenli SVG grafik bileseni.
 * Bos seri, tek nokta, yukleme durumu ve gizlilik modu durumlarini guvenle isler.
 */
export function FinancialChartCard({
  title,
  series,
  currency = "TRY",
  emptyMessage = "Henüz grafik verisi bulunmuyor.",
  forcePrivate,
  loading = false,
  loadingMessage = "Tarihsel portföy verisi hesaplanıyor...",
}: FinancialChartCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  if (loading && (series.isEmpty || series.points.length === 0)) {
    return (
      <section
        aria-label={title}
        data-chart-state="loading"
        className="rounded-lg border border-slate-200 bg-white p-4"
      >
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <div className="mt-4 flex items-center gap-2 rounded-md bg-slate-50 px-3 py-6 text-sm text-slate-500 animate-pulse">
          <span>{loadingMessage}</span>
        </div>
      </section>
    );
  }

  if (series.isEmpty || series.points.length === 0) {
    return (
      <section
        aria-label={title}
        data-chart-state="empty"
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <EmptyStateCard title={emptyMessage} compact />
      </section>
    );
  }

  const rawGeometry = computeSvgLineGeometry(series, 480, 180, 16);
  const geometry = masked
    ? {
        ...rawGeometry,
        coordinates: rawGeometry.coordinates.map((coord) => ({ ...coord, y: 90 })),
        polylinePoints: rawGeometry.coordinates.map((coord) => `${coord.x},90`).join(" "),
      }
    : rawGeometry;
  const latestFormatted =
    series.latestValue !== null ? formatMoney(series.latestValue, currency, masked) : PRIVACY_MASK;
  const minFormatted = formatMoney(series.minValue, currency, masked);
  const maxFormatted = formatMoney(series.maxValue, currency, masked);

  return (
    <section
      aria-label={title}
      data-chart-state={series.isSinglePoint ? "single-point" : "series"}
      data-privacy-masked={masked ? "true" : "false"}
      className="rounded-lg border border-slate-200 bg-white p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <span className="text-sm font-medium text-slate-700">{latestFormatted}</span>
      </div>

      {loading ? (
        <p data-testid="chart-loading-hint" className="mt-1 text-xs text-slate-500 animate-pulse">
          {loadingMessage}
        </p>
      ) : null}

      <div className="mt-2 flex gap-4 text-xs text-slate-500">
        <span>En Düşük: {minFormatted}</span>
        <span>En Yüksek: {maxFormatted}</span>
      </div>

      {series.isSinglePoint ? (
        <div className="mt-4 flex items-center justify-between rounded bg-slate-50 p-3 text-sm">
          <span>{formatAxisLabel(series.points[0]?.label)}</span>
          <strong>{latestFormatted}</strong>
        </div>
      ) : null}

      <svg
        viewBox="0 0 480 180"
        role="img"
        aria-label={masked ? `${title} grafiği (gizli)` : `${title} grafiği`}
        className="mt-3 h-40 w-full"
      >
        {!series.isSinglePoint && geometry.polylinePoints ? (
          <polyline
            fill="none"
            stroke="var(--positive)"
            strokeWidth="2.5"
            points={geometry.polylinePoints}
          />
        ) : null}
        {geometry.coordinates.map((coord) => (
          <circle
            key={`${coord.label}-${coord.x}`}
            cx={coord.x}
            cy={coord.y}
            r={series.isSinglePoint ? 5 : 3}
            fill="var(--positive)"
          />
        ))}
      </svg>

      <div className="mt-2 flex justify-between text-xs text-slate-500">
        <span>{formatAxisLabel(series.points[0]?.label)}</span>
        <span>{formatAxisLabel(series.points[series.points.length - 1]?.label)}</span>
      </div>
    </section>
  );
}
