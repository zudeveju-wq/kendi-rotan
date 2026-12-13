"use client";

import React from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { SheetModeTabs } from "@/components/ui/SheetModeTabs";
import type { CurrencyCode, NumericString } from "@/core/finance";

export type DebtCalcMode = "from_total" | "from_monthly";

export interface DebtLivePreview {
  totalAmount: NumericString;
  monthlyPayment: NumericString;
  finalInstallmentAmount: NumericString;
}

const CALC_MODE_TABS = [
  { id: "from_total", label: "Toplam tutardan böl", testId: "debt-mode-from-total" },
  { id: "from_monthly", label: "Aylık taksitten hesapla", testId: "debt-mode-from-monthly" },
] as const;

export interface DebtInstallmentFieldsProps {
  calcMode: DebtCalcMode;
  onCalcModeChange: (mode: DebtCalcMode) => void;
  currency: CurrencyCode;
  remainingAmount: string;
  onRemainingAmountChange: (value: string) => void;
  monthlyPayment: string;
  onMonthlyPaymentChange: (value: string) => void;
  remainingInstallments: string;
  onRemainingInstallmentsChange: (value: string) => void;
  totalInstallments: string;
  onTotalInstallmentsChange: (value: string) => void;
  showTotalInstallments: boolean;
  onShowTotalInstallments: () => void;
  livePreview: DebtLivePreview | null;
}

export function DebtInstallmentFields({
  calcMode,
  onCalcModeChange,
  currency,
  remainingAmount,
  onRemainingAmountChange,
  monthlyPayment,
  onMonthlyPaymentChange,
  remainingInstallments,
  onRemainingInstallmentsChange,
  totalInstallments,
  onTotalInstallmentsChange,
  showTotalInstallments,
  onShowTotalInstallments,
  livePreview,
}: DebtInstallmentFieldsProps) {
  return (
    <>
      <div className="sm:col-span-2">
        <SheetModeTabs
          ariaLabel="Taksit hesaplama modu"
          tabs={CALC_MODE_TABS}
          value={calcMode}
          onChange={(id) => onCalcModeChange(id as DebtCalcMode)}
        />
      </div>

      {calcMode === "from_total" ? (
        <label className="block text-xs text-slate-600">
          Kalan Toplam Tutar ({currency})
          <input
            type="text"
            inputMode="decimal"
            required
            data-testid="debt-remaining-input"
            placeholder="Örn: 12000"
            value={remainingAmount}
            onChange={(e) => onRemainingAmountChange(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>
      ) : (
        <label className="block text-xs text-slate-600">
          Aylık Taksit ({currency})
          <input
            type="text"
            inputMode="decimal"
            required
            data-testid="debt-monthly-input"
            placeholder="Örn: 2000"
            value={monthlyPayment}
            onChange={(e) => onMonthlyPaymentChange(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>
      )}

      <label className="block text-xs text-slate-600">
        Kalan Taksit Sayısı
        <input
          type="number"
          min={0}
          max={600}
          required={calcMode === "from_monthly"}
          data-testid="debt-remaining-installments-input"
          placeholder="Örn: 6"
          value={remainingInstallments}
          onChange={(e) => onRemainingInstallmentsChange(e.target.value)}
          className="kr-input kr-tabular mt-1"
        />
      </label>

      {livePreview ? (
        <div
          data-testid="debt-live-preview"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 sm:col-span-2"
          style={{ backgroundColor: "var(--bg-elevated)" }}
        >
          {calcMode === "from_total" ? (
            <p className="kr-tabular">
              Aylık Taksit:{" "}
              <strong className="font-semibold text-slate-900">
                <MaskedAmount amount={livePreview.monthlyPayment} currency={currency} />
              </strong>
              {livePreview.finalInstallmentAmount !== livePreview.monthlyPayment ? (
                <span className="text-slate-500">
                  {" · "}Son taksit:{" "}
                  <MaskedAmount amount={livePreview.finalInstallmentAmount} currency={currency} />
                </span>
              ) : null}
            </p>
          ) : (
            <p className="kr-tabular">
              Kalan Toplam Tutar:{" "}
              <strong className="font-semibold text-slate-900">
                <MaskedAmount amount={livePreview.totalAmount} currency={currency} />
              </strong>
            </p>
          )}
        </div>
      ) : null}

      {showTotalInstallments ? (
        <label className="block text-xs text-slate-600 sm:col-span-2">
          Toplam Taksit Sayısı (opsiyonel)
          <input
            type="number"
            min={1}
            max={600}
            data-testid="debt-total-installments-input"
            placeholder="Örn: 12"
            value={totalInstallments}
            onChange={(e) => onTotalInstallmentsChange(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>
      ) : (
        <div className="sm:col-span-2">
          <button
            type="button"
            onClick={onShowTotalInstallments}
            className="min-h-[36px] text-xs font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900"
          >
            Toplam taksit sayısını ayrı gir (opsiyonel)
          </button>
        </div>
      )}
    </>
  );
}
