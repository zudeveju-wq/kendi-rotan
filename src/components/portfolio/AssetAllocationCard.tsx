"use client";

import React, { useEffect, useMemo, useState } from "react";
import { tr } from "@/content/tr";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import { toDecimal, type PortfolioAllocationSummary } from "@/core/finance";
import { allocationSegmentColor } from "./allocationChartHelpers";
import { AllocationDonutChart } from "./AllocationDonutChart";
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
  const plusPrefix = !masked && toDecimal(pnl.pnlTry).gt(0) ? "+" : "";
  const plusPctPrefix = !masked && toDecimal(pnl.pnlPct).gt(0) ? "+" : "";
  return (
    <span
      data-testid={`allocation-pnl-${assetClass}`}
      className="kr-tabular mt-0.5 block text-right text-[11px] font-semibold"
      style={{ color: pnl.positive ? "var(--positive-text)" : "var(--negative-text)" }}
    >
      {tr.portfolio.allocationNetPnl} {plusPrefix}
      <MaskedAmount amount={pnl.pnlTry} currency="TRY" forcePrivate={masked} /> ({plusPctPrefix}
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

function buildSortedLegendRows(
  summary: PortfolioAllocationSummary,
  donutFocus: AllocationDonutFocus | null,
): LegendRow[] {
  const raw: LegendRow[] = donutFocus
    ? donutFocus.slices.map((slice) => ({
        key: slice.assetClass,
        label: slice.label,
        allocationPct: slice.allocationPct,
        valueTry: slice.valueTry,
        delayedCount: 0,
        staleCount: 0,
        subBreakdowns: [],
      }))
    : summary.items.map((item) => ({
        key: item.assetClass,
        label: item.label,
        allocationPct: item.allocationPct,
        valueTry: item.valueTry,
        costTry: item.costTry,
        delayedCount: item.delayedCount,
        staleCount: item.staleCount,
        subBreakdowns: item.subBreakdowns,
      }));

  return [...raw].sort((a, b) => {
    const diff = toDecimal(b.valueTry).minus(toDecimal(a.valueTry));
    if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
    return a.label.localeCompare(b.label, "tr");
  });
}

function AllocationLegend({
  rows,
  masked,
  showBesGap = false,
  selectedAssetClass,
  onSelect,
}: {
  rows: LegendRow[];
  masked: boolean;
  showBesGap?: boolean;
  selectedAssetClass: string | null;
  onSelect: (assetClass: string | null) => void;
}) {
  return (
    <ul className="kr-alloc-legend-list mt-3" data-testid="allocation-legend">
      {rows.map((row, index) => {
        const selected = selectedAssetClass === row.key;
        const isDimmed = selectedAssetClass !== null && !selected;
        const color = allocationSegmentColor(index, row.key);
        const singleSub = row.subBreakdowns.length === 1 ? row.subBreakdowns[0] : null;
        return (
          <li
            key={row.key}
            data-asset-class={row.key}
            className="kr-alloc-legend-row py-1.5"
            style={{ opacity: isDimmed ? 0.55 : 1 }}
          >
            <button
              type="button"
              data-testid={`allocation-legend-${row.key}`}
              data-selected={selected ? "true" : "false"}
              aria-pressed={selected}
              onClick={() => onSelect(selected ? null : row.key)}
              className="kr-alloc-legend"
            >
              <span className="flex min-w-0 items-center">
                <span
                  className="kr-alloc-swatch"
                  data-testid={`allocation-swatch-${row.key}`}
                  data-segment-color={color}
                  style={{ backgroundColor: color }}
                  aria-hidden="true"
                />
                <span className="kr-alloc-name">
                  <span>{row.label}</span>
                  <span
                    className="kr-tabular text-xs font-semibold text-slate-600"
                    data-testid={`allocation-pct-${row.key}`}
                  >
                    %{row.allocationPct.replace(".", ",")}
                  </span>
                  {singleSub ? (
                    <span
                      data-sub-type={singleSub.subType}
                      data-testid={`allocation-single-sub-${row.key}`}
                      className="kr-status-dot-badge"
                    >
                      {singleSub.label}
                      {showBesGap && singleSub.subType === "EMEKLILIK" ? " (brüt)" : ""}
                    </span>
                  ) : null}
                  {row.delayedCount > 0 ? (
                    <span className="kr-status-dot-badge">
                      <span className="kr-status-dot" data-tone="warning" aria-hidden="true" />
                      {tr.common.delayed15m}
                    </span>
                  ) : null}
                  {row.staleCount > 0 ? (
                    <span className="kr-status-dot-badge">
                      <span className="kr-status-dot" data-tone="negative" aria-hidden="true" />
                      {tr.common.staleData}
                    </span>
                  ) : null}
                </span>
              </span>

              <span className="shrink-0 text-right">
                <span className="kr-tabular kr-alloc-amt block text-slate-900">
                  <MaskedAmount amount={row.valueTry} currency="TRY" forcePrivate={masked} />
                </span>
                {row.costTry ? (
                  <AllocationPnlLine
                    assetClass={row.key}
                    valueTry={row.valueTry}
                    costTry={row.costTry}
                    masked={masked}
                  />
                ) : null}
              </span>
            </button>

            {row.subBreakdowns.length >= 2 ? (
              <ul
                data-testid={`allocation-sub-list-${row.key}`}
                className="mt-1 space-y-1 pl-5 pb-1 text-xs text-slate-600"
              >
                {row.subBreakdowns.map((sub) => (
                  <li key={sub.subType} data-sub-type={sub.subType} className="flex items-center justify-between">
                    <span>{sub.label}</span>
                    <span className="kr-tabular">
                      <MaskedAmount amount={sub.valueTry} currency="TRY" forcePrivate={masked} />{" "}
                      <span className="text-slate-500">(%{sub.allocationPct.replace(".", ",")})</span>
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
  netBasisTry?: string;
  unvestedBesTry?: string;
  uniqueAssetCount?: number;
  onAddAsset?: () => void;
}

/**
 * Tüm varlık sınıflarını saat 12 yönünden azalan sırada halka grafiği ve kategori listesiyle sunar.
 * Toplam tutar yalnızca halka merkezinde gösterilir; Gizlilik Modu (****) uyumludur.
 */
export function AssetAllocationCard({
  summary,
  forcePrivate,
  donutFocus = null,
  netBasisTry,
  unvestedBesTry,
  uniqueAssetCount,
  onAddAsset,
}: AssetAllocationCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;
  const unvestedDec = toDecimal(unvestedBesTry ?? "0");
  const showBesGap = unvestedDec.gt(0);
  const centerTotal = showBesGap && netBasisTry ? netBasisTry : summary.totalValueTry;
  const [selectedAssetClass, setSelectedAssetClass] = useState<string | null>(null);
  const focusKey = donutFocus ? `${donutFocus.label}:${donutFocus.amountTry}` : "";

  useEffect(() => {
    setSelectedAssetClass(null);
  }, [focusKey]);

  const sortedRows = useMemo(
    () => buildSortedLegendRows(summary, donutFocus),
    [summary, donutFocus],
  );

  if (summary.items.length === 0) {
    return (
      <section
        aria-label="Varlık Sınıfı Dağılımı"
        data-testid="asset-allocation-card"
        data-kr-card="true"
        data-allocation-state="empty"
        className="kr-card space-y-3 p-4 sm:p-5"
      >
        <div>
          <p className="kr-eyebrow">{tr.overview.allocationEyebrow}</p>
          <h2 className="kr-card-serif-title">Varlık Sınıfı Dağılımı</h2>
        </div>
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
      data-kr-card="true"
      data-allocation-state="ready"
      data-privacy-masked={masked ? "true" : "false"}
      data-donut-scope={donutFocus ? "category" : "portfolio"}
      data-net-basis={centerTotal}
      data-gross-total={summary.totalValueTry}
      className="kr-card p-4 sm:p-5"
    >
      <div className="kr-card-head-divider flex flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <p className="kr-eyebrow">{tr.overview.allocationEyebrow}</p>
          <h2 className="kr-card-serif-title">Varlık Sınıfı Dağılımı</h2>
          <p className="text-xs text-slate-500">
            {uniqueAssetCount !== undefined && uniqueAssetCount !== summary.holdingCount
              ? `${uniqueAssetCount} varlık · ${summary.holdingCount} pozisyon`
              : `${summary.holdingCount} pozisyon`}
          </p>
          {showBesGap ? (
            <p data-testid="allocation-bes-basis-note" className="kr-tabular text-xs text-slate-600">
              {tr.overview.grossLabel}{" "}
              <MaskedAmount amount={summary.totalValueTry} currency="TRY" forcePrivate={masked} />
              {" · "}
              {tr.overview.unvestedBesLabel}{" "}
              <MaskedAmount amount={unvestedDec.toFixed(2)} currency="TRY" forcePrivate={masked} />
            </p>
          ) : null}
        </div>
        <p className="kr-tabular text-xs font-medium text-slate-500">
          Getiri:{" "}
          <span
            className="font-semibold"
            style={{
              color: toDecimal(summary.returnPct).gt(0)
                ? "var(--positive-text)"
                : toDecimal(summary.returnPct).lt(0)
                  ? "var(--negative-text)"
                  : "var(--text-primary)",
            }}
          >
            {!masked && toDecimal(summary.returnPct).gt(0) ? "+" : ""}
            <MaskedMetric
              value={summary.returnPct}
              isPercentage
              maskWhenPrivate={false}
              forcePrivate={masked}
            />
          </span>
        </p>
      </div>

      <AllocationDonutChart
        items={sortedRows.map((row) => ({
          assetClass: row.key,
          label: row.label,
          allocationPct: row.allocationPct,
          valueTry: row.valueTry,
        }))}
        totalValueTry={centerTotal}
        totalCaption={showBesGap ? "Net" : "Toplam"}
        masked={masked}
        selectedAssetClass={selectedAssetClass}
        onSelectAssetClass={setSelectedAssetClass}
        centerFocus={donutFocus ? { label: donutFocus.label, amount: donutFocus.amountTry } : null}
      />

      <AllocationLegend
        rows={sortedRows}
        masked={masked}
        showBesGap={showBesGap}
        selectedAssetClass={selectedAssetClass}
        onSelect={setSelectedAssetClass}
      />
    </section>
  );
}
