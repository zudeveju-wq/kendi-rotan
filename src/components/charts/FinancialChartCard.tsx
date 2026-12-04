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

export interface FinancialChartCardProps {
  title: string;
  series: PreparedChartSeries;
  currency?: CurrencyCode;
  emptyMessage?: string;
  forcePrivate?: boolean;
}

/**
 * Portfoy, FIRE ve nakit akisi serileri icin guvenli SVG grafik bileseni.
 * Bos seri, tek nokta ve gizlilik modu durumlarini guvenle isler.
 */
export function FinancialChartCard({
  title,
  series,
  currency = "TRY",
  emptyMessage = "Henuz grafik verisi bulunmuyor.",
  forcePrivate,
}: FinancialChartCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  if (series.isEmpty || series.points.length === 0) {
    return (
      <section
        aria-label={title}
        data-chart-state="empty"
        className="rounded-lg border border-slate-200 bg-white p-4"
      >
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="mt-4 text-sm text-slate-500">{emptyMessage}</p>
      </section>
    );
  }

  const geometry = computeSvgLineGeometry(series, 480, 180, 16);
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

      <div className="mt-2 flex gap-4 text-xs text-slate-500">
        <span>En Dusuk: {minFormatted}</span>
        <span>En Yuksek: {maxFormatted}</span>
      </div>

      {series.isSinglePoint ? (
        <div className="mt-4 flex items-center justify-between rounded bg-slate-50 p-3 text-sm">
          <span>{series.points[0]?.label}</span>
          <strong>{latestFormatted}</strong>
        </div>
      ) : null}

      <svg
        viewBox="0 0 480 180"
        role="img"
        aria-label={masked ? `${title} grafigi (gizli)` : `${title} grafigi`}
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
        <span>{series.points[0]?.label}</span>
        <span>{series.points[series.points.length - 1]?.label}</span>
      </div>
    </section>
  );
}
