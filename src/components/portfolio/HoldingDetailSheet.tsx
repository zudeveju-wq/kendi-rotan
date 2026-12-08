"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { RecordEditSheet } from "@/components/records/recordUi";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { tr } from "@/content/tr";
import {
  ASSET_CLASS_LABELS,
  PRIVACY_MASK,
  formatMoney,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type CustomPortfolio,
  type TradeSide,
} from "@/core/finance";
import { formatSharePctLabel, holdingPortfolioSharePct } from "./portfolioPresentation";

export interface HoldingDetailSheetProps {
  holding: HoldingRecord;
  usdTryRate: string;
  totalPortfolioTry?: string;
  onClose: () => void;
  onAddTrade?: (side: TradeSide) => void;
  onEditHolding?: () => void;
  onDeleteHolding?: () => void;
  onDeleteTrade?: (tradeId: string) => void;
  onOpenChart?: (symbol: string) => void;
  portfolios?: readonly CustomPortfolio[];
  onMovePortfolio?: (targetPortfolioId: string) => void;
}

function formatQty(raw: string): string {
  try {
    const dec = toDecimal(raw);
    return dec.toDecimalPlaces(4).toString();
  } catch {
    return raw;
  }
}

function formatUnitUsd(raw: string): string | null {
  try {
    const dec = toDecimal(raw);
    if (!dec.isFinite() || dec.lte(0)) return null;
    if (dec.lt(1)) {
      return `${dec.toFixed(4).replace(".", ",")} USD`;
    }
    return formatMoney(dec, "USD", false);
  } catch {
    return null;
  }
}

