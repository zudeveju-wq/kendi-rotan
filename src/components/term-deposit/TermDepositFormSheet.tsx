"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import {
  addIsoDays,
  calculateTermDeposit,
  diffIsoDays,
  suggestDefaultWithholdingTaxRate,
  TERM_DEPOSIT_BANK_MAX_LEN,
  TERM_DEPOSIT_NOTE_MAX_LEN,
  TERM_DEPOSIT_QUICK_DAYS,
  type CurrencyCode,
  type TermDepositInput,
  type TermDepositRecord,
} from "@/core/finance";
import {
  formatTrPercent,
  isNonNegativeDecimalText,
  isPositiveDecimalText,
  normalizeDecimalInput,
} from "./termDepositFormat";

export interface TermDepositFormSheetProps {
  open: boolean;
  editing: TermDepositRecord | null;
  onClose: () => void;
  onSave: (input: Omit<TermDepositInput, "id">, editingId?: string) => void;
  modeSwitch?: React.ReactNode;
}

const CURRENCIES: CurrencyCode[] = ["TRY", "USD", "EUR"];

export function TermDepositFormSheet({ open, editing, onClose, onSave, modeSwitch }: TermDepositFormSheetProps) {
  const [bankName, setBankName] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("TRY");
  const [principal, setPrincipal] = useState("");
  const [annualGrossRate, setAnnualGrossRate] = useState("");
  const [withholdingTaxRate, setWithholdingTaxRate] = useState("17.5");
  const [taxTouched, setTaxTouched] = useState(false);
  const [startDate, setStartDate] = useState(getTodayIsoDate());
  const [maturityDate, setMaturityDate] = useState(addIsoDays(getTodayIsoDate(), 32));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setBankName(editing.bankName ?? "");
      setCurrency(editing.currency);
      setPrincipal(editing.principal);
      setAnnualGrossRate(editing.annualGrossRate);
      setWithholdingTaxRate(editing.withholdingTaxRate);
      setTaxTouched(true);
      setStartDate(editing.startDate);
      setMaturityDate(editing.maturityDate);
      setNote(editing.note ?? "");
    } else {
      const today = getTodayIsoDate();
      setBankName("");
      setCurrency("TRY");
      setPrincipal("");
      setAnnualGrossRate("");
      setWithholdingTaxRate(suggestDefaultWithholdingTaxRate("TRY", 32));
      setTaxTouched(false);
      setStartDate(today);
      setMaturityDate(addIsoDays(today, 32));
      setNote("");
    }
  }, [open, editing]);

  const termDays = useMemo(() => {
    try {
      return diffIsoDays(startDate, maturityDate);
    } catch {
      return 0;
    }
  }, [startDate, maturityDate]);

  useEffect(() => {
    if (!open || taxTouched || termDays < 1) return;
    setWithholdingTaxRate(suggestDefaultWithholdingTaxRate(currency, termDays));
  }, [open, currency, termDays, taxTouched]);

  const preview = useMemo(() => {
    if (
      termDays < 1 ||
      !isPositiveDecimalText(principal) ||
      !isNonNegativeDecimalText(annualGrossRate) ||
      !isNonNegativeDecimalText(withholdingTaxRate)
    ) {
      return null;
    }
    try {
      return calculateTermDeposit(
        {
          principal: normalizeDecimalInput(principal),
          annualGrossRate: normalizeDecimalInput(annualGrossRate),
          withholdingTaxRate: normalizeDecimalInput(withholdingTaxRate),
          startDate,
          maturityDate,
          status: "active",
        },
        startDate,
      );
    } catch {
      return null;
    }
  }, [principal, annualGrossRate, withholdingTaxRate, startDate, maturityDate, termDays]);

  const handleQuickDays = (days: number) => {
    try {
      setMaturityDate(addIsoDays(startDate, days));
    } catch {
      // Baslangic tarihi gecersizse sessizce koru
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!isPositiveDecimalText(principal)) {
      return setError("Anapara sıfırdan büyük olmalıdır.");
    }
    if (!isNonNegativeDecimalText(annualGrossRate)) {
      return setError("Geçerli bir yıllık brüt faiz oranı girin.");
    }
    if (!isNonNegativeDecimalText(withholdingTaxRate)) {
      return setError("Geçerli bir stopaj oranı girin.");
    }
    if (termDays < 1) {
      return setError("Vade sonu tarihi başlangıçtan en az 1 gün sonra olmalıdır.");
    }
    try {
      onSave(
        {
          bankName: bankName.trim().slice(0, TERM_DEPOSIT_BANK_MAX_LEN) || undefined,
          currency,
          principal: normalizeDecimalInput(principal),
          annualGrossRate: normalizeDecimalInput(annualGrossRate),
          withholdingTaxRate: normalizeDecimalInput(withholdingTaxRate),
          startDate,
          maturityDate,
          status: editing?.status ?? "active",
          note: note.trim().slice(0, TERM_DEPOSIT_NOTE_MAX_LEN) || undefined,
        },
        editing?.id,
      );
      if (!isVersionWriteBlocked()) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mevduat kaydedilemedi.");
    }
  };

  const formId = "term-deposit-form";
  return (
    <BottomSheetShell
      open={open}
      onClose={onClose}
      title={editing ? "Vadeli Mevduatı Düzenle" : "Yeni Vadeli Mevduat"}
      subtitle="Hesaplamalar yalnızca cihazınızda yapılır."
      dataTestId="term-deposit-form-sheet"
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="kr-btn-secondary kr-touch-btn flex-1 text-xs">
            Vazgeç
          </button>
          <button
            type="submit"
            form={formId}
            data-testid="term-deposit-save-btn"
            className="kr-btn-primary kr-touch-btn flex-1 text-xs"
          >
            {editing ? "Güncelle" : "Kaydet"}
          </button>
        </div>
      }
    >
      {!editing && modeSwitch ? modeSwitch : null}
      <form id={formId} onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Banka / Etiket (opsiyonel)</span>
            <input
              type="text"
              maxLength={TERM_DEPOSIT_BANK_MAX_LEN}
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Örn. Ana Mevduat"
              className="kr-input min-h-[48px] w-full px-3 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Para Birimi</span>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Para birimi">
              {CURRENCIES.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  aria-pressed={currency === code}
                  className={`kr-filter-chip kr-touch-target text-xs font-semibold ${currency === code ? "is-selected" : ""}`}
                >
                  {code}
                </button>
              ))}
            </div>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Anapara ({currency})</span>
          <input
            type="text"
            inputMode="decimal"
            data-testid="term-deposit-principal-input"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            placeholder="Örn. 100000"
            className="kr-input kr-tabular min-h-[48px] w-full px-3 text-sm"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Yıllık Brüt Faiz (%)</span>
            <input
              type="text"
              inputMode="decimal"
              data-testid="term-deposit-rate-input"
              value={annualGrossRate}
              onChange={(e) => setAnnualGrossRate(e.target.value)}
              placeholder="Örn. 45,00"
              className="kr-input kr-tabular min-h-[48px] w-full px-3 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Stopaj Oranı (%)</span>
            <input
              type="text"
              inputMode="decimal"
              data-testid="term-deposit-tax-input"
              value={withholdingTaxRate}
              onChange={(e) => {
                setTaxTouched(true);
                setWithholdingTaxRate(e.target.value);
              }}
              placeholder="Örn. 17,5"
              className="kr-input kr-tabular min-h-[48px] w-full px-3 text-sm"
            />
          </label>
        </div>
        <p className="text-[11px] text-slate-500">
          Stopaj alanı bilgi amaçlı varsayılan değerle doldurulur; kendi bankanızın oranını serbestçe girebilirsiniz.
        </p>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-700">Hızlı Vade Günü</span>
          <div className="flex flex-wrap gap-1.5">
            {TERM_DEPOSIT_QUICK_DAYS.map((days) => (
              <button
                key={days}
                type="button"
                data-testid={`term-deposit-quick-${days}`}
                onClick={() => handleQuickDays(days)}
                aria-pressed={termDays === days}
                className={`kr-filter-chip kr-touch-target px-3 text-xs ${termDays === days ? "is-selected" : ""}`}
              >
                {days} Gün
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Başlangıç Tarihi</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="kr-input kr-tabular min-h-[48px] w-full px-2 text-xs sm:text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Vade Sonu Tarihi</span>
            <input
              type="date"
              value={maturityDate}
              onChange={(e) => setMaturityDate(e.target.value)}
              className="kr-input kr-tabular min-h-[48px] w-full px-2 text-xs sm:text-sm"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Not (opsiyonel)</span>
          <input
            type="text"
            maxLength={TERM_DEPOSIT_NOTE_MAX_LEN}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Kısa açıklama"
            className="kr-input min-h-[48px] w-full px-3 text-sm"
          />
        </label>

        {preview ? (
          <div
            data-testid="term-deposit-live-preview"
            className="space-y-1.5 rounded-lg border border-slate-200 p-3 text-xs"
            style={{ backgroundColor: "var(--bg-elevated)" }}
          >
            <div className="flex items-center justify-between gap-2 text-slate-600">
              <span>Vade Süresi / Brüt Oran</span>
              <span className="kr-tabular font-medium text-slate-800">
                {preview.termDays} gün · {formatTrPercent(normalizeDecimalInput(annualGrossRate))}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-slate-600">
              <span>Brüt Faiz</span>
              <span className="kr-tabular font-medium text-slate-800">
                <MaskedAmount amount={preview.grossInterest} currency={currency} />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-slate-600">
              <span>Stopaj ({formatTrPercent(normalizeDecimalInput(withholdingTaxRate))})</span>
              <span className="kr-tabular font-medium text-slate-800">
                -<MaskedAmount amount={preview.withholdingTax} currency={currency} />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-slate-600">
              <span>Net Getiri</span>
              <span className="kr-tabular font-semibold" style={{ color: "var(--positive-text)" }}>
                +<MaskedAmount amount={preview.netInterest} currency={currency} />
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
              <span>Vade Sonu Toplam</span>
              <span className="kr-tabular">
                <MaskedAmount amount={preview.maturityTotal} currency={currency} />
              </span>
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs font-medium" style={{ color: "var(--negative-text)" }}>
            {error}
          </p>
        ) : null}
      </form>
    </BottomSheetShell>
  );
}
