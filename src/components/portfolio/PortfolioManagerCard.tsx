"use client";

import React, { useMemo, useState } from "react";
import type { MarketSyncInfo } from "@/components/dashboard/marketPriceSync";
import type {
  HoldingEditPatch,
  HoldingRecord,
  PortfolioTradeSubmitInput,
} from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { RecordActions } from "@/components/records/recordUi";
import {
  ASSET_CLASS_LABELS,
  isBefasStateContributionFund,
  toDecimal,
  type AssetHoldingInput,
  type TradeSide,
} from "@/core/finance";
import { HoldingDetailSheet } from "./HoldingDetailSheet";
import { TradeEntrySheet } from "./TradeEntrySheet";

export interface PortfolioManagerCardProps {
  holdings: HoldingRecord[];
  usdTryRate: string;
  marketSyncInfo?: MarketSyncInfo;
  onRefreshMarketPrices?: () => void;
  onAddHolding?: (input: Omit<AssetHoldingInput, "id">) => void;
  onRecordTrade?: (input: PortfolioTradeSubmitInput) => void;
  onDeleteTrade?: (holdingId: string, tradeId: string) => void;
  onRemoveHolding: (id: string) => void;
  onUpdateHolding: (id: string, patch: HoldingEditPatch) => void;
}

function formatQty(raw: string): string {
  try {
    return toDecimal(raw).toDecimalPlaces(4).toString();
  } catch {
    return raw;
  }
}

/**
 * Temiz portfoy ekrani: en ustte varliklar ve ozet, sag ustte "+ Islem Ekle" paneli,
 * varlik satirina tiklaninca detay gorunumu (WAC + Gerceklesen K/Z + islem gecmisi).
 */
