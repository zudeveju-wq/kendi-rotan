"use client";

import React, { useMemo, useState } from "react";
import type { PortfolioTradeEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK, toDecimal, type PortfolioTradeRecord } from "@/core/finance";
import { formatTrRate } from "./portfolioPresentation";
import { TradeRowEditPanel } from "./TradeRowEditPanel";

const DEFAULT_VISIBLE_TRADES = 5;

export interface HoldingTradeHistorySectionProps {
  trades: readonly PortfolioTradeRecord[];
  formatQty: (raw: string) => string;
  tradePortfolioNames?: Record<string, string>;
  onUpdateTrade?: (tradeId: string, patch: PortfolioTradeEditPatch) => void;
  onDeleteTrade?: (tradeId: string) => void;
}

/**
 * Kompakt işlem geçmişi: varsayılan son 5 işlem gösterilir;
 * Düzenle / Sil aksiyonları satıra dokunulunca açılır.
 */
export function HoldingTradeHistorySection({
  trades,
  formatQty,
  tradePortfolioNames,
  onUpdateTrade,
  onDeleteTrade,
}: HoldingTradeHistorySectionProps) {
  const { isPrivacyMode } = usePrivacy();
  const [expandedTradeId, setExpandedTradeId] = useState<string | null>(null);
  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const reversedTrades = useMemo(() => [...trades].reverse(), [trades]);
  const visibleTrades = showAll
    ? reversedTrades
    : reversedTrades.slice(0, DEFAULT_VISIBLE_TRADES);
  const hasMore = reversedTrades.length > DEFAULT_VISIBLE_TRADES;

  const toggleRow = (tradeId: string) => {
    setExpandedTradeId((prev) => {
      const next = prev === tradeId ? null : tradeId;
      if (next !== editingTradeId) setEditingTradeId(null);
      return next;
    });
  };

  return (
    <div className="space-y-2 border-t border-slate-200 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          İşlem Geçmişi ({trades.length})
        </h4>
        <span className="text-[11px] text-slate-500">Yöntem: WAC</span>
      </div>

      {trades.length === 0 ? (
        <p className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Bu varlık işlem öncesi dönemden aktarıldı. Yeni alım veya satım eklediğinizde mevcut açık
          pozisyon otomatik olarak açılış lotu kabul edilip WAC hesabına dahil edilir.
        </p>
      ) : (
        <>
          <ul className="space-y-1.5" data-testid="detail-trade-list">
            {visibleTrades.map((trade) => {
              const isBuy = trade.side === "buy";
              const isExpanded = expandedTradeId === trade.id;
              const isEditing = editingTradeId === trade.id;
              const realized = trade.realizedPnlTry ? toDecimal(trade.realizedPnlTry) : null;
              const canAct = Boolean(onUpdateTrade || onDeleteTrade);

              return (
                <li
                  key={trade.id}
                  data-testid={`trade-row-${trade.id}`}
                  className="rounded-md border border-slate-200 bg-white text-xs overflow-hidden"
                >
                  <button
                    type="button"
                    data-testid={`trade-row-toggle-${trade.id}`}
                    aria-expanded={canAct ? isExpanded : undefined}
                    onClick={() => {
                      if (canAct) toggleRow(trade.id);
                    }}
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-slate-50 min-h-[44px]"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            isBuy ? "kr-tone-positive" : "kr-tone-negative"
                          }`}
                        >
                          {isBuy ? "ALIM" : "SATIM"}
                        </span>
                        <span className="kr-tabular font-medium text-slate-800">
                          {trade.tradeDate}
                        </span>
                        <span className="kr-tabular text-slate-600">
                          {isPrivacyMode ? PRIVACY_MASK : formatQty(trade.quantity)} ×{" "}
                          <MaskedUnitPrice amount={trade.unitPrice} currency={trade.currency} />
                        </span>
                        {tradePortfolioNames?.[trade.id] ? (
                          <span
                            data-testid={`trade-portfolio-badge-${trade.id}`}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                          >
                            {tradePortfolioNames[trade.id]}
                          </span>
                        ) : null}
                      </div>
                      <p className="kr-tabular truncate text-[11px] text-slate-500">
                        {isBuy ? (
                          <>
                            Maliyet: <MaskedAmount amount={trade.costTry} currency="TRY" />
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
                        {trade.note ? ` · ${trade.note}` : ""}
                      </p>
                    </div>
                    {canAct ? (
                      <span aria-hidden="true" className="shrink-0 text-[11px] text-slate-400">
                        {isExpanded ? "▴" : "▾"}
                      </span>
                    ) : null}
                  </button>

                  {isExpanded && canAct ? (
                    <div
                      data-testid={`trade-row-actions-${trade.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-2.5 py-2"
                    >
                      <span className="kr-tabular text-[11px] text-slate-500">
                        Kur: {isPrivacyMode ? PRIVACY_MASK : formatTrRate(trade.fxAtTradeDate)}
                        {isBuy ? (
                          <>
                            {" "}
                            · <MaskedAmount amount={trade.costUsdHistorical} currency="USD" />
                          </>
                        ) : null}
                      </span>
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
                            data-testid={`trade-delete-btn-${trade.id}`}
                            onClick={() => {
                              if (isEditing) setEditingTradeId(null);
                              setExpandedTradeId(null);
                              onDeleteTrade(trade.id);
                            }}
                            aria-label={`${trade.tradeDate} işlemini sil`}
                            className="kr-btn-danger-soft kr-touch-btn text-[11px]"
                          >
                            Sil
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {isEditing && onUpdateTrade ? (
                    <div className="px-2.5 pb-2.5">
                      <TradeRowEditPanel
                        trade={trade}
                        onCancel={() => setEditingTradeId(null)}
                        onSave={(patch) => onUpdateTrade(trade.id, patch)}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {hasMore ? (
            <button
              type="button"
              data-testid="detail-trades-show-all"
              onClick={() => setShowAll((prev) => !prev)}
              className="kr-btn-secondary kr-touch-btn w-full text-xs"
            >
              {showAll
                ? "Son 5 İşlemi Göster"
                : `Tüm İşlemleri Göster (${reversedTrades.length})`}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
