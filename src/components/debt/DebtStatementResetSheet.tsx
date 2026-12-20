"use client";

import React, { useEffect, useMemo, useState } from "react";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import {
  isValidIsoDate,
  resolveDueDateInMonth,
  shiftYearMonth,
  type DebtInput,
  type DebtRecord,
} from "@/core/finance";

export interface DebtStatementResetSheetProps {
  debt: DebtRecord | null;
  onClose: () => void;
  onReset: (id: string, patch: Partial<Omit<DebtInput, "id">>) => void;
}

function defaultNextDueDate(debt: DebtRecord, todayIso: string): string {
  const nextYm = shiftYearMonth(todayIso.slice(0, 7), 1);
  const dueDay =
    debt.dueDay ??
    (debt.firstDueDate && isValidIsoDate(debt.firstDueDate)
      ? Number(debt.firstDueDate.slice(8, 10))
      : Number(todayIso.slice(8, 10)));
  return resolveDueDateInMonth(nextYm, dueDay);
}

/**
 * Kredi kartı yeni ekstre dönemi başlatma penceresi.
 * Mevcut kayıt kimliği ve kurum etiketini koruyarak borç tutarını, son ödeme tarihini
 * günceller ve processedMonths geçmişini sıfırlar.
 */
export function DebtStatementResetSheet({
  debt,
  onClose,
  onReset,
}: DebtStatementResetSheetProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const [remainingAmount, setRemainingAmount] = useState("");
  const [firstDueDate, setFirstDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!debt) return;
    setRemainingAmount("");
    setFirstDueDate(defaultNextDueDate(debt, todayIso));
    setError(null);
  }, [debt, todayIso]);

  if (!debt) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = remainingAmount.trim().replace(",", ".");
    if (!normalized) {
      setError("Yeni dönem borcu boş olamaz.");
      return;
    }
    const trimmedDate = firstDueDate.trim();
    if (!trimmedDate || !isValidIsoDate(trimmedDate)) {
      setError("Yeni son ödeme tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır.");
      return;
    }
    try {
      const nextDueDay = Number(trimmedDate.slice(8, 10));
      onReset(debt.id, {
        remainingAmount: normalized,
        firstDueDate: trimmedDate,
        dueDay: nextDueDay,
        monthlyPayment: undefined,
        totalInstallments: undefined,
        remainingInstallments: undefined,
        autoPayEnabled: false,
        autoPostToCashflow: false,
        processedMonths: [],
        status: "active",
      });
      if (!isVersionWriteBlocked()) onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <BottomSheetShell
      open={Boolean(debt)}
      onClose={onClose}
      title={`${debt.title} — Yeni Ekstre`}
      subtitle="Yeni dönem borcunu ve son ödeme tarihini girin. Bu ayki ödeme durumu sıfırlanır."
      dataTestId="debt-statement-reset-sheet"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <label className="block text-xs text-slate-600">
          Yeni Dönem Borcu ({debt.currency})
          <input
            type="text"
            inputMode="decimal"
            required
            data-testid="debt-reset-amount-input"
            placeholder="Örn: 18450"
            value={remainingAmount}
            onChange={(e) => setRemainingAmount(e.target.value)}
            className="kr-input kr-tabular mt-1 text-base font-semibold"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Yeni Son Ödeme Tarihi
          <input
            type="date"
            required
            data-testid="debt-reset-due-date-input"
            value={firstDueDate}
            onChange={(e) => setFirstDueDate(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>

        {error ? <p className="kr-alert-error">{error}</p> : null}

        <button
          type="submit"
          data-testid="debt-reset-confirm-btn"
          className="kr-btn-primary min-h-[48px] w-full"
        >
          Yeni Ekstreyi Kaydet
        </button>
      </form>
    </BottomSheetShell>
  );
}
