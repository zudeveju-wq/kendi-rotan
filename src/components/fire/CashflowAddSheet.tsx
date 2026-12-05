"use client";

import React, { useState } from "react";
import { RecordEditSheet } from "@/components/records/recordUi";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type CashflowCategory,
  type CashflowEntryInput,
  type CashflowType,
} from "@/core/finance";
import { CATEGORY_LABELS } from "./cashflowLabels";

export interface CashflowAddSheetProps {
  defaultDate: string;
  onClose: () => void;
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onAddedMonth?: (month: string) => void;
}

/**
 * Tekil gelir/gider kaydi eklemek icin kullanilan erisilebilir Drawer / Bottom Sheet formu.
 */
export function CashflowAddSheet({
  defaultDate,
  onClose,
  onAddCashflow,
  onAddedMonth,
}: CashflowAddSheetProps) {
  const [flowType, setFlowType] = useState<CashflowType>("VARIABLE_EXPENSE");
  const [category, setCategory] = useState<CashflowCategory>("FOOD");
  const [amount, setAmount] = useState("2500");
  const [flowDate, setFlowDate] = useState<string>(defaultDate);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const availableCategories =
    flowType === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const handleFlowTypeChange = (next: CashflowType) => {
    setFlowType(next);
    setCategory(next === "INCOME" ? "SALARY" : "FOOD");
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      onAddCashflow({
        flowType,
        category,
        amount,
        currency: "TRY",
        flowDate,
        note: note.trim(),
      });
      if (flowDate.length >= 7) {
        onAddedMonth?.(flowDate.slice(0, 7));
      }
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <RecordEditSheet
      title="Tekil Gelir / Gider Ekle"
      testId="cashflow-add-sheet"
      onClose={onClose}
    >
      <p className="text-xs text-slate-500">
        Nakit akışınız tasarruf oranınızı ve FIRE sürenizi otomatik günceller.
      </p>

      <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          Tür
          <select
            value={flowType}
            onChange={(e) => handleFlowTypeChange(e.target.value as CashflowType)}
            data-testid="cashflow-type-select"
            className="input-field mt-1"
          >
            <option value="INCOME">Gelir</option>
            <option value="FIXED_EXPENSE">Sabit Gider</option>
            <option value="VARIABLE_EXPENSE">Değişken Gider</option>
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Kategori
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as CashflowCategory)}
            data-testid="cashflow-category-select"
            className="input-field mt-1"
          >
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Tutar (TL)
          <input
            type="text"
            inputMode="decimal"
            data-testid="cashflow-amount-input"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="input-field kr-tabular mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Tarih
          <input
            type="date"
            data-testid="cashflow-date-input"
            value={flowDate}
            onChange={(e) => setFlowDate(e.target.value)}
            className="input-field kr-tabular mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600 sm:col-span-2">
          Kısa Not (opsiyonel)
          <input
            type="text"
            maxLength={120}
            data-testid="cashflow-note-input"
            placeholder="örn. Market alışverişi, THYAO temettü"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        {error ? <p className="kr-alert-error sm:col-span-2">{error}</p> : null}

        <div className="flex flex-wrap justify-end gap-2 pt-1 sm:col-span-2">
          <button
            type="button"
            onClick={onClose}
            className="kr-touch-btn rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
          >
            Vazgeç
          </button>
          <button type="submit" data-testid="cashflow-submit-btn" className="kr-btn-primary">
            Kayıt Ekle
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}
