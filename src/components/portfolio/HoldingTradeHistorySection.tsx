"use client";

import React, { useState } from "react";
import type { PortfolioTradeEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK, toDecimal, type PortfolioTradeRecord } from "@/core/finance";
import { TradeRowEditPanel } from "./TradeRowEditPanel";

export interface HoldingTradeHistorySectionProps {
  trades: readonly PortfolioTradeRecord[];
  formatQty: (raw: string) => string;
  onUpdateTrade?: (tradeId: string, patch: PortfolioTradeEditPatch) => void;
  onDeleteTrade?: (tradeId: string) => void;
  onRefreshHistoricalFx?: () => Promise<unknown> | void;
  refreshingHistoricalFx?: boolean;
}

export function HoldingTradeHistorySection({
  trades,
  formatQty,
  onUpdateTrade,
  onDeleteTrade,
  onRefreshHistoricalFx,
  refreshingHistoricalFx = false,
}: HoldingTradeHistorySectionProps) {
  const { isPrivacyMode } = usePrivacy();
  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);
  const [localRefreshingFx, setLocalRefreshingFx] = useState(false);
  const isRefreshingFx = refreshingHistoricalFx || localRefreshingFx;

  const handleRefreshHistoricalFx = () => {
    if (!onRefreshHistoricalFx || isRefreshingFx || trades.length === 0) return;
    setLocalRefreshingFx(true);
    void Promise.resolve(onRefreshHistoricalFx()).finally(() => {
      setLocalRefreshingFx(false);
    });
  };

  return (
    <div className="space-y-2 border-t border-slate-200 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-xs font-semibold uppercase text-slate-500">
            İşlem Geçmişi ({trades.length})
          </h4>
          <span className="text-[11px] text-slate-500">Yöntem: Ağırlıklı Ortalama (WAC)</span>
        </div>
        {onRefreshHistoricalFx && trades.length > 0 ? (
          <button
            type="button"
            data-testid="holding-refresh-historical-fx-btn"
            aria-busy={isRefreshingFx}
            disabled={isRefreshingFx}
            onClick={handleRefreshHistoricalFx}
            className="kr-btn-secondary kr-touch-btn text-[11px] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRefreshingFx ? "Kurlar Güncelleniyor..." : "Kurları Tarihten Güncelle"}
          </button>
        ) : null}
      </div>

      {trades.length === 0 ? (
        <p className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Bu varlık işlem öncesi dönemden aktarıldı. Yeni alım veya satım eklediğinizde mevcut açık
          pozisyon otomatik olarak açılış lotu kabul edilip WAC hesabına dahil edilir.
        </p>
      ) : (
        <ul className="space-y-2" data-testid="detail-trade-list">
          {[...trades].reverse().map((trade) => {
            const isBuy = trade.side === "buy";
            const isEditing = editingTradeId === trade.id;
            const realized = trade.realizedPnlTry ? toDecimal(trade.realizedPnlTry) : null;
            return (
              <li
                key={trade.id}
                data-testid={`trade-row-${trade.id}`}
                className="rounded-md border border-slate-200 bg-white p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-semibold ${
                          isBuy ? "kr-tone-positive" : "kr-tone-negative"
                        }`}
                      >
                        {isBuy ? "ALIM" : "SATIM"}
                      </span>
                      <span className="kr-tabular font-medium text-slate-800">{trade.tradeDate}</span>
                      <span className="kr-tabular text-slate-600">
                        {isPrivacyMode ? PRIVACY_MASK : formatQty(trade.quantity)} adet ×{" "}
                        <MaskedUnitPrice amount={trade.unitPrice} currency={trade.currency} />
                      </span>
                    </div>
                    <p className="kr-tabular text-[11px] text-slate-500">
                      Kur: {toDecimal(trade.fxAtTradeDate).toFixed(4)} •{" "}
                      {isBuy ? (
                        <>
                          Mühürlü Maliyet: <MaskedAmount amount={trade.costTry} currency="TRY" /> (
                          <MaskedAmount amount={trade.costUsdHistorical} currency="USD" />)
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
                            <MaskedAmount amount={trade.realizedPnlTry ?? "0"} currency="TRY" />
                          </span>
                        </>
                      )}
                      {trade.note ? ` • ${trade.note}` : ""}
                    </p>
                  </div>
                  {onUpdateTrade || onDeleteTrade ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onUpdateTrade ? (
                        <button
                          type="button"
                          onClick={() => setEditingTradeId(isEditing ? null : trade.id)}
                          data-testid={`trade-edit-btn-${trade.id}`}
                          aria-label={`${trade.tradeDate} işlemini düzenle`}
                          aria-expanded={isEditing}
                          className="kr-btn-secondary kr-touch-btn text-[11px]"
                        >
                          {isEditing ? "Kapat" : "Düzenle"}
                        </button>
                      ) : null}
                      {onDeleteTrade ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) setEditingTradeId(null);
                            onDeleteTrade(trade.id);
                          }}
                          aria-label={`${trade.tradeDate} işlemini sil`}
                          className="kr-btn-danger-soft kr-touch-btn text-[11px]"
                        >
                          Sil
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {isEditing && onUpdateTrade ? (
                  <TradeRowEditPanel
                    trade={trade}
                    onCancel={() => setEditingTradeId(null)}
                    onSave={(patch) => onUpdateTrade(trade.id, patch)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
