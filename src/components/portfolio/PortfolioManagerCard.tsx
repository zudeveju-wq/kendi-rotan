"use client";

import React, { useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import {
  ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  type AssetClass,
  type AssetHolding,
  type AssetHoldingInput,
} from "@/core/finance";

export interface PortfolioManagerCardProps {
  holdings: AssetHolding[];
  onAddHolding: (input: Omit<AssetHoldingInput, "id">) => void;
  onRemoveHolding: (id: string) => void;
}

/**
 * Tek elle kolayca varlik ekleme ve portfoy kalemlerini yonetme karti.
 */
export function PortfolioManagerCard({
  holdings,
  onAddHolding,
  onRemoveHolding,
}: PortfolioManagerCardProps) {
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [assetClass, setAssetClass] = useState<AssetClass>("BIST");
  const [quantity, setQuantity] = useState("100");
  const [costTry, setCostTry] = useState("25000");
  const [marketValueTry, setMarketValueTry] = useState("28000");
  const [error, setError] = useState<string | null>(null);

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
        currency: assetClass === "US_EQUITY" || assetClass === "EUROBOND" ? "USD" : "TRY",
        quantity,
        costTry,
        marketValueTry,
      });
      setSymbol("");
      setName("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Varlık & İşlem Ekle</h2>
        <p className="text-xs text-slate-500">
          Portföyünüzdeki hisseleri, fonları, nakit veya döviz varlıklarını ekleyin.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          Sembol
          <input
            type="text"
            placeholder="Örn: THYAO.IS, VOO, ALTIN"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Varlık Sınıfı
          <select
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value as AssetClass)}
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
            {holdings.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-3"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {h.symbol}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({ASSET_CLASS_LABELS[h.assetClass]})
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    Değer: <MaskedAmount amount={h.marketValueTry} currency="TRY" /> • Maliyet:{" "}
                    <MaskedAmount amount={h.costTry} currency="TRY" />
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveHolding(h.id)}
                  className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100"
                >
                  Sil
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
