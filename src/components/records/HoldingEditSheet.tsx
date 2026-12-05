"use client";

import React, { useState } from "react";
import Decimal from "decimal.js";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { suggestUnitPrice } from "@/components/dashboard/recordCost";
import type { HoldingEditPatch, HoldingRecord } from "@/components/dashboard/recordTypes";
import { PrivateNumberInput, RecordEditSheet, pickDraft } from "./recordUi";
import { toDecimal } from "@/core/finance";

function parsePositiveDraft(raw: string): Decimal | null {
  const trimmed = raw.trim();
  if (!trimmed || (trimmed.includes(",") && trimmed.includes(".")) || /nan|infinity/i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = toDecimal(trimmed.replace(",", "."));
    return parsed.isFinite() && parsed.gt(0) ? parsed : null;
  } catch {
    return null;
  }
}

function computeLiveCostTry(
  nextQty: string,
  nextUnitPrice: string,
  nextFx: string,
  currency: HoldingRecord["currency"],
): string | null {
  const qtyDec = parsePositiveDraft(nextQty);
  const unitDec = parsePositiveDraft(nextUnitPrice);
  if (!qtyDec || !unitDec) {
    return null;
  }
  let totalDec: Decimal;
  if (currency === "USD") {
    const fxDec = parsePositiveDraft(nextFx);
    if (!fxDec) {
      return null;
    }
    totalDec = qtyDec.mul(unitDec).mul(fxDec);
  } else {
    totalDec = qtyDec.mul(unitDec);
  }
  if (!totalDec.isFinite() || totalDec.lte(0)) {
    return null;
  }
  return totalDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function trimTrailingZeros(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes(".")) {
    return trimmed;
  }
  try {
    return toDecimal(trimmed).toString();
  } catch {
    return trimmed.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
  }
}

export function HoldingEditSheet({
  holding,
  usdTryRate,
  onClose,
  onSave,
}: {
  holding: HoldingRecord;
  usdTryRate: string;
  onClose: () => void;
  onSave: (patch: HoldingEditPatch) => void;
}) {
  const { isPrivacyMode } = usePrivacy();
  const fx = holding.fxAtTradeDate ?? usdTryRate;
  const unit =
    holding.unitPrice ??
    suggestUnitPrice(holding.costTry, holding.quantity, holding.currency, fx);
  const [symbol, setSymbol] = useState(holding.symbol);
  const [name, setName] = useState(holding.name);
  const [tradeDate, setTradeDate] = useState(holding.tradeDate ?? "2026-01-15");
  const [quantity, setQuantity] = useState(isPrivacyMode ? "" : trimTrailingZeros(holding.quantity));
  const [unitPrice, setUnitPrice] = useState(isPrivacyMode ? "" : trimTrailingZeros(unit));
  const [costTry, setCostTry] = useState(isPrivacyMode ? "" : holding.costTry);
  const [marketValueTry, setMarket] = useState(isPrivacyMode ? "" : holding.marketValueTry);
  const [fxAtTradeDate, setFx] = useState(isPrivacyMode ? "" : trimTrailingZeros(fx));
  const [error, setError] = useState<string | null>(null);

  const handleCostChange = (nextCost: string) => {
    setCostTry(nextCost);
    if (isPrivacyMode) return;
    try {
      setUnitPrice(trimTrailingZeros(suggestUnitPrice(nextCost, quantity, holding.currency, fxAtTradeDate)));
    } catch {
      // Kullanıcı yazmayı tamamlarken mevcut birim fiyat korunur
    }
  };

  const handleQuantityChange = (nextQuantity: string) => {
    setQuantity(nextQuantity);
    if (isPrivacyMode) return;
    const nextCost = computeLiveCostTry(nextQuantity, unitPrice, fxAtTradeDate, holding.currency);
    if (nextCost) {
      setCostTry(nextCost);
    }
  };

  const handleUnitPriceChange = (nextUnitPrice: string) => {
    setUnitPrice(nextUnitPrice);
    if (isPrivacyMode) return;
    const nextCost = computeLiveCostTry(quantity, nextUnitPrice, fxAtTradeDate, holding.currency);
    if (nextCost) {
      setCostTry(nextCost);
    }
  };

  const handleFxChange = (nextFx: string) => {
    setFx(nextFx);
    if (isPrivacyMode) return;
    const nextCost = computeLiveCostTry(quantity, unitPrice, nextFx, holding.currency);
    if (nextCost) {
      setCostTry(nextCost);
    }
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      onSave({
        symbol,
        name,
        tradeDate,
        quantity: pickDraft(quantity, holding.quantity, isPrivacyMode),
        unitPrice: pickDraft(unitPrice, unit, isPrivacyMode),
        costTry: pickDraft(costTry, holding.costTry, isPrivacyMode),
        marketValueTry: pickDraft(marketValueTry, holding.marketValueTry, isPrivacyMode),
        fxAtTradeDate: pickDraft(fxAtTradeDate, fx, isPrivacyMode),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt güncellenemedi.");
    }
  };

  return (
    <RecordEditSheet title="Varlık kaydını düzenle" testId="holding-edit-sheet" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          Sembol
          <input className="input-field mt-1 w-full" value={symbol} onChange={(event) => setSymbol(event.target.value)} />
        </label>
        <label className="block text-xs text-slate-600">
          Ad
          <input className="input-field mt-1 w-full" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="block text-xs text-slate-600">
          Alış tarihi
          <input className="input-field kr-tabular mt-1 w-full" type="date" value={tradeDate} onChange={(event) => setTradeDate(event.target.value)} data-testid="holding-edit-date" />
        </label>
        <PrivateNumberInput label="Adet" value={quantity} masked={isPrivacyMode} testId="holding-edit-qty" onChange={handleQuantityChange} />
        <PrivateNumberInput label={`Birim fiyat (${holding.currency})`} value={unitPrice} masked={isPrivacyMode} testId="holding-edit-price" onChange={handleUnitPriceChange} />
        <PrivateNumberInput label="Maliyet (TL)" value={costTry} masked={isPrivacyMode} testId="holding-edit-cost" onChange={handleCostChange} />
        <div>
          <PrivateNumberInput label="Güncel değer (TL)" value={marketValueTry} masked={isPrivacyMode} testId="holding-edit-market" onChange={setMarket} />
          {holding.assetClass !== "TL_CASH" ? (
            <p className="mt-1 text-[11px] text-slate-500">
              {!isPrivacyMode && holding.priceSource
                ? `Canlı fiyattan otomatik güncellenir (Kaynak: ${holding.priceSource})`
                : "Canlı fiyattan otomatik güncellenir"}
            </p>
          ) : null}
        </div>
        <PrivateNumberInput label="Alış USD/TRY kuru" value={fxAtTradeDate} masked={isPrivacyMode} testId="holding-edit-fx" onChange={handleFxChange} />
        {error ? <p className="kr-alert-error sm:col-span-2">{error}</p> : null}
        <div className="sm:col-span-2 flex justify-end pt-1">
          <button type="submit" className="kr-btn-primary" data-testid="holding-edit-save">
            Kaydet
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}
