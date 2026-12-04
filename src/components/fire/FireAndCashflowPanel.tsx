"use client";

import React, { useState } from "react";
import type { CashflowEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import { RecordActions } from "@/components/records/recordUi";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type CashflowCategory,
  type CashflowEntry,
  type CashflowEntryInput,
  type CashflowType,
} from "@/core/finance";

export interface FireAndCashflowPanelProps {
  annualExpense: string;
  expectedRealReturn: string;
  cashflows: CashflowEntry[];
  onUpdateFireSettings: (patch: {
    annualExpense?: string;
    expectedRealReturn?: string;
  }) => void;
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onRemoveCashflow: (id: string) => void;
  onUpdateCashflow: (id: string, patch: CashflowEditPatch) => void;
}

const CATEGORY_LABELS: Record<CashflowCategory, string> = {
  SALARY: "Maaş",
  DIVIDEND: "Temettü",
  FREELANCE: "Ek Gelir",
  RENTAL: "Kira Geliri",
  OTHER_INCOME: "Diğer Gelir",
  HOUSING: "Konut / Kira",
  FOOD: "Gıda",
  TRANSPORT: "Ulaşım",
  UTILITIES: "Faturalar",
  HEALTH: "Sağlık",
  EDUCATION: "Eğitim",
  ENTERTAINMENT: "Yaşam / Eğlence",
  INVESTMENT: "Yatırım",
  OTHER_EXPENSE: "Diğer Gider",
};

/**
 * FIRE hedef ayarlarini ve aylik gelir-gider kayitlarini yoneten sade panel.
 */
export function FireAndCashflowPanel({
  annualExpense,
  expectedRealReturn,
  cashflows,
  onUpdateFireSettings,
  onAddCashflow,
  onRemoveCashflow,
  onUpdateCashflow,
}: FireAndCashflowPanelProps) {
  const [flowType, setFlowType] = useState<CashflowType>("VARIABLE_EXPENSE");
  const [category, setCategory] = useState<CashflowCategory>("FOOD");
  const [amount, setAmount] = useState("2500");
  const [flowDate, setFlowDate] = useState("2026-03-01");
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = cashflows.find((item) => item.id === editingId) ?? null;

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
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">FIRE Hedef Ayarları</h2>
          <p className="text-xs text-slate-500">
            Yıllık harcamanızı azalttığınızda FIRE tarihiniz anında öne çekilir.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-600">
            Yıllık Harcama Hedefi (TL)
            <input
              type="text"
              inputMode="decimal"
              value={annualExpense}
              onChange={(e) => onUpdateFireSettings({ annualExpense: e.target.value })}
              className="input-field mt-1"
            />
          </label>
          <label className="block text-xs text-slate-600">
            Beklenen Yıllık Reel Getiri (örn. 0.05 = %5)
            <input
              type="text"
              inputMode="decimal"
              value={expectedRealReturn}
              onChange={(e) => onUpdateFireSettings({ expectedRealReturn: e.target.value })}
              className="input-field mt-1"
            />
          </label>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Gelir / Gider Ekle</h2>
          <p className="text-xs text-slate-500">
            Nakit akışınız tasarruf oranınızı ve FIRE sürenizi otomatik günceller.
          </p>
        </div>

        <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-600">
            Tür
            <select
              value={flowType}
              onChange={(e) => handleFlowTypeChange(e.target.value as CashflowType)}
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
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="input-field mt-1"
            />
          </label>

          <label className="block text-xs text-slate-600">
            Tarih
            <input
              type="date"
              value={flowDate}
              onChange={(e) => setFlowDate(e.target.value)}
              className="input-field mt-1"
            />
          </label>

          <div className="pt-2">
            <button type="submit" className="kr-btn-primary">
              Kayıt Ekle
            </button>
          </div>
        </form>

        {error ? <p className="kr-alert-error">{error}</p> : null}

        <div className="space-y-2 border-t border-slate-200 pt-3">
          <h3 className="text-xs font-semibold uppercase text-slate-500">
            Son Nakit Akışları ({cashflows.length})
          </h3>
          {cashflows.length === 0 ? (
            <p className="text-sm text-slate-500">Henüz gelir veya gider kaydı yok.</p>
          ) : (
            <ul className="space-y-2">
              {cashflows.map((cf) => (
                <li
                  key={cf.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">
                      {CATEGORY_LABELS[cf.category]}{" "}
                      <span className="kr-tabular text-xs text-slate-500">({cf.flowDate})</span>
                    </p>
                    <p className="kr-tabular text-xs text-slate-600">
                      {cf.flowType === "INCOME" ? "Gelir" : "Gider"}:{" "}
                      <MaskedAmount amount={cf.amount} currency="TRY" className="kr-tabular" />
                    </p>
                  </div>
                  <RecordActions
                    editLabel={`${CATEGORY_LABELS[cf.category]} kaydını düzenle`}
                    deleteLabel={`${CATEGORY_LABELS[cf.category]} kaydını sil`}
                    editTestId={`cashflow-edit-${cf.id}`}
                    deleteTestId={`cashflow-delete-${cf.id}`}
                    onEdit={() => setEditingId(cf.id)}
                    onDelete={() => onRemoveCashflow(cf.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        {editing ? (
          <CashflowEditSheet
            entry={editing}
            onClose={() => setEditingId(null)}
            onSave={(patch) => onUpdateCashflow(editing.id, patch)}
          />
        ) : null}
      </section>
    </div>
  );
}
