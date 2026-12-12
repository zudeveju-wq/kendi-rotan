"use client";

import React from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { allocationSegmentColor, CATEGORICAL_PALETTE } from "./allocationChartHelpers";

export { allocationSegmentColor };
export const ALLOCATION_SEGMENT_COLORS = CATEGORICAL_PALETTE;

export interface AllocationDonutItem {
  assetClass: string;
  label: string;
  allocationPct: string;
  valueTry?: string;
}

export interface AllocationDonutCenterFocus {
  label: string;
  amount: string;
}

export interface AllocationDonutChartProps {
  items: ReadonlyArray<AllocationDonutItem>;
  totalValueTry: string;
  totalCaption?: string;
  masked: boolean;
  selectedAssetClass: string | null;
  onSelectAssetClass: (assetClass: string | null) => void;
  centerFocus?: AllocationDonutCenterFocus | null;
}

/**
 * Sıfır-bağımlılık, saat 12 yönünden saat yönünde sıralı SVG Halka (Donut) Dağılım Grafiği.
 * Seçili dilimde merkezde kategori adı, tutar ve ağırlığı gösterir; tekrar dokununca toplama döner.
 * Gizlilik Modu açıkken ortada **** gösterir, dilim etiketlerinde tutar sızdırmaz.
 */
export function AllocationDonutChart({
  items,
  totalValueTry,
  totalCaption = "Toplam",
  masked,
  selectedAssetClass,
  onSelectAssetClass,
  centerFocus = null,
}: AllocationDonutChartProps) {
  const size = 188;
  const center = size / 2;
  const radius = 68;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;

  const selectedItem =
    selectedAssetClass !== null
      ? items.find((item) => item.assetClass === selectedAssetClass) ?? null
      : null;

  let cumulativePct = 0;

  return (
    <div
      data-testid="allocation-donut-chart"
      className="flex flex-col items-center justify-center py-1"
    >
      <div className="relative h-48 w-48 overflow-hidden">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={
            masked
              ? "Portföy varlık dağılımı halka grafiği (gizli)"
              : "Portföy varlık dağılımı halka grafiği"
          }
          className="h-full w-full overflow-visible"
        >
          <g transform={`rotate(-90 ${center} ${center})`}>
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth={strokeWidth}
              opacity={0.35}
            />
            {items.map((item, idx) => {
              const pct = Math.max(0, Math.min(100, Number(item.allocationPct) || 0));
              const dashLength = (pct / 100) * circumference;
              const dashOffset = -((cumulativePct / 100) * circumference);
              cumulativePct += pct;

              const color = allocationSegmentColor(idx, item.assetClass);
              const isSelected = selectedAssetClass === item.assetClass;
              const isDimmed = selectedAssetClass !== null && !isSelected;

              return (
                <circle
                  key={item.assetClass}
                  data-testid={`allocation-donut-segment-${item.assetClass}`}
                  data-segment-color={color}
                  data-selected={isSelected ? "true" : "false"}
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={color}
                  strokeWidth={isSelected ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${dashLength} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                  opacity={isDimmed ? 0.35 : 1}
                  style={{ cursor: "pointer", transition: "opacity 150ms ease, stroke-width 150ms ease" }}
                  onClick={() =>
                    onSelectAssetClass(isSelected ? null : item.assetClass)
                  }
                />
              );
            })}
          </g>
        </svg>

        <div
          data-testid="allocation-donut-center"
          data-center-mode={selectedItem ? "slice" : centerFocus ? "category" : "total"}
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center"
        >
          {selectedItem ? (
            <>
              <span className="kr-donut-figure max-w-full truncate text-[11px] font-medium text-slate-600">
                {selectedItem.label}
              </span>
              {selectedItem.valueTry ? (
                <span className="kr-donut-figure kr-donut-value font-bold text-slate-900">
                  <MaskedAmount amount={selectedItem.valueTry} currency="TRY" forcePrivate={masked} />
                </span>
              ) : null}
              <span className="kr-donut-figure kr-tabular text-xs font-semibold text-slate-700">
                %{selectedItem.allocationPct}
              </span>
            </>
          ) : centerFocus ? (
            <>
              <span className="kr-donut-figure max-w-full text-[11px] font-medium text-slate-600">
                {centerFocus.label}
              </span>
              <span className="kr-donut-figure kr-donut-value font-bold text-slate-900">
                <MaskedAmount amount={centerFocus.amount} currency="TRY" forcePrivate={masked} />
              </span>
            </>
          ) : (
            <>
              <span className="kr-donut-figure text-xs font-medium text-slate-500">{totalCaption}</span>
              <span className="kr-donut-figure kr-donut-value font-bold text-slate-900">
                <MaskedAmount amount={totalValueTry} currency="TRY" forcePrivate={masked} />
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
