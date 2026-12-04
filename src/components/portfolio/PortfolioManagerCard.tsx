"use client";

import React, { useState } from "react";
import type { MarketSyncInfo } from "@/components/dashboard/marketPriceSync";
import type { HoldingEditPatch, HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { RecordActions } from "@/components/records/recordUi";
import {
  ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  toDecimal,
  type AssetClass,
  type AssetHoldingInput,
  type AssetSubType,
} from "@/core/finance";
import { SymbolAutocomplete, type SymbolSuggestionItem } from "./SymbolAutocomplete";

export interface PortfolioManagerCardProps {
  holdings: HoldingRecord[];
  usdTryRate: string;
  marketSyncInfo?: MarketSyncInfo;
  onRefreshMarketPrices?: () => void;
  onAddHolding: (input: Omit<AssetHoldingInput, "id">) => void;
  onRemoveHolding: (id: string) => void;
  onUpdateHolding: (id: string, patch: HoldingEditPatch) => void;
}

/**
 * Tek elle kolayca varlik ekleme ve portfoy kalemlerini yonetme karti.
 */
export function PortfolioManagerCard({
  holdings,
  usdTryRate,
  marketSyncInfo,
  onRefreshMarketPrices,
  onAddHolding,
  onRemoveHolding,
  onUpdateHolding,
}: PortfolioManagerCardProps) {
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [assetClass, setAssetClass] = useState<AssetClass>("BIST");
  const [subType, setSubType] = useState<AssetSubType | undefined>(undefined);
  const [quantity, setQuantity] = useState("100");
  const [costTry, setCostTry] = useState("25000");
  const [marketValueTry, setMarketValueTry] = useState("28000");
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = holdings.find((item) => item.id === editingId) ?? null;

  const handleSelectSuggestion = (item: SymbolSuggestionItem) => {
    setSymbol(item.symbol);
    setName(item.name);
    setAssetClass(item.assetClass);
    setSubType(item.subType);

    if (item.lastPrice) {
      try {
        const priceDec = toDecimal(item.lastPrice);
        const qtyDec = toDecimal(quantity || "0");
        if (priceDec.gt(0) && qtyDec.gt(0)) {
          let totalTry = qtyDec.mul(priceDec);
          if (item.currency === "USD") {
            const fxDec = toDecimal(usdTryRate || "0");
            if (fxDec.gt(0)) {
              totalTry = totalTry.mul(fxDec);
            }
          }
          setMarketValueTry(totalTry.toDecimalPlaces(2).toFixed(2));
        }
      } catch {
        // Gecersiz miktar veya kur durumunda mevcut tutar korunur
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const cleanSymbol = symbol.trim().toUpperCase();
      if (!cleanSymbol) {
        setError("Sembol veya varlık kısa adı zorunludur (örn. THYAO.IS).");
        return;
      }
      onAddHolding({
        symbol: cleanSymbol,
        name: name.trim() || cleanSymbol,
        assetClass,
        ...(assetClass === "FUND" ? { subType: subType ?? "MENKUL_KIYMET" } : {}),
        currency:
          assetClass === "US_EQUITY" || assetClass === "EUROBOND" || assetClass === "CRYPTO"
            ? "USD"
            : "TRY",
        quantity,
        costTry,
        marketValueTry,
      });
      setSymbol("");
      setName("");
      setSubType(undefined);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Varlık & İşlem Ekle</h2>
          <p className="text-xs text-slate-500">
            Portföyünüzdeki hisseleri, fonları, nakit veya döviz varlıklarını ekleyin.
          </p>
        </div>
        {onRefreshMarketPrices ? (
          <div className="flex flex-wrap items-center gap-2">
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
              className="kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {marketSyncInfo?.loading ? "Güncelleniyor..." : "Fiyatları Güncelle"}
            </button>
          </div>
        ) : null}
      </div>

      <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
        <div className="block text-xs text-slate-600">
          <span>Sembol</span>
          <SymbolAutocomplete
            value={symbol}
            onChange={setSymbol}
            onSelect={handleSelectSuggestion}
            placeholder="Örn: THYAO.IS, VOO, ALTIN, AFT"
          />
        </div>

        <label className="block text-xs text-slate-600">
          Varlık Sınıfı
          <select
            value={assetClass}
            onChange={(e) => {
              setAssetClass(e.target.value as AssetClass);
              setSubType(undefined);
            }}
            className="input-field mt-1"
          >
            {ASSET_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {ASSET_CLASS_LABELS[cls]}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Açıklama (İsteğe bağlı)
          <input
            type="text"
            placeholder="Örn: Türk Hava Yolları"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Adet / Miktar
          <input
            type="text"
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Toplam Maliyet (TL)
          <input
            type="text"
            inputMode="decimal"
            value={costTry}
            onChange={(e) => setCostTry(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Güncel Değer (TL)
          <input
            type="text"
            inputMode="decimal"
            value={marketValueTry}
            onChange={(e) => setMarketValueTry(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        <div className="sm:grid-cols-2 flex items-center gap-2 pt-2">
          <button type="submit" className="kr-btn-primary">
            Portföye Ekle
          </button>
          <span className="text-[11px] text-slate-500">TEFAS/BEFAS: fonfiyat.com.tr</span>
        </div>
      </form>

      {error ? <p className="kr-alert-error">{error}</p> : null}

      <div className="space-y-2 border-t border-slate-200 pt-3">
        <h3 className="text-xs font-semibold uppercase text-slate-500">
          Mevcut Varlıklar ({holdings.length})
        </h3>
        {holdings.length === 0 ? (
          <p className="text-sm text-slate-500">Henüz varlık eklenmedi.</p>
        ) : (
          <ul className="space-y-2">
            {holdings.map((h) => {
              const marketDec = toDecimal(h.marketValueTry);
              const costDec = toDecimal(h.costTry);
              const pnlDec = marketDec.minus(costDec);
              const pnlPctDec = costDec.gt(0)
                ? pnlDec.div(costDec).times(100)
                : toDecimal("0");
              const isPositivePnl = pnlDec.gte(0);
              return (
              <li
                key={h.id}
                data-testid={`holding-row-${h.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {h.symbol}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({ASSET_CLASS_LABELS[h.assetClass]})
                    </span>
                  </p>
                  <p className="kr-tabular text-xs text-slate-600">
                    Değer: <MaskedAmount amount={h.marketValueTry} currency="TRY" className="kr-tabular" /> • Maliyet:{" "}
                    <MaskedAmount amount={h.costTry} currency="TRY" className="kr-tabular" /> • Kâr/Zarar:{" "}
                    <span
                      data-testid={`holding-pnl-${h.id}`}
                      className="kr-tabular inline-block rounded border border-slate-200 bg-white px-1.5 py-0.5 font-semibold"
                      style={{ color: isPositivePnl ? "var(--positive)" : "var(--negative)" }}
                    >
                      <MaskedAmount amount={pnlDec.toFixed(2)} currency="TRY" /> (
                      <MaskedMetric value={pnlPctDec.toFixed(2)} isPercentage maskWhenPrivate={false} />)
                    </span>
                  </p>
                </div>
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
      </div>
      {editing ? (
        <HoldingEditSheet
          holding={editing}
          usdTryRate={usdTryRate}
          onClose={() => setEditingId(null)}
          onSave={(patch) => onUpdateHolding(editing.id, patch)}
        />
      ) : null}
    </section>
  );
}
