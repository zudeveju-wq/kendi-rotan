"use client";

import React, { useRef, useState } from "react";
import { fetchHistoricalUsdTryRate } from "@/components/dashboard/historicalFxClient";
import { canonicalLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import type { PortfolioTradeEditPatch } from "@/components/dashboard/recordTypes";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";
import { FX_KEEP_NOTE, FX_LOADING_LABEL } from "@/components/records/holdingEditFx";
import { PrivateNumberInput, pickDraft } from "@/components/records/recordUi";
import { toDecimal, type CurrencyCode, type PortfolioTradeRecord } from "@/core/finance";

function trimZeros(raw: string): string {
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

export interface TradeRowEditPanelProps {
  trade: PortfolioTradeRecord;
  onCancel: () => void;
  onSave: (patch: PortfolioTradeEditPatch) => void;
}

export function TradeRowEditPanel({ trade, onCancel, onSave }: TradeRowEditPanelProps) {
  useRegisterOpenUi(true);
  const { isPrivacyMode } = usePrivacy();
  const [tradeDate, setTradeDate] = useState(trade.tradeDate);
  const [currency, setCurrency] = useState<CurrencyCode>(trade.currency === "USD" ? "USD" : "TRY");
  const [quantity, setQuantity] = useState(isPrivacyMode ? "" : trimZeros(trade.quantity));
  const [unitPrice, setUnitPrice] = useState(isPrivacyMode ? "" : trimZeros(trade.unitPrice));
  const [fxAtTradeDate, setFxAtTradeDate] = useState(
    isPrivacyMode ? "" : trimZeros(trade.fxAtTradeDate),
  );
  const [feeAmount, setFeeAmount] = useState(isPrivacyMode ? "" : trimZeros(trade.feeAmount));
  const [note, setNote] = useState(trade.note ?? "");
  const [fxLoading, setFxLoading] = useState(false);
  const [fxNote, setFxNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fxRequestRef = useRef(0);
  const fxManualOverrideRef = useRef(false);

  const pullFx = (date: string, force = false) => {
    const reqId = ++fxRequestRef.current;
    setFxLoading(true);
    setFxNote(null);
    void fetchHistoricalUsdTryRate(date, { bypassCache: force }).then((rate) => {
      if (reqId !== fxRequestRef.current) return;
      setFxLoading(false);
      if (rate) {
        setFxAtTradeDate(trimZeros(rate));
        return;
      }
      setFxNote(FX_KEEP_NOTE);
    });
  };

  const handleDateChange = (nextDate: string) => {
    setTradeDate(nextDate);
    if (fxManualOverrideRef.current) {
      return;
    }
    if (nextDate === trade.tradeDate) {
      fxRequestRef.current += 1;
      setFxLoading(false);
      setFxNote(null);
      setFxAtTradeDate(isPrivacyMode ? "" : trimZeros(trade.fxAtTradeDate));
      return;
    }
    pullFx(nextDate, false);
  };

  const handleManualFxChange = (nextFx: string) => {
    fxManualOverrideRef.current = true;
    fxRequestRef.current += 1;
    setFxLoading(false);
    setFxNote(null);
    setFxAtTradeDate(nextFx);
  };

  const handleForceRefreshFx = () => {
    fxManualOverrideRef.current = false;
    pullFx(tradeDate, true);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const feeRaw = pickDraft(feeAmount, trade.feeAmount, isPrivacyMode).trim();
      onSave({
        tradeDate,
        currency,
        quantity: canonicalLocaleDecimal(pickDraft(quantity, trade.quantity, isPrivacyMode)),
        unitPrice: canonicalLocaleDecimal(pickDraft(unitPrice, trade.unitPrice, isPrivacyMode)),
        fxAtTradeDate: canonicalLocaleDecimal(
          pickDraft(fxAtTradeDate, trade.fxAtTradeDate, isPrivacyMode),
        ),
        feeAmount: feeRaw ? canonicalLocaleDecimal(feeRaw) : "0",
        note: note.trim(),
      });
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem kaydı güncellenemedi.");
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      data-testid={`trade-edit-form-${trade.id}`}
      className="mt-2 w-full space-y-2.5 rounded-md border border-slate-200 bg-slate-50 p-3"
    >
      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          İşlem Tarihi
          <input
            type="date"
            value={tradeDate}
            onChange={(e) => handleDateChange(e.target.value)}
            data-testid="trade-edit-date"
            className="input-field kr-tabular mt-1 w-full"
          />
        </label>

        <PrivateNumberInput
          label="Adet"
          value={quantity}
          masked={isPrivacyMode}
          testId="trade-edit-qty"
          onChange={setQuantity}
        />

        <div>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span>Para birimi</span>
            <span className="inline-flex gap-1" role="group" aria-label="İşlem para birimi">
              {(["TRY", "USD"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  data-testid={`trade-edit-currency-${code.toLowerCase()}`}
                  aria-pressed={currency === code}
                  onClick={() => setCurrency(code)}
                  className="kr-touch-btn rounded border px-2 text-[11px] font-semibold"
                  style={{
                    borderColor:
                      currency === code ? "var(--accent-primary)" : "var(--border-subtle)",
                    color: currency === code ? "var(--accent-primary)" : "var(--text-secondary)",
                  }}
                >
                  {code}
                </button>
              ))}
            </span>
          </div>
          <PrivateNumberInput
            label={`Birim fiyat (${currency})`}
            value={unitPrice}
            masked={isPrivacyMode}
            testId="trade-edit-price"
            onChange={setUnitPrice}
          />
        </div>

        <div>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <PrivateNumberInput
                label="İşlem USD/TRY kuru"
                value={fxAtTradeDate}
                masked={isPrivacyMode}
                testId="trade-edit-fx"
                onChange={handleManualFxChange}
              />
            </div>
            <button
              type="button"
              onClick={handleForceRefreshFx}
              data-testid="trade-edit-fx-refresh"
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-2 text-[11px] font-semibold text-slate-800"
            >
              Tarihten Getir
            </button>
          </div>
          {fxLoading ? (
            <p className="mt-1 text-[11px] text-slate-500" role="status">
              {FX_LOADING_LABEL}
            </p>
          ) : fxNote ? (
            <p className="mt-1 text-[11px] text-slate-500" role="status">
              {fxNote}
            </p>
          ) : null}
        </div>

        <PrivateNumberInput
          label={`Komisyon (${currency})`}
          value={feeAmount}
          masked={isPrivacyMode}
          testId="trade-edit-fee"
          onChange={setFeeAmount}
        />

        <label className="block text-xs text-slate-600">
          Not (İsteğe bağlı)
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            data-testid="trade-edit-note"
            className="input-field mt-1 w-full"
          />
        </label>
      </div>

      {error ? (
        <p className="kr-alert-error" data-testid="trade-edit-error">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          data-testid="trade-edit-cancel"
          className="kr-btn-secondary kr-touch-btn text-xs"
        >
          Vazgeç
        </button>
        <button
          type="submit"
          data-testid="trade-edit-save"
          className="kr-btn-primary kr-touch-btn text-xs"
        >
          İşlemi Kaydet
        </button>
      </div>
    </form>
  );
}
