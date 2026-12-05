"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { RecordActions } from "@/components/records/recordUi";
import {
  ASSET_CLASS_LABELS,
  PRIVACY_MASK,
  isBefasStateContributionFund,
  toDecimal,
  type PortfolioHoldingGroup,
} from "@/core/finance";
import { HoldingSparkline } from "./HoldingSparkline";

export interface PortfolioCategoryGroupProps {
  group: PortfolioHoldingGroup<HoldingRecord>;
  isExpanded: boolean;
  onToggle: () => void;
  sparklines: Record<string, number[]>;
  onSelectDetail: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenChart?: (symbol: string) => void;
}

function formatQty(raw: string): string {
  try {
    return toDecimal(raw).toDecimalPlaces(4).toString();
  } catch {
    return raw;
  }
}

export function PortfolioCategoryGroup({
  group,
  isExpanded,
  onToggle,
  sparklines,
  onSelectDetail,
  onEdit,
  onDelete,
  onOpenChart,
}: PortfolioCategoryGroupProps) {
  const { isPrivacyMode } = usePrivacy();
  const groupPnlDec = toDecimal(group.pnlTry);
  const isGroupPositive = groupPnlDec.gte(0);

  return (
    <section
      data-testid={`category-group-${group.assetClass}`}
      className="rounded-lg border border-slate-200 bg-white overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        data-testid={`category-group-toggle-${group.assetClass}`}
        onClick={onToggle}
        className="kr-touch-target flex min-h-[48px] w-full flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2.5 text-left hover:bg-slate-100"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500" aria-hidden="true">
            {isExpanded ? "▾" : "▸"}
          </span>
          <span className="text-sm font-semibold text-slate-900">{group.label}</span>
          <span className="kr-badge-neutral kr-tabular text-[11px]">
            {group.holdingCount} varlık
          </span>
          <span className="kr-tabular text-xs font-medium text-slate-600">
            %{Number(group.allocationPct).toFixed(1)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-right">
          <span className="kr-tabular text-sm font-bold text-slate-900">
            <MaskedAmount amount={group.totalValueTry} currency="TRY" />
          </span>
          <span
            data-testid={`category-group-pnl-${group.assetClass}`}
            className="kr-tabular rounded px-1.5 py-0.5 text-xs font-semibold"
            style={{
              color: isGroupPositive ? "var(--positive)" : "var(--negative)",
              backgroundColor: isGroupPositive ? "var(--positive-soft)" : "var(--negative-soft)",
            }}
          >
            Net K/Z <MaskedAmount amount={group.pnlTry} currency="TRY" /> (
            <MaskedMetric value={group.pnlPct} isPercentage maskWhenPrivate={false} />)
          </span>
        </div>
      </button>

      {isExpanded ? (
        <ul className="divide-y divide-slate-200 p-2 space-y-2">
          {group.holdings.map((h) => {
            const marketDec = toDecimal(h.marketValueTry);
            const costDec = toDecimal(h.costTry);
            const pnlDec = marketDec.minus(costDec);
            const pnlPctDec = costDec.gt(0) ? pnlDec.div(costDec).times(100) : toDecimal("0");
            const isPositivePnl = pnlDec.gte(0);
            const realizedDec = toDecimal(h.realizedPnlTry ?? "0");
            const hasRealized = !realizedDec.isZero();
            const tradeCount = h.trades?.length ?? 0;

            return (
              <li
                key={h.id}
                data-testid={`holding-row-${h.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 transition-colors hover:border-slate-300 hover:bg-white"
              >
                <button
                  type="button"
                  data-testid={`holding-detail-trigger-${h.id}`}
                  onClick={() => onSelectDetail(h.id)}
                  className="min-w-0 min-h-[48px] flex-1 w-full text-left border-0 bg-transparent p-0 focus:outline-none"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900">{h.symbol}</span>
                        <span className="text-xs font-normal text-slate-500">
                          ({ASSET_CLASS_LABELS[h.assetClass]})
                        </span>
                        <span className="kr-tabular rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {isPrivacyMode ? PRIVACY_MASK : formatQty(h.quantity)} adet
                        </span>
                        {tradeCount > 0 ? (
                          <span className="kr-badge-neutral text-[11px]">
                            {tradeCount} işlem
                          </span>
                        ) : null}
                        {isBefasStateContributionFund(h) ? (
                          <span
                            data-testid={`holding-bes-state-badge-${h.id}`}
                            className="kr-badge-amber text-[11px]"
                          >
                            Devlet Katkısı (BEFAS)
                          </span>
                        ) : null}
                      </div>
                      <p className="kr-tabular text-xs text-slate-600">
                        Maliyet: <MaskedAmount amount={h.costTry} currency="TRY" className="kr-tabular" />
                        {hasRealized ? (
                          <span className="ml-2 inline-block text-[11px] text-slate-500">
                            · Gerç. K/Z:{" "}
                            <MaskedAmount amount={realizedDec.toFixed(2)} currency="TRY" className="kr-tabular" />
                          </span>
                        ) : null}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      {h.assetClass !== "TL_CASH" ? (
                        <HoldingSparkline points={sparklines[h.id]} symbol={h.symbol} />
                      ) : null}
                      <div className="flex flex-col items-end gap-1 text-right">
                        <span className="kr-tabular text-sm font-bold text-slate-900">
                          <MaskedAmount amount={h.marketValueTry} currency="TRY" className="kr-tabular" />
                        </span>
                        <span
                          data-testid={`holding-pnl-${h.id}`}
                          className="kr-tabular inline-block rounded px-1.5 py-0.5 text-xs font-semibold"
                          style={{
                            color: isPositivePnl ? "var(--positive)" : "var(--negative)",
                            backgroundColor: isPositivePnl ? "var(--positive-soft)" : "var(--negative-soft)",
                          }}
                        >
                          <MaskedAmount amount={pnlDec.toFixed(2)} currency="TRY" /> (
                          <MaskedMetric value={pnlPctDec.toFixed(2)} isPercentage maskWhenPrivate={false} />)
                        </span>
                      </div>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1.5">
                  {onOpenChart && h.assetClass !== "TL_CASH" ? (
                    <button
                      type="button"
                      aria-label={`${h.symbol} grafiğini aç`}
                      data-testid={`holding-chart-${h.id}`}
                      onClick={() => onOpenChart(h.symbol)}
                      className="kr-touch-target inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Grafik
                    </button>
                  ) : null}
                  <RecordActions
                    editLabel={`${h.symbol} kaydını düzenle`}
                    deleteLabel={`${h.symbol} kaydını sil`}
                    editTestId={`holding-edit-${h.id}`}
                    deleteTestId={`holding-delete-${h.id}`}
                    onEdit={() => onEdit(h.id)}
                    onDelete={() => onDelete(h.id)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
