"use client";

import React, { useState } from "react";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { suggestUnitPrice } from "@/components/dashboard/recordCost";
import type { HoldingEditPatch, HoldingRecord } from "@/components/dashboard/recordTypes";
import { PrivateNumberInput, RecordEditSheet, pickDraft } from "./recordUi";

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
  const [quantity, setQuantity] = useState(isPrivacyMode ? "" : holding.quantity);
  const [unitPrice, setUnitPrice] = useState(isPrivacyMode ? "" : unit);
  const [costTry, setCostTry] = useState(isPrivacyMode ? "" : holding.costTry);
  const [marketValueTry, setMarket] = useState(isPrivacyMode ? "" : holding.marketValueTry);
  const [fxAtTradeDate, setFx] = useState(isPrivacyMode ? "" : fx);
  const [error, setError] = useState<string | null>(null);

  const handleCostChange = (nextCost: string) => {
    setCostTry(nextCost);
    if (isPrivacyMode) return;
    try {
      setUnitPrice(suggestUnitPrice(nextCost, quantity, holding.currency, fxAtTradeDate));
    } catch {
      // Kullanıcı yazmayı tamamlarken mevcut birim fiyat korunur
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
        <PrivateNumberInput label="Adet" value={quantity} masked={isPrivacyMode} testId="holding-edit-qty" onChange={setQuantity} />
        <PrivateNumberInput label="Birim fiyat" value={unitPrice} masked={isPrivacyMode} testId="holding-edit-price" onChange={setUnitPrice} />
        <PrivateNumberInput label="Maliyet (TL)" value={costTry} masked={isPrivacyMode} testId="holding-edit-cost" onChange={handleCostChange} />
        <PrivateNumberInput label="Güncel değer (TL)" value={marketValueTry} masked={isPrivacyMode} testId="holding-edit-market" onChange={setMarket} />
        <PrivateNumberInput label="Alış USD/TRY kuru" value={fxAtTradeDate} masked={isPrivacyMode} testId="holding-edit-fx" onChange={setFx} />
        {error ? <p className="kr-alert-error sm:col-span-2">{error}</p> : null}
        <button type="submit" className="kr-btn-primary sm:col-span-2" data-testid="holding-edit-save">
          Kaydet
        </button>
      </form>
    </RecordEditSheet>
  );
}
