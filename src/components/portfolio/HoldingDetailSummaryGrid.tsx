"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import { ASSET_CLASS_LABELS, PRIVACY_MASK } from "@/core/finance";
import { formatTrQuantity } from "./portfolioPresentation";

export interface HoldingDetailSummaryGridProps {
  holding: HoldingRecord;
  isPrivacyMode: boolean;
  isClosed: boolean;
  shareLabel: string | null;
  avgCostTry: string;
  avgCostUsdRaw: string | null;
  hasAvgCostUsd: boolean;
  lastPriceTry: string | null;
  lastPriceUsd: string | null;
  marketUsd: string;
  unrealizedTryFixed: string;
  unrealizedPctFixed: string;
  isPositiveUnrealized: boolean;
}

/** Varlık detayındaki 2x2 özet grid: Adet, Ortalama Maliyet, Güncel Değer ve Toplam K/Z. */
export function HoldingDetailSummaryGrid({
  holding,
  isPrivacyMode,
  isClosed,
  shareLabel,
  avgCostTry,
  avgCostUsdRaw,
  hasAvgCostUsd,
  lastPriceTry,
  lastPriceUsd,
  marketUsd,
  unrealizedTryFixed,
  unrealizedPctFixed,
  isPositiveUnrealized,
}: HoldingDetailSummaryGridProps) {
  return (
    <div data-testid="holding-detail-summary-grid" className="grid grid-cols-2 gap-2.5">
      <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
        <p className="text-[11px] uppercase text-slate-500">Adet</p>
        <p className="kr-tabular text-base font-bold text-slate-900" data-testid="detail-quantity">
          {isPrivacyMode ? PRIVACY_MASK : formatTrQuantity(holding.quantity)}
        </p>
        <p className="kr-tabular text-xs text-slate-500">
          {shareLabel ? `${tr.portfolio.detailSharePrefix} ${shareLabel}` : ASSET_CLASS_LABELS[holding.assetClass]}
        </p>
      </div>

      <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
        <p className="text-[11px] uppercase text-slate-500">Ortalama Maliyet</p>
        <p className="kr-tabular text-base font-bold text-slate-900" data-testid="detail-wac-try">
          <MaskedUnitPrice amount={avgCostTry} currency="TRY" />
        </p>
        {hasAvgCostUsd && avgCostUsdRaw ? (
          <p className="kr-tabular text-xs font-medium text-slate-600" data-testid="detail-wac-usd">
            ≈ <MaskedUnitPrice amount={avgCostUsdRaw} currency="USD" />
          </p>
        ) : null}
      </div>

      <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
        <p className="text-[11px] uppercase text-slate-500">Güncel Değer</p>
        <p className="kr-tabular text-base font-bold text-slate-900">
          <MaskedAmount amount={holding.marketValueTry} currency="TRY" />
        </p>
        {!isClosed && lastPriceTry ? (
          <p className="kr-tabular text-xs text-slate-500" data-testid="detail-last-price">
            <MaskedUnitPrice amount={lastPriceTry} currency="TRY" />
          </p>
        ) : null}
        {!isClosed && lastPriceUsd ? (
          <p className="kr-tabular text-xs text-slate-500" data-testid="detail-last-price-usd">
            ≈ <MaskedUnitPrice amount={lastPriceUsd} currency="USD" />
          </p>
        ) : null}
        <p className="kr-tabular text-xs text-slate-500">
          ≈ <MaskedAmount amount={marketUsd} currency="USD" />
        </p>
      </div>

      <div className="rounded-md border border-slate-200 kr-surface-subtle p-3">
        <p className="text-[11px] uppercase text-slate-500">Toplam K/Z</p>
        <p
          className="kr-tabular text-base font-bold"
          style={{
            color: isPositiveUnrealized ? "var(--positive-text)" : "var(--negative-text)",
          }}
        >
          <MaskedAmount amount={unrealizedTryFixed} currency="TRY" />
        </p>
        <p className="kr-tabular text-xs text-slate-500">
          Getiri:{" "}
          <MaskedMetric
            value={unrealizedPctFixed}
            isPercentage
            maskWhenPrivate={false}
          />
        </p>
      </div>
    </div>
  );
}
