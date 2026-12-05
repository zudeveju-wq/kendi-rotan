"use client";

import React, { useMemo, useState } from "react";
import type { MarketSyncInfo } from "@/components/dashboard/marketPriceSync";
import type {
  HoldingEditPatch,
  HoldingRecord,
  PortfolioTradeSubmitInput,
} from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import {
  ASSET_CLASS_LABELS,
  groupPortfolioHoldings,
  toDecimal,
  type AssetClass,
  type AssetHoldingInput,
  type PortfolioSortKey,
  type TradeSide,
} from "@/core/finance";
import { HoldingDetailSheet } from "./HoldingDetailSheet";
import { PortfolioCategoryGroup } from "./PortfolioCategoryGroup";
import { TradeEntrySheet } from "./TradeEntrySheet";
import { useHoldingsSparklines } from "./useHoldingsSparklines";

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
  onOpenChart?: (symbol: string) => void;
}

const SORT_OPTIONS: ReadonlyArray<{ value: PortfolioSortKey; label: string }> = [
  { value: "value_desc", label: "Güncel Değer (Azalan)" },
  { value: "pnl_pct_desc", label: "Getiri % (Azalan)" },
  { value: "cost_desc", label: "Maliyet (Azalan)" },
  { value: "symbol_asc", label: "Sembol (A-Z)" },
];

/**
 * Kategoriye gore gruplu portfoy ekrani:
 * yatay kategori filtre cipleri, siralama secici, satir ici SVG mini sparkline
 * ve varlik satirina tiklaninca WAC + Gerceklesen K/Z detay gorunumu.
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
  onOpenChart,
}: PortfolioManagerCardProps) {
  const [tradeSheetState, setTradeSheetState] = useState<{
    open: boolean;
    holdingId?: string;
    side: TradeSide;
  }>({ open: false, side: "buy" });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<AssetClass | "ALL">("ALL");
  const [sortBy, setSortBy] = useState<PortfolioSortKey>("value_desc");
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});

  const allGroups = useMemo(
    () => groupPortfolioHoldings(holdings, { sortBy, categoryFilter: "ALL" }),
    [holdings, sortBy],
  );

  const visibleGroups = useMemo(() => {
    if (categoryFilter === "ALL") return allGroups;
    const filtered = allGroups.filter((g) => g.assetClass === categoryFilter);
    return filtered.length > 0 ? filtered : allGroups;
  }, [allGroups, categoryFilter]);

  const openCount = useMemo(
    () => allGroups.reduce((acc, g) => acc + g.holdingCount, 0),
    [allGroups],
  );

  const visibleHoldings = useMemo(
    () => visibleGroups.flatMap((g) => g.holdings),
    [visibleGroups],
  );
  const sparklines = useHoldingsSparklines(visibleHoldings);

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
      const costTry = (
        input.currency === "USD" ? qtyDec.mul(priceDec).mul(fxDec) : qtyDec.mul(priceDec)
      ).toFixed(2);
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
            Portföy Varlıkları ({openCount})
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
                className="kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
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

      {openCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Kategori filtresi"
            className="scrollbar-none flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            <button
              type="button"
              data-testid="category-filter-ALL"
              aria-pressed={categoryFilter === "ALL"}
              onClick={() => setCategoryFilter("ALL")}
              className={`kr-touch-target shrink-0 min-h-[48px] rounded-md border px-3 text-xs font-semibold ${
                categoryFilter === "ALL"
                  ? "kr-chip-active"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              Tümü ({openCount})
            </button>
            {allGroups.map((g) => (
              <button
                key={g.assetClass}
                type="button"
                data-testid={`category-filter-${g.assetClass}`}
                aria-pressed={categoryFilter === g.assetClass}
                onClick={() => setCategoryFilter(g.assetClass)}
                className={`kr-touch-target shrink-0 min-h-[48px] rounded-md border px-3 text-xs font-semibold ${
                  categoryFilter === g.assetClass
                    ? "kr-chip-active"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                {g.label} ({g.holdingCount})
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span className="sr-only">Sıralama</span>
            <select
              data-testid="portfolio-sort-select"
              aria-label="Sıralama ölçütü"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as PortfolioSortKey)}
              className="min-h-[48px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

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

      {openCount === 0 ? (
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">Portföyünüzde henüz açık pozisyon yok.</p>
          <p className="text-xs text-slate-500">
            Sağ üstteki <strong>+ İşlem Ekle</strong> butonundan ilk alım işleminizi kaydedin.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleGroups.map((group) => (
            <PortfolioCategoryGroup
              key={group.assetClass}
              group={group}
              isExpanded={!collapsedMap[group.assetClass]}
              onToggle={() =>
                setCollapsedMap((prev) => ({
                  ...prev,
                  [group.assetClass]: !prev[group.assetClass],
                }))
              }
              sparklines={sparklines}
              onSelectDetail={setDetailId}
              onEdit={setEditingId}
              onDelete={onRemoveHolding}
              onOpenChart={onOpenChart}
            />
          ))}
        </div>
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
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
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
                    className="kr-touch-btn kr-tone-negative rounded border px-2.5 py-1 text-[11px] font-medium"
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