export function PortfolioManagerCard({
  holdings,
  usdTryRate,
  marketSyncInfo,
  onRefreshMarketPrices,
  onAddHolding,
  onRecordTrade,
  onDeleteTrade,
  onRemoveHolding,
  onUpdateHolding,
}: PortfolioManagerCardProps) {
  const [tradeSheetState, setTradeSheetState] = useState<{
    open: boolean;
    holdingId?: string;
    side: TradeSide;
  }>({ open: false, side: "buy" });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const openHoldings = useMemo(
    () =>
      holdings.filter((item) => {
        try {
          return toDecimal(item.quantity).gt(0);
        } catch {
          return false;
        }
      }),
    [holdings],
  );

  const closedHoldings = useMemo(
    () =>
      holdings.filter((item) => {
        try {
          return toDecimal(item.quantity).lte(0);
        } catch {
          return false;
        }
      }),
    [holdings],
  );

  const detailHolding = holdings.find((item) => item.id === detailId) ?? null;
  const editingHolding = holdings.find((item) => item.id === editingId) ?? null;
  const presetTradeHolding = tradeSheetState.holdingId
    ? holdings.find((item) => item.id === tradeSheetState.holdingId) ?? null
    : null;

  const handleTradeSubmit = (input: PortfolioTradeSubmitInput) => {
    setActionError(null);
    if (onRecordTrade) {
      onRecordTrade(input);
      return;
    }
    if (onAddHolding && input.side === "buy") {
      const qtyDec = toDecimal(input.quantity);
      const priceDec = toDecimal(input.unitPrice);
      const fxDec = toDecimal(input.fxAtTradeDate);
      const costTry = (input.currency === "USD" ? qtyDec.mul(priceDec).mul(fxDec) : qtyDec.mul(priceDec)).toFixed(2);
      onAddHolding({
        symbol: input.symbol,
        name: input.name || input.symbol,
        assetClass: input.assetClass,
        subType: input.subType,
        currency: input.currency,
        quantity: input.quantity,
        costTry,
        marketValueTry: costTry,
      });
    }
  };

  const handleDeleteTrade = (holdingId: string, tradeId: string) => {
    setActionError(null);
    try {
      onDeleteTrade?.(holdingId, tradeId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "İşlem silinemedi.");
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Portföy Varlıkları ({openHoldings.length})
          </h2>
          <p className="text-xs text-slate-500">
            Detay ve işlem geçmişi için bir varlık satırına tıklayın. Maliyetler WAC ile hesaplanır.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefreshMarketPrices ? (
            <>
              <span
                data-testid="market-sync-status"
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600"
              >
                {marketSyncInfo?.loading
                  ? "Güncelleniyor..."
                  : (marketSyncInfo?.statusMessage ?? "15 dk gecikmeli önbellek")}
              </span>
              <button
                type="button"
                data-testid="refresh-market-prices-button"
                disabled={Boolean(marketSyncInfo?.loading)}
                onClick={onRefreshMarketPrices}
                className="kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {marketSyncInfo?.loading ? "Güncelleniyor..." : "Fiyatları Güncelle"}
              </button>
            </>
          ) : null}

          <button
            type="button"
            data-testid="open-trade-entry-button"
            onClick={() => setTradeSheetState({ open: true, side: "buy" })}
            className="kr-btn-primary kr-touch-btn"
          >
            + İşlem Ekle
          </button>
        </div>
      </div>

      {actionError ? <p className="kr-alert-error">{actionError}</p> : null}

      {tradeSheetState.open ? (
        <TradeEntrySheet
          holdings={holdings}
          usdTryRate={usdTryRate}
          presetHolding={presetTradeHolding}
          initialSide={tradeSheetState.side}
          onClose={() => setTradeSheetState({ open: false, side: "buy" })}
          onSubmitTrade={handleTradeSubmit}
        />
      ) : null}

      {openHoldings.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">Portföyünüzde henüz açık pozisyon yok.</p>
          <p className="text-xs text-slate-500">
            Sağ üstteki <strong>+ İşlem Ekle</strong> butonundan ilk alım işleminizi kaydedin.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {openHoldings.map((h) => {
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
                  onClick={() => setDetailId(h.id)}
                  className="min-w-0 min-h-[48px] flex-1 w-full text-left border-0 bg-transparent p-0 focus:outline-none"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900">{h.symbol}</span>
                        <span className="text-xs font-normal text-slate-500">
                          ({ASSET_CLASS_LABELS[h.assetClass]})
                        </span>
                        <span className="kr-tabular rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {formatQty(h.quantity)} adet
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

                    <div className="flex shrink-0 flex-col items-end gap-1 text-right">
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
                </button>

                <RecordActions
                  editLabel={`${h.symbol} kaydını düzenle`}
                  deleteLabel={`${h.symbol} kaydını sil`}
                  editTestId={`holding-edit-${h.id}`}
                  deleteTestId={`holding-delete-${h.id}`}
                  onEdit={() => setEditingId(h.id)}
                  onDelete={() => onRemoveHolding(h.id)}
                />
              </li>
            );
          })}
        </ul>
      )}

      {closedHoldings.length > 0 ? (
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <h3 className="text-xs font-semibold uppercase text-slate-500">
            Kapanmış Pozisyonlar ({closedHoldings.length})
          </h3>
          <ul className="space-y-1.5">
            {closedHoldings.map((h) => {
              const realizedDec = toDecimal(h.realizedPnlTry ?? "0");
              return (
                <li
                  key={h.id}
                  data-testid={`holding-row-${h.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    data-testid={`holding-detail-trigger-${h.id}`}
                    onClick={() => setDetailId(h.id)}
                    className="min-w-0 min-h-[48px] flex-1 w-full text-left border-0 bg-transparent p-0 focus:outline-none"
                  >
                    <span className="font-semibold text-slate-700">{h.symbol}</span>{" "}
                    <span className="text-slate-500">({ASSET_CLASS_LABELS[h.assetClass]})</span> •{" "}
                    <span className="kr-tabular text-slate-600">
                      Gerçekleşen K/Z:{" "}
                      <strong
                        style={{
                          color: realizedDec.gte(0) ? "var(--positive)" : "var(--negative)",
                        }}
                      >
                        <MaskedAmount amount={realizedDec.toFixed(2)} currency="TRY" />
                      </strong>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveHolding(h.id)}
                    className="kr-touch-btn rounded border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                  >
                    Sil
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {detailHolding ? (
        <HoldingDetailSheet
          holding={detailHolding}
          usdTryRate={usdTryRate}
          onClose={() => setDetailId(null)}
          onAddTrade={(side) => {
            const targetId = detailHolding.id;
            setDetailId(null);
            setTradeSheetState({ open: true, holdingId: targetId, side });
          }}
          onEditHolding={() => {
            const targetId = detailHolding.id;
            setDetailId(null);
            setEditingId(targetId);
          }}
          onDeleteHolding={() => onRemoveHolding(detailHolding.id)}
          onDeleteTrade={
            onDeleteTrade ? (tradeId) => handleDeleteTrade(detailHolding.id, tradeId) : undefined
          }
        />
      ) : null}

      {editingHolding ? (
        <HoldingEditSheet
          holding={editingHolding}
          usdTryRate={usdTryRate}
          onClose={() => setEditingId(null)}
          onSave={(patch) => onUpdateHolding(editingHolding.id, patch)}
        />
      ) : null}
    </section>
  );
}