export function HoldingDetailSheet({
  holding,
  usdTryRate,
  totalPortfolioTry,
  onClose,
  onAddTrade,
  onEditHolding,
  onDeleteHolding,
  onDeleteTrade,
  onOpenChart,
  portfolios,
  onMovePortfolio,
}: HoldingDetailSheetProps) {
  const { isPrivacyMode } = usePrivacy();
  const safePortfolios = portfolios ? sanitizeCustomPortfolios(portfolios) : [];
  const currentPortfolioId =
    holding.portfolioId && safePortfolios.some((item) => item.id === holding.portfolioId)
      ? holding.portfolioId
      : safePortfolios.length > 0
        ? resolveFallbackPortfolioId(safePortfolios)
        : "";
  const qtyDec = toDecimal(holding.quantity);
  const isClosed = qtyDec.lte(0);
  const marketDec = toDecimal(holding.marketValueTry);
  const costDec = toDecimal(holding.costTry);
  const unrealizedTry = marketDec.minus(costDec);
  const unrealizedPct = costDec.gt(0) ? unrealizedTry.div(costDec).mul(100) : toDecimal("0");
  const isPositiveUnrealized = unrealizedTry.gte(0);

  const avgCostTry =
    holding.averageCostTry ??
    (qtyDec.gt(0) ? costDec.div(qtyDec).toFixed(4) : "0.0000");

  const realizedTryDec = toDecimal(holding.realizedPnlTry ?? "0");
  const realizedUsdDec = toDecimal(holding.realizedPnlUsd ?? "0");
  const hasRealized = !realizedTryDec.isZero() || !realizedUsdDec.isZero();
  const isPositiveRealized = realizedTryDec.gte(0);

  const fxDec = toDecimal(usdTryRate);
  const marketUsd = fxDec.gt(0) ? marketDec.div(fxDec).toFixed(2) : "0.00";
  const costUsdHist = holding.costUsdHistorical;
  const avgCostUsdRaw =
    holding.averageCostUsdHistorical && toDecimal(holding.averageCostUsdHistorical).gt(0)
      ? holding.averageCostUsdHistorical
      : costUsdHist && toDecimal(costUsdHist).gt(0) && qtyDec.gt(0)
        ? toDecimal(costUsdHist).div(qtyDec).toFixed(6)
        : fxDec.gt(0) && toDecimal(avgCostTry).gt(0)
          ? toDecimal(avgCostTry).div(fxDec).toFixed(6)
          : null;
  const avgCostUsdFormatted = avgCostUsdRaw ? formatUnitUsd(avgCostUsdRaw) : null;
  const trades = holding.trades ?? [];

  return (
    <RecordEditSheet
      title={`${holding.symbol} — ${holding.name}`}
      testId="holding-detail-sheet"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-medium text-slate-700">
              {ASSET_CLASS_LABELS[holding.assetClass]}
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-medium ${
                isClosed
                  ? "bg-slate-200 text-slate-700"
                  : "kr-tone-positive"
              }`}
            >
              {isClosed
                ? "Kapanmış Pozisyon"
                : `Açık: ${isPrivacyMode ? PRIVACY_MASK : formatQty(holding.quantity)} adet`}
            </span>
            {!isClosed && totalPortfolioTry && toDecimal(totalPortfolioTry).gt(0) ? (
              <span
                data-testid="detail-portfolio-share"
                className="kr-tabular rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-medium text-slate-700"
              >
                {tr.portfolio.detailSharePrefix}{" "}
                {formatSharePctLabel(
                  holdingPortfolioSharePct(holding.marketValueTry, totalPortfolioTry),
                )}
              </span>
            ) : null}
          </div>
          {onAddTrade ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="detail-add-buy-button"
                onClick={() => onAddTrade("buy")}
                className="kr-btn-positive-soft kr-touch-btn"
              >
                + Alım Ekle
              </button>
              {!isClosed ? (
                <button
                  type="button"
                  data-testid="detail-add-sell-button"
                  onClick={() => onAddTrade("sell")}
                  className="kr-btn-danger-soft kr-touch-btn"
                >
                  - Satım Ekle
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">Güncel Değer</p>
            <p className="kr-tabular text-base font-bold text-slate-900">
              <MaskedAmount amount={holding.marketValueTry} currency="TRY" />
            </p>
            <p className="kr-tabular text-xs text-slate-500">
              ≈ <MaskedAmount amount={marketUsd} currency="USD" />
            </p>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">Ağırlıklı Ort. Maliyet (WAC)</p>
            <p className="kr-tabular text-base font-bold text-slate-900" data-testid="detail-wac-try">
              <MaskedAmount amount={avgCostTry} currency="TRY" />
            </p>
            {avgCostUsdFormatted ? (
              <p className="kr-tabular text-xs font-medium text-slate-600" data-testid="detail-wac-usd">
                ≈ {isPrivacyMode ? PRIVACY_MASK : avgCostUsdFormatted}
              </p>
            ) : null}
            <p className="kr-tabular text-xs text-slate-500">
              Toplam Maliyet: <MaskedAmount amount={holding.costTry} currency="TRY" />
              {costUsdHist ? (
                <>
                  {" "}
                  (<MaskedAmount amount={costUsdHist} currency="USD" />)
                </>
              ) : null}
            </p>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">Gerçekleşmemiş Kâr / Zarar</p>
            <p
              className="kr-tabular text-base font-bold"
              style={{ color: isPositiveUnrealized ? "var(--positive-text)" : "var(--negative-text)" }}
            >
              <MaskedAmount amount={unrealizedTry.toFixed(2)} currency="TRY" />
            </p>
            <p className="kr-tabular text-xs text-slate-500">
              Getiri:{" "}
              <MaskedMetric
                value={unrealizedPct.toFixed(2)}
                isPercentage
                maskWhenPrivate={false}
              />
            </p>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">Gerçekleşen Kâr / Zarar</p>
            <p
              data-testid="detail-realized-pnl"
              className="kr-tabular text-base font-bold"
              style={{
                color: !hasRealized
                  ? "var(--foreground)"
                  : isPositiveRealized
                    ? "var(--positive-text)"
                    : "var(--negative-text)",
              }}
            >
              <MaskedAmount amount={realizedTryDec.toFixed(2)} currency="TRY" />
            </p>
            <p className="kr-tabular text-xs text-slate-500">
              Tarihsel USD: <MaskedAmount amount={realizedUsdDec.toFixed(2)} currency="USD" />
            </p>
          </div>
        </div>

        <div className="space-y-2 border-t border-slate-200 pt-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase text-slate-500">
              İşlem Geçmişi ({trades.length})
            </h4>
            <span className="text-[11px] text-slate-500">Yöntem: Ağırlıklı Ortalama (WAC)</span>
          </div>

          {trades.length === 0 ? (
            <p className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              Bu varlık işlem öncesi dönemden aktarıldı. Yeni alım veya satım eklediğinizde mevcut
              açık pozisyon otomatik olarak açılış lotu kabul edilip WAC hesabına dahil edilir.
            </p>
          ) : (
            <ul className="space-y-2" data-testid="detail-trade-list">
              {[...trades].reverse().map((tr) => {
                const isBuy = tr.side === "buy";
                const realized = tr.realizedPnlTry ? toDecimal(tr.realizedPnlTry) : null;
                return (
                  <li
                    key={tr.id}
                    data-testid={`trade-row-${tr.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-semibold ${
                            isBuy ? "kr-tone-positive" : "kr-tone-negative"
                          }`}
                        >
                          {isBuy ? "ALIM" : "SATIM"}
                        </span>
                        <span className="kr-tabular font-medium text-slate-800">{tr.tradeDate}</span>
                        <span className="kr-tabular text-slate-600">
                          {isPrivacyMode ? PRIVACY_MASK : formatQty(tr.quantity)} adet ×{" "}
                          <MaskedAmount amount={tr.unitPrice} currency={tr.currency} />
                        </span>
                      </div>
                      <p className="kr-tabular text-[11px] text-slate-500">
                        Kur: {toDecimal(tr.fxAtTradeDate).toFixed(4)} •{" "}
                        {isBuy ? (
                          <>
                            Mühürlü Maliyet: <MaskedAmount amount={tr.costTry} currency="TRY" /> (
                            <MaskedAmount amount={tr.costUsdHistorical} currency="USD" />)
                          </>
                        ) : (
                          <>
                            Gerçekleşen K/Z:{" "}
                            <span
                              style={{
                                color:
                                  realized && realized.gte(0)
                                    ? "var(--positive-text)"
                                    : "var(--negative-text)",
                              }}
                              className="font-semibold"
                            >
                              <MaskedAmount amount={tr.realizedPnlTry ?? "0"} currency="TRY" />
                            </span>
                          </>
                        )}
                        {tr.note ? ` • ${tr.note}` : ""}
                      </p>
                    </div>
                    {onDeleteTrade ? (
                      <button
                        type="button"
                        onClick={() => onDeleteTrade(tr.id)}
                        aria-label={`${tr.tradeDate} işlemini sil`}
                        className="kr-btn-danger-soft kr-touch-btn text-[11px]"
                      >
                        Sil
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {onOpenChart && holding.assetClass !== "TL_CASH" ? (
              <button
                type="button"
                aria-label={`${holding.symbol} grafiğini aç`}
                data-testid={`holding-chart-${holding.id}`}
                onClick={() => onOpenChart(holding.symbol)}
                className="kr-btn-secondary kr-touch-btn"
              >
                Grafik
              </button>
            ) : null}
            {onEditHolding ? (
              <button
                type="button"
                onClick={onEditHolding}
                className="kr-btn-secondary kr-touch-btn"
              >
                Varlığı Düzenle
              </button>
            ) : null}
            {onMovePortfolio && safePortfolios.length > 1 ? (
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <span>{tr.customPortfolios.moveLabel}:</span>
                <select
                  aria-label={tr.customPortfolios.moveAria}
                  data-testid="detail-move-portfolio-select"
                  value={currentPortfolioId}
                  onChange={(e) => onMovePortfolio(e.target.value)}
                  className="input-field min-h-[48px] w-auto"
                >
                  {safePortfolios.map((pf) => (
                    <option key={pf.id} value={pf.id}>
                      {pf.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          {onDeleteHolding ? (
            <InlineConfirmButton
              label="Varlığı Sil"
              confirmLabel="Emin misin? Varlığı Sil"
              cancelLabel="Vazgeç"
              testId="holding-delete-btn"
              confirmTestId="holding-delete-confirm-btn"
              cancelTestId="holding-delete-cancel-btn"
              onConfirm={() => {
                onDeleteHolding();
                onClose();
              }}
            />
          ) : null}
        </div>
      </div>
    </RecordEditSheet>
  );
}
