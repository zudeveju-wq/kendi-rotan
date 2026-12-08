"use client";

import React, { useEffect, useState } from "react";
import { tr } from "@/content/tr";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import { toDecimal, type PortfolioAllocationSummary } from "@/core/finance";
import { allocationSegmentColor, AllocationDonutChart } from "./AllocationDonutChart";
import type { DonutSlice } from "./portfolioPresentation";

export interface AllocationDonutFocus {
  label: string;
  amountTry: string;
  slices: DonutSlice[];
}

function allocationPnl(valueTry: string, costTry: string) {
  const valueDec = toDecimal(valueTry);
  const costDec = toDecimal(costTry);
  const pnlDec = valueDec.minus(costDec);
  const pnlPctDec = costDec.gt(0) ? pnlDec.div(costDec).mul(100) : toDecimal("0");
  return { pnlTry: pnlDec.toFixed(2), pnlPct: pnlPctDec.toFixed(2), positive: pnlDec.gte(0) };
}

function AllocationPnlLine({
  assetClass,
  valueTry,
  costTry,
  masked,
}: {
  assetClass: string;
  valueTry: string;
  costTry: string;
  masked: boolean;
}) {
  const pnl = allocationPnl(valueTry, costTry);
  return (
    <span
      data-testid={`allocation-pnl-${assetClass}`}
      className="kr-tabular mt-1 block text-xs font-semibold"
      style={{ color: pnl.positive ? "var(--positive-text)" : "var(--negative-text)" }}
    >
      {tr.portfolio.allocationNetPnl} <MaskedAmount amount={pnl.pnlTry} currency="TRY" forcePrivate={masked} /> (
      <MaskedMetric value={pnl.pnlPct} isPercentage maskWhenPrivate={false} forcePrivate={masked} />)
    </span>
  );
}

interface LegendRow {
  key: string;
  label: string;
  allocationPct: string;
  valueTry: string;
  costTry?: string;
  delayedCount: number;
  staleCount: number;
  subBreakdowns: PortfolioAllocationSummary["items"][number]["subBreakdowns"];
}

function legendRows(
  summary: PortfolioAllocationSummary,
  donutFocus: AllocationDonutFocus | null,
): LegendRow[] {
  if (donutFocus) {
    return donutFocus.slices.map((slice) => ({
      key: slice.assetClass,
      label: slice.label,
      allocationPct: slice.allocationPct,
      valueTry: slice.valueTry,
      delayedCount: 0,
      staleCount: 0,
      subBreakdowns: [],
    }));
  }
  return summary.items.map((item) => ({
    key: item.assetClass,
    label: item.label,
    allocationPct: item.allocationPct,
    valueTry: item.valueTry,
    costTry: item.costTry,
    delayedCount: item.delayedCount,
    staleCount: item.staleCount,
    subBreakdowns: item.subBreakdowns,
  }));
}

