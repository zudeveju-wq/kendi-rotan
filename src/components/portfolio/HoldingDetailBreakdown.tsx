"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  quoteFractionDigits,
  resolveFallbackPortfolioId,
  toDecimal,
  type CustomPortfolio,
  type HoldingDailyPerformance,
} from "@/core/finance";
import { dailyChangeLabel, signedPctLabel } from "./portfolioPresentation";

export interface HoldingDetailBreakdownProps {
  items: ReadonlyArray<HoldingRecord>;
  portfolios: readonly CustomPortfolio[];
  formatQty: (raw: string) => string;
  dailyByHoldingId?: ReadonlyMap<string, HoldingDailyPerformance>;
  onSelectHolding?: (holdingId: string) => void;
}

/**
 * "Tümü" görünümünde birleştirilmiş aynı sembollü varlıkların portföy/borsa bazlı kırılım listesi.
 */
export function HoldingDetailBreakdown({
  items,
  portfolios,
  formatQty,
  dailyByHoldingId,
  onSelectHolding,
}: HoldingDetailBreakdownProps) {
  const { isPrivacyMode } = usePrivacy();
  if (items.length < 2) return null;

  const fallbackId = portfolios.length > 0 ? resolveFallbackPortfolioId(portfolios) : "";
  const nameById = new Map(portfolios.map((p) => [p.id, p.name]));

  return (
    <section
      aria-label="Portföy bazlı varlık kırılımı"
      data-testid="detail-portfolio-breakdown"
      className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase text-slate-700">
          Portföy / Borsa Kırılımı ({items.length})
        </h4>
        <span className="text-[11px] text-slate-500">Toplam pozisyon özeti</span>
      </div>
      <ul className="space-y-1.5">
        {items.map((item) => {
          const pfId = item.portfolioId || fallbackId;
          const pfName = nameById.get(pfId) ?? "Ana Portföy";
          const qtyDec = toDecimal(item.quantity);
          const costDec = toDecimal(item.costTry);
          const wacDec = qtyDec.gt(0) ? costDec.div(qtyDec) : toDecimal("0");
          const wacScale = quoteFractionDigits(wacDec);
          const wacStr = item.averageCostTry ?? wacDec.toDecimalPlaces(wacScale).toFixed(wacScale);
          const daily = dailyByHoldingId?.get(item.id) ?? null;
          return (
            <li
              key={item.id}
              data-testid={`detail-breakdown-row-${item.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{pfName}</p>
                <p className="kr-tabular text-[11px] text-slate-500">
                  {isPrivacyMode ? PRIVACY_MASK : formatQty(item.quantity)} adet · Ort. Maliyet:{" "}
                  <MaskedUnitPrice amount={wacStr} currency="TRY" />
                </p>
                <p
                  data-testid={`detail-breakdown-daily-${item.id}`}
                  className="kr-tabular text-[11px] text-slate-600"
                >
                  {dailyChangeLabel(item.assetClass)}:{" "}
                  {daily ? (
                    <>
                      {signedPctLabel(daily.dailyChangePct)}{" "}
                      <MaskedAmount amount={daily.dailyDelta} currency={daily.currency} />
                    </>
                  ) : (
                    "—"
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="kr-tabular font-semibold text-slate-900">
                  <MaskedAmount amount={item.marketValueTry} currency="TRY" />
                </span>
                {onSelectHolding ? (
                  <button
                    type="button"
                    data-testid={`detail-breakdown-open-${item.id}`}
                    onClick={() => onSelectHolding(item.id)}
                    className="kr-btn-secondary px-2 py-1 text-[11px]"
                  >
                    Aç
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
