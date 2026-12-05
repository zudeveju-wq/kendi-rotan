"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  isBefasStateContributionFund,
  toDecimal,
  type PortfolioHoldingGroup,
} from "@/core/finance";
import {
  portfolioHoldingTitle,
  unitPriceTry,
  unrealizedPnl,
  type PortfolioViewMode,
} from "./portfolioPresentation";

export interface PortfolioCategoryGroupProps {
  group: PortfolioHoldingGroup<HoldingRecord>;
  isExpanded: boolean;
  onToggle: () => void;
  sparklines?: Record<string, number[]>;
  onSelectDetail: (id: string) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  onOpenChart?: (symbol: string) => void;
  viewMode?: PortfolioViewMode;
}

function formatQty(raw: string): string {
  try {
    return toDecimal(raw).toDecimalPlaces(4).toString();
  } catch {
    return raw;
  }
}

function PnlBadge({
  testId,
  pnlPct,
  positive,
}: {
  testId: string;
  pnlPct: string;
  positive: boolean;
}) {
  return (
    <span
      data-testid={testId}
      className="kr-tabular inline-block rounded px-1.5 py-0.5 text-xs font-semibold"
      style={{
        color: positive ? "var(--positive-text)" : "var(--negative-text)",
        backgroundColor: positive ? "var(--positive-soft)" : "var(--negative-soft)",
      }}
    >
      <MaskedMetric value={pnlPct} isPercentage maskWhenPrivate={false} />
    </span>
  );
}

export function PortfolioCategoryGroup({
  group,
  isExpanded,
  onToggle,
  onSelectDetail,
  viewMode = "value",
}: PortfolioCategoryGroupProps) {
  const { isPrivacyMode } = usePrivacy();
  const groupPnlDec = toDecimal(group.pnlTry);
  const isGroupPositive = groupPnlDec.gte(0);
  const valueMode = viewMode === "value";

  return (
    <section
      data-testid={`category-group-${group.assetClass}`}
      data-view-mode={viewMode}
      className="overflow-hidden rounded-lg border border-slate-200 bg-white"
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        data-testid={`category-group-toggle-${group.assetClass}`}
        onClick={onToggle}
        className="kr-touch-target flex min-h-[48px] w-full flex-wrap items-center justify-between gap-2 border-0 bg-slate-50 px-3 py-2.5 text-left hover:bg-slate-100"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500" aria-hidden="true">
            {isExpanded ? "▾" : "▸"}
          </span>
          <span className="text-sm font-semibold text-slate-900">{group.label}</span>
          <span className="kr-badge-neutral kr-tabular text-[11px]">{group.holdingCount} varlık</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-right">
          {valueMode ? (
            <>
              <span className="kr-tabular text-sm font-bold text-slate-900">
                <MaskedAmount amount={group.totalValueTry} currency="TRY" />
              </span>
              <span
                data-testid={`category-group-pnl-${group.assetClass}`}
                className="kr-tabular flex items-center gap-2 text-xs font-medium text-slate-600"
              >
                <span>Pay %{group.allocationPct}</span>
                <span aria-hidden="true">·</span>
                <span
                  className="font-semibold"
                  style={{ color: isGroupPositive ? "var(--positive-text)" : "var(--negative-text)" }}
                >
                  <MaskedMetric value={group.pnlPct} isPercentage maskWhenPrivate={false} />
                </span>
              </span>
            </>
          ) : (
            <span
              data-testid={`category-group-pnl-${group.assetClass}`}
              className="kr-tabular rounded px-1.5 py-0.5 text-xs font-semibold"
              style={{
                color: isGroupPositive ? "var(--positive-text)" : "var(--negative-text)",
                backgroundColor: isGroupPositive ? "var(--positive-soft)" : "var(--negative-soft)",
              }}
            >
              Net K/Z <MaskedAmount amount={group.pnlTry} currency="TRY" /> (
              <MaskedMetric value={group.pnlPct} isPercentage maskWhenPrivate={false} />)
            </span>
          )}
        </div>
      </button>

      {isExpanded ? (
        <ul className="divide-y divide-slate-200 space-y-2 p-2">
          {group.holdings.map((holding) => {
            const pnl = unrealizedPnl(String(holding.marketValueTry), String(holding.costTry));
            const unit = unitPriceTry(String(holding.marketValueTry), String(holding.quantity));
            const title = portfolioHoldingTitle(holding.symbol, holding.name);
            return (
              <li
                key={holding.id}
                data-testid={`holding-row-${holding.id}`}
                className="rounded-md border border-slate-200 bg-slate-50 p-3 transition-colors hover:border-slate-300 hover:bg-white"
              >
                <button
                  type="button"
                  data-testid={`holding-detail-trigger-${holding.id}`}
                  onClick={() => onSelectDetail(holding.id)}
                  className="grid min-h-[48px] w-full grid-cols-2 items-center gap-x-3 gap-y-1 border-0 bg-transparent p-0 text-left"
                >
                  <span className="min-w-0 text-sm font-semibold text-slate-900">
                    {title.symbol}
                    {title.secondaryName ? (
                      <span className="ml-2 font-normal text-slate-500">{title.secondaryName}</span>
                    ) : null}
                    {isBefasStateContributionFund(holding) ? (
                      <span
                        data-testid={`holding-bes-state-badge-${holding.id}`}
                        className="kr-badge-amber ml-1.5 text-[11px]"
                      >
                        Devlet Katkısı (BEFAS)
                      </span>
                    ) : null}
                  </span>

                  {valueMode ? (
                    <span className="kr-tabular text-right text-sm font-bold text-slate-900">
                      <MaskedAmount amount={holding.marketValueTry} currency="TRY" className="kr-tabular" />
                    </span>
                  ) : (
                    <span
                      className="kr-tabular text-right text-sm font-bold"
                      style={{ color: pnl.positive ? "var(--positive-text)" : "var(--negative-text)" }}
                    >
                      <MaskedAmount amount={pnl.pnlTry} currency="TRY" className="kr-tabular" />
                    </span>
                  )}

                  {valueMode ? (
                    <span className="kr-tabular text-xs text-slate-600">
                      Birim Fiyat <MaskedAmount amount={unit} currency="TRY" className="kr-tabular" />
                    </span>
                  ) : (
                    <span>
                      <PnlBadge testId={`holding-pnl-${holding.id}`} pnlPct={pnl.pnlPct} positive={pnl.positive} />
                    </span>
                  )}

                  {valueMode ? (
                    <span className="justify-self-end">
                      <PnlBadge testId={`holding-pnl-${holding.id}`} pnlPct={pnl.pnlPct} positive={pnl.positive} />
                    </span>
                  ) : (
                    <span className="kr-tabular justify-self-end text-right text-xs text-slate-600">
                      Maliyet <MaskedAmount amount={holding.costTry} currency="TRY" className="kr-tabular" />
                    </span>
                  )}
                </button>
                <span className="sr-only">
                  {isPrivacyMode ? PRIVACY_MASK : formatQty(holding.quantity)} adet
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