function AllocationLegend({
  rows,
  masked,
  selectedAssetClass,
  onSelect,
}: {
  rows: LegendRow[];
  masked: boolean;
  selectedAssetClass: string | null;
  onSelect: (assetClass: string | null) => void;
}) {
  return (
    <ul className="mt-3" data-testid="allocation-legend">
      {rows.map((row, index) => {
        const selected = selectedAssetClass === row.key;
        const color = allocationSegmentColor(index);
        const singleSub = row.subBreakdowns.length === 1 ? row.subBreakdowns[0] : null;
        return (
          <li key={row.key} data-asset-class={row.key}>
            <button
              type="button"
              data-testid={`allocation-legend-${row.key}`}
              data-selected={selected ? "true" : "false"}
              aria-pressed={selected}
              onClick={() => onSelect(selected ? null : row.key)}
              className="kr-alloc-legend"
            >
              <span
                className="kr-alloc-swatch"
                data-testid={`allocation-swatch-${row.key}`}
                data-segment-color={color}
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />
              <span className="kr-alloc-name">
                <span>{row.label}</span>
                {singleSub ? (
                  <span
                    data-sub-type={singleSub.subType}
                    data-testid={`allocation-single-sub-${row.key}`}
                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                  >
                    {singleSub.label}
                  </span>
                ) : null}
                {row.delayedCount > 0 ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                    {tr.common.delayed15m}
                  </span>
                ) : null}
                {row.staleCount > 0 ? (
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-800">
                    {tr.common.staleData}
                  </span>
                ) : null}
              </span>
              <span className="kr-tabular kr-alloc-pct" data-testid={`allocation-pct-${row.key}`}>
                %{row.allocationPct}
              </span>
              <span className="kr-tabular kr-alloc-amt">
                <MaskedAmount amount={row.valueTry} currency="TRY" forcePrivate={masked} />
              </span>
            </button>
            {row.costTry ? (
              <AllocationPnlLine
                assetClass={row.key}
                valueTry={row.valueTry}
                costTry={row.costTry}
                masked={masked}
              />
            ) : null}
            {row.subBreakdowns.length >= 2 ? (
              <ul
                data-testid={`allocation-sub-list-${row.key}`}
                className="mt-2 space-y-1 border-t border-slate-200 pl-5 pt-2 text-xs text-slate-600"
              >
                {row.subBreakdowns.map((sub) => (
                  <li key={sub.subType} data-sub-type={sub.subType} className="flex items-center justify-between">
                    <span>{sub.label}</span>
                    <span>
                      <MaskedAmount amount={sub.valueTry} currency="TRY" forcePrivate={masked} />{" "}
                      <span className="text-slate-600">(%{sub.allocationPct})</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export interface AssetAllocationCardProps {
  summary: PortfolioAllocationSummary;
  forcePrivate?: boolean;
  donutFocus?: AllocationDonutFocus | null;
  onAddAsset?: () => void;
}

/**
 * Tum varlik siniflari, TL/Fon alt kirilimlari ve 15 dk gecikmeli kaynak
 * rozetlerini Gizlilik Modu (****) uyumlu sekilde gosterir.
 */
export function AssetAllocationCard({
  summary,
  forcePrivate,
  donutFocus = null,
  onAddAsset,
}: AssetAllocationCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;
  const [selectedAssetClass, setSelectedAssetClass] = useState<string | null>(null);
  const focusKey = donutFocus ? `${donutFocus.label}:${donutFocus.amountTry}` : "";

  useEffect(() => {
    setSelectedAssetClass(null);
  }, [focusKey]);

  if (summary.items.length === 0) {
    return (
      <section
        aria-label="Varlık Sınıfı Dağılımı"
        data-testid="asset-allocation-card"
        data-allocation-state="empty"
        className="kr-card space-y-3 p-4"
      >
        <h2 className="text-base font-semibold text-slate-900">Varlık Sınıfı Dağılımı</h2>
        <EmptyStateCard
          testId="asset-allocation-empty"
          title={tr.emptyStates.allocationTitle}
          description={tr.emptyStates.allocationHint}
          actionLabel={onAddAsset ? tr.emptyStates.portfolioCta : undefined}
          onAction={onAddAsset}
          actionTestId="allocation-empty-add-btn"
          compact
        />
      </section>
    );
  }

  return (
    <section
      aria-label="Varlık Sınıfı Dağılımı"
      data-testid="asset-allocation-card"
      data-allocation-state="ready"
      data-privacy-masked={masked ? "true" : "false"}
      data-donut-scope={donutFocus ? "category" : "portfolio"}
      className="kr-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Varlık Sınıfı Dağılımı</h2>
          <p className="text-xs text-slate-500">{summary.holdingCount} pozisyon</p>
        </div>
        <div className="text-right">
          <p className="kr-tabular text-sm font-semibold text-slate-900">
            <MaskedAmount amount={summary.totalValueTry} currency="TRY" forcePrivate={masked} />
          </p>
          <p className="kr-tabular text-xs text-slate-500">
            Getiri:{" "}
            <MaskedMetric
              value={summary.returnPct}
              isPercentage
              maskWhenPrivate={false}
              forcePrivate={masked}
            />
          </p>
        </div>
      </div>

      <AllocationDonutChart
        items={
          donutFocus
            ? donutFocus.slices
            : summary.items.map((item) => ({
                assetClass: item.assetClass,
                label: item.label,
                allocationPct: item.allocationPct,
              }))
        }
        totalValueTry={summary.totalValueTry}
        masked={masked}
        selectedAssetClass={selectedAssetClass}
        onSelectAssetClass={setSelectedAssetClass}
        centerFocus={donutFocus ? { label: donutFocus.label, amount: donutFocus.amountTry } : null}
      />

      <AllocationLegend
        rows={legendRows(summary, donutFocus)}
        masked={masked}
        selectedAssetClass={selectedAssetClass}
        onSelect={setSelectedAssetClass}
      />
    </section>
  );
}
