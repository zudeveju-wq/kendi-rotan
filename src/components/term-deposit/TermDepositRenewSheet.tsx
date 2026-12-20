"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import type { RenewTermDepositPayload } from "@/components/dashboard/termDepositWrites";
import {
  addIsoDays,
  calculateTermDeposit,
  TERM_DEPOSIT_QUICK_DAYS,
  type TermDepositRecord,
  type TermDepositRenewalMode,
} from "@/core/finance";
import {
  formatTrDate,
  formatTrPercent,
  isNonNegativeDecimalText,
  normalizeDecimalInput,
} from "./termDepositFormat";

export interface TermDepositRenewSheetProps {
  record: TermDepositRecord | null;
  onClose: () => void;
  onConfirm: (id: string, payload: RenewTermDepositPayload) => void;
}

export function TermDepositRenewSheet({ record, onClose, onConfirm }: TermDepositRenewSheetProps) {
  const [mode, setMode] = useState<TermDepositRenewalMode>("principal_plus_net");
  const [termDays, setTermDays] = useState(32);
  const [annualGrossRate, setAnnualGrossRate] = useState("");
  const [withholdingTaxRate, setWithholdingTaxRate] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!record) return;
    setError(null);
    setMode("principal_plus_net");
    try {
      setTermDays(calculateTermDeposit(record, record.maturityDate).termDays);
    } catch {
      setTermDays(32);
    }
    setAnnualGrossRate(record.annualGrossRate);
    setWithholdingTaxRate(record.withholdingTaxRate);
  }, [record]);

  const preview = useMemo(() => {
    if (!record || termDays < 1) return null;
    if (!isNonNegativeDecimalText(annualGrossRate) || !isNonNegativeDecimalText(withholdingTaxRate)) {
      return null;
    }
    try {
      const prevCalc = calculateTermDeposit(record, record.maturityDate);
      const nextPrincipal = mode === "principal_plus_net" ? prevCalc.maturityTotal : record.principal;
      const nextStart = record.maturityDate;
      const nextMaturity = addIsoDays(nextStart, termDays);
      const nextCalc = calculateTermDeposit(
        {
          principal: nextPrincipal,
          annualGrossRate: normalizeDecimalInput(annualGrossRate),
          withholdingTaxRate: normalizeDecimalInput(withholdingTaxRate),
          startDate: nextStart,
          maturityDate: nextMaturity,
          status: "active",
        },
        nextStart,
      );
      return { nextPrincipal, nextStart, nextMaturity, nextCalc };
    } catch {
      return null;
    }
  }, [record, mode, termDays, annualGrossRate, withholdingTaxRate]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!record) return;
    setError(null);
    if (!Number.isInteger(termDays) || termDays < 1) {
      return setError("Vade günü en az 1 olmalıdır.");
    }
    if (!isNonNegativeDecimalText(annualGrossRate) || !isNonNegativeDecimalText(withholdingTaxRate)) {
      return setError("Faiz ve stopaj oranlarını kontrol edin.");
    }
    onConfirm(record.id, {
      mode,
      newStartDate: record.maturityDate,
      newTermDays: termDays,
      newAnnualGrossRate: normalizeDecimalInput(annualGrossRate),
      newWithholdingTaxRate: normalizeDecimalInput(withholdingTaxRate),
    });
    if (!isVersionWriteBlocked()) onClose();
  };

  const formId = "term-deposit-renew-form";
  return (
    <BottomSheetShell
      open={record !== null}
      onClose={onClose}
      title="Vadeyi Yenile (Temdit)"
      subtitle={record?.bankName ? `${record.bankName} · ${record.currency}` : record?.currency}
      dataTestId="term-deposit-renew-sheet"
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="kr-btn-secondary kr-touch-btn flex-1 text-xs">
            Vazgeç
          </button>
          <button
            type="submit"
            form={formId}
            data-testid="term-deposit-renew-confirm-btn"
            className="kr-btn-primary kr-touch-btn flex-1 text-xs"
          >
            Yenilemeyi Onayla
          </button>
        </div>
      }
    >
      {record ? (
        <form id={formId} onSubmit={handleSubmit} className="space-y-3">
          <p className="text-xs text-slate-600">
            Mevcut kayıt kapatılır ve {formatTrDate(record.maturityDate)} başlangıçlı yeni bir aktif mevduat açılır.
          </p>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Yenileme şekli">
            <button
              type="button"
              onClick={() => setMode("principal_only")}
              aria-pressed={mode === "principal_only"}
              className={`kr-filter-chip kr-touch-target text-xs font-semibold ${mode === "principal_only" ? "is-selected" : ""}`}
            >
              Sadece Anapara
            </button>
            <button
              type="button"
              onClick={() => setMode("principal_plus_net")}
              aria-pressed={mode === "principal_plus_net"}
              className={`kr-filter-chip kr-touch-target text-xs font-semibold ${mode === "principal_plus_net" ? "is-selected" : ""}`}
            >
              Anapara + Net Faiz
            </button>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">Yeni Vade (Gün)</span>
            <div className="flex flex-wrap gap-1.5">
              {TERM_DEPOSIT_QUICK_DAYS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setTermDays(days)}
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
              <span className="text-xs font-medium text-slate-700">Yeni Brüt Faiz (%)</span>
              <input
                type="text"
                inputMode="decimal"
                value={annualGrossRate}
                onChange={(e) => setAnnualGrossRate(e.target.value)}
                className="kr-input kr-tabular min-h-[48px] w-full px-3 text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Yeni Stopaj (%)</span>
              <input
                type="text"
                inputMode="decimal"
                value={withholdingTaxRate}
                onChange={(e) => setWithholdingTaxRate(e.target.value)}
                className="kr-input kr-tabular min-h-[48px] w-full px-3 text-sm"
              />
            </label>
          </div>

          {preview ? (
            <div
              className="space-y-1.5 rounded-lg border border-slate-200 p-3 text-xs"
              style={{ backgroundColor: "var(--bg-elevated)" }}
            >
              <div className="flex justify-between gap-2 text-slate-600">
                <span>Yeni Anapara</span>
                <span className="kr-tabular font-semibold text-slate-900">
                  <MaskedAmount amount={preview.nextPrincipal} currency={record.currency} />
                </span>
              </div>
              <div className="flex justify-between gap-2 text-slate-600">
                <span>Yeni Vade Tarihi</span>
                <span className="kr-tabular font-medium text-slate-800">
                  {formatTrDate(preview.nextMaturity)} ({termDays} gün)
                </span>
              </div>
              <div className="flex justify-between gap-2 text-slate-600">
                <span>Tahminî Net Getiri ({formatTrPercent(normalizeDecimalInput(annualGrossRate))})</span>
                <span className="kr-tabular font-semibold" style={{ color: "var(--positive-text)" }}>
                  +<MaskedAmount amount={preview.nextCalc.netInterest} currency={record.currency} />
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
      ) : null}
    </BottomSheetShell>
  );
}
