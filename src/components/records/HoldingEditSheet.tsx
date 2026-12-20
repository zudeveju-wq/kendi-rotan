"use client";

import React, { useRef, useState } from "react";
import Decimal from "decimal.js";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { suggestUnitPrice } from "@/components/dashboard/recordCost";
import { canonicalLocaleDecimal, parseLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import type { HoldingEditPatch, HoldingRecord } from "@/components/dashboard/recordTypes";
import { toDecimal } from "@/core/finance";
import {
  FX_KEEP_NOTE,
  FX_LOADING_LABEL,
  UNIT_COST_GAP_NOTE,
  fetchTradeDateFx,
  isUnitCostFarFromMarket,
  liveUnitPrice,
} from "./holdingEditFx";
import { PrivateNumberInput, RecordEditSheet, pickDraft } from "./recordUi";

function parsePositiveDraft(raw: string): Decimal | null {
  const parsed = parseLocaleDecimal(raw);
  return parsed && parsed.isFinite() && parsed.gt(0) ? parsed : null;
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
    return toDecimal(trimmed)
      .toFixed()
      .replace(/(\.\d*?[1-9])0+$/, "$1")
      .replace(/\.0+$/, "");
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
  const singleTradeUnit =
    Array.isArray(holding.trades) && holding.trades.length === 1
      ? holding.trades[0]?.unitPrice
      : undefined;
  const unit =
    holding.unitPrice ??
    singleTradeUnit ??
    suggestUnitPrice(holding.costTry, holding.quantity, holding.currency, fx);
  const [symbol, setSymbol] = useState(holding.symbol);
  const [name, setName] = useState(holding.name);
  const [currency, setCurrency] = useState<HoldingRecord["currency"]>(
    holding.currency === "USD" ? "USD" : "TRY",
  );
  const [tradeDate, setTradeDate] = useState(holding.tradeDate ?? "2026-01-15");
  const [quantity, setQuantity] = useState(isPrivacyMode ? "" : trimTrailingZeros(holding.quantity));
  const [unitPrice, setUnitPrice] = useState(isPrivacyMode ? "" : trimTrailingZeros(unit));
  const [costTry, setCostTry] = useState(isPrivacyMode ? "" : holding.costTry);
  const [marketValueTry, setMarket] = useState(isPrivacyMode ? "" : holding.marketValueTry);
  const [fxAtTradeDate, setFx] = useState(isPrivacyMode ? "" : trimTrailingZeros(fx));
  const [fxLoading, setFxLoading] = useState(false);
  const [fxNote, setFxNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sealedDate = holding.tradeDate ?? "2026-01-15";
  const sealedFx = isPrivacyMode ? "" : trimTrailingZeros(fx);
  const fxRequest = useRef(0);
  const openedAdoptionSeqRef = useRef(getExternalAdoptionSeq());
  const quantityRef = useRef(quantity);
  const unitPriceRef = useRef(unitPrice);
  const currencyRef = useRef(currency);
  quantityRef.current = quantity;
  unitPriceRef.current = unitPrice;
  currencyRef.current = currency;

  const handleCurrencyChange = (nextCurrency: HoldingRecord["currency"]) => {
    setCurrency(nextCurrency);
    if (isPrivacyMode) return;
    try {
      setUnitPrice(trimTrailingZeros(suggestUnitPrice(costTry, quantity, nextCurrency, fxAtTradeDate)));
    } catch {
      // Kullanıcı yazmayı tamamlarken mevcut birim fiyat korunur
    }
  };

  const handleCostChange = (nextCost: string) => {
    setCostTry(nextCost);
    if (isPrivacyMode) return;
    try {
      setUnitPrice(trimTrailingZeros(suggestUnitPrice(nextCost, quantity, currency, fxAtTradeDate)));
    } catch {
      // Kullanıcı yazmayı tamamlarken mevcut birim fiyat korunur
    }
  };

  const handleQuantityChange = (nextQuantity: string) => {
    setQuantity(nextQuantity);
    if (isPrivacyMode) return;
    const nextCost = computeLiveCostTry(nextQuantity, unitPrice, fxAtTradeDate, currency);
    if (nextCost) {
      setCostTry(nextCost);
    }
  };

  const handleUnitPriceChange = (nextUnitPrice: string) => {
    setUnitPrice(nextUnitPrice);
    if (isPrivacyMode) return;
    const nextCost = computeLiveCostTry(quantity, nextUnitPrice, fxAtTradeDate, currency);
    if (nextCost) {
      setCostTry(nextCost);
    }
  };

  const handleFxChange = (nextFx: string) => {
    setFx(nextFx);
    if (isPrivacyMode) return;
    const nextCost = computeLiveCostTry(quantity, unitPrice, nextFx, currency);
    if (nextCost) {
      setCostTry(nextCost);
    }
  };

  const applyFxValue = (nextFx: string) => {
    setFx(nextFx);
    if (isPrivacyMode) return;
    const nextCost = computeLiveCostTry(
      quantityRef.current,
      unitPriceRef.current,
      nextFx,
      currencyRef.current,
    );
    if (nextCost) {
      setCostTry(nextCost);
    }
  };

  const pullFx = (date: string) => {
    const requestId = ++fxRequest.current;
    setFxLoading(true);
    setFxNote(null);
    void fetchTradeDateFx(date).then((result) => {
      if (requestId !== fxRequest.current) {
        return;
      }
      setFxLoading(false);
      if (result.ok && result.rate) {
        applyFxValue(trimTrailingZeros(result.rate));
        return;
      }
      setFxNote(FX_KEEP_NOTE);
    });
  };

  const handleTradeDateChange = (next: string) => {
    setTradeDate(next);
    if (next === sealedDate) {
      fxRequest.current += 1;
      setFxLoading(false);
      setFxNote(null);
      applyFxValue(sealedFx);
      return;
    }
    pullFx(next);
  };

  const showUnitGap =
    !isPrivacyMode &&
    isUnitCostFarFromMarket(
      unitPrice,
      liveUnitPrice(holding.marketValueTry, holding.quantity, currency, usdTryRate),
    );
  const isMultiTrade = Array.isArray(holding.trades) && holding.trades.length > 1;

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (getExternalAdoptionSeq() !== openedAdoptionSeqRef.current) {
      onClose();
      return;
    }
    setError(null);
    try {
      onSave({
        symbol,
        name,
        currency,
        tradeDate,
        quantity: canonicalLocaleDecimal(pickDraft(quantity, holding.quantity, isPrivacyMode)),
        unitPrice: canonicalLocaleDecimal(pickDraft(unitPrice, unit, isPrivacyMode)),
        costTry: canonicalLocaleDecimal(pickDraft(costTry, holding.costTry, isPrivacyMode)),
        marketValueTry: canonicalLocaleDecimal(pickDraft(marketValueTry, holding.marketValueTry, isPrivacyMode)),
        fxAtTradeDate: canonicalLocaleDecimal(pickDraft(fxAtTradeDate, fx, isPrivacyMode)),
      });
      if (!isVersionWriteBlocked()) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt güncellenemedi.");
    }
  };

  return (
    <RecordEditSheet title="Varlık kaydını düzenle" testId="holding-edit-sheet" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        {isMultiTrade ? (
          <p
            role="status"
            data-testid="holding-edit-multi-trade-note"
            className="sm:col-span-2 rounded-md border border-slate-200 kr-surface-subtle px-3 py-2 text-xs text-slate-600"
          >
            Bu varlıkta birden fazla işlem bulunuyor. Tekil işlem tarih, fiyat ve para birimi
            değişikliklerini varlık detayındaki İşlem Geçmişi satırından düzenleyebilirsiniz.
          </p>
        ) : null}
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
          <input className="input-field kr-tabular mt-1 w-full" type="date" value={tradeDate} onChange={(event) => handleTradeDateChange(event.target.value)} data-testid="holding-edit-date" />
        </label>
        <PrivateNumberInput label="Adet" value={quantity} masked={isPrivacyMode} testId="holding-edit-qty" onChange={handleQuantityChange} />
        <div>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span>Para birimi</span>
            <span className="inline-flex gap-1" role="group" aria-label="Varlık para birimi">
              <button type="button" data-testid="holding-edit-currency-try" aria-pressed={currency === "TRY"} onClick={() => handleCurrencyChange("TRY")} className="kr-touch-btn rounded border px-2 text-[11px] font-semibold" style={{ borderColor: currency === "TRY" ? "var(--accent-primary)" : "var(--border-subtle)", color: currency === "TRY" ? "var(--accent-primary)" : "var(--text-secondary)" }}>TRY</button>
              <button type="button" data-testid="holding-edit-currency-usd" aria-pressed={currency === "USD"} onClick={() => handleCurrencyChange("USD")} className="kr-touch-btn rounded border px-2 text-[11px] font-semibold" style={{ borderColor: currency === "USD" ? "var(--accent-primary)" : "var(--border-subtle)", color: currency === "USD" ? "var(--accent-primary)" : "var(--text-secondary)" }}>USD</button>
            </span>
          </div>
          <PrivateNumberInput label={`Birim fiyat (${currency})`} value={unitPrice} masked={isPrivacyMode} testId="holding-edit-price" onChange={handleUnitPriceChange} />
        </div>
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
        <div>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <PrivateNumberInput label="Alış USD/TRY kuru" value={fxAtTradeDate} masked={isPrivacyMode} testId="holding-edit-fx" onChange={handleFxChange} />
            </div>
            <button
              type="button"
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-2 text-[11px] font-semibold text-slate-800"
              data-testid="holding-edit-fx-refresh"
              onClick={() => pullFx(tradeDate)}
            >
              Tarihten Getir
            </button>
          </div>
          {fxLoading ? (
            <p className="mt-1 text-[11px] text-slate-500" data-testid="holding-edit-fx-status" role="status">
              {FX_LOADING_LABEL}
            </p>
          ) : fxNote ? (
            <p className="mt-1 text-[11px] text-slate-500" data-testid="holding-edit-fx-note" role="status">
              {fxNote}
            </p>
          ) : null}
        </div>
        {showUnitGap ? (
          <p
            role="status"
            data-testid="holding-edit-unit-gap"
            className="sm:col-span-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          >
            {UNIT_COST_GAP_NOTE}
          </p>
        ) : null}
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
