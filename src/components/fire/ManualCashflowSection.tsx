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
import { CATEGORY_LABELS, formatYearMonthTr } from "./cashflowLabels";

export interface ManualCashflowSectionProps {
  todayIso: string;
  selectedMonth: string;
  allManualCashflows: CashflowEntry[];
  selectedMonthEntries: CashflowEntry[];
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onRemoveCashflow: (id: string) => void;
  onUpdateCashflow: (id: string, patch: CashflowEditPatch) => void;
  onSelectMonth: (month: string) => void;
}

/**
 * Tekil gelir/gider ekleme formu (bugunun tarihi + kisa not) ve secili ayin nakit akis listesi.
 */
export function ManualCashflowSection({
  todayIso,
  selectedMonth,
  allManualCashflows,
  selectedMonthEntries,
  onAddCashflow,
  onRemoveCashflow,
  onUpdateCashflow,
  onSelectMonth,
}: ManualCashflowSectionProps) {
  const [flowType, setFlowType] = useState<CashflowType>("VARIABLE_EXPENSE");
  const [category, setCategory] = useState<CashflowCategory>("FOOD");
  const [amount, setAmount] = useState("2500");
  const [flowDate, setFlowDate] = useState<string>(todayIso);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const editing = allManualCashflows.find((item) => item.id === editingId) ?? null;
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
      setNote("");
      if (flowDate.length >= 7) {
        onSelectMonth(flowDate.slice(0, 7));
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Tekil Gelir / Gider Ekle</h2>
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
            data-testid="cashflow-date-input"
            value={flowDate}
            onChange={(e) => setFlowDate(e.target.value)}
            className="input-field mt-1"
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

        <div className="pt-1 sm:col-span-2">
          <button type="submit" className="kr-btn-primary">
            Kayıt Ekle
          </button>
        </div>
      </form>

      {error ? <p className="kr-alert-error">{error}</p> : null}

      <div className="space-y-2 border-t border-slate-200 pt-3">
        <h3 className="text-xs font-semibold uppercase text-slate-500">
          {formatYearMonthTr(selectedMonth)} Nakit Akışları ({selectedMonthEntries.length})
        </h3>
        {selectedMonthEntries.length === 0 ? (
          <p className="text-sm text-slate-500">Bu ay için gelir veya gider kaydı yok.</p>
        ) : (
          <ul className="space-y-2">
            {selectedMonthEntries.map((cf) => {
              const isFromTemplate = cf.id.startsWith("rec:");
              return (
                <li
                  key={cf.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-900">
                      <span>{CATEGORY_LABELS[cf.category]}</span>
                      <span className="kr-tabular text-xs text-slate-500">({cf.flowDate})</span>
                      {isFromTemplate ? (
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                          Tekrarlayan
                        </span>
                      ) : null}
                    </p>
                    <p className="kr-tabular text-xs text-slate-600">
                      {cf.flowType === "INCOME" ? "Gelir" : "Gider"}:{" "}
                      <MaskedAmount amount={cf.amount} currency="TRY" className="kr-tabular" />
                    </p>
                    {cf.note ? <p className="mt-0.5 text-xs text-slate-500">{cf.note}</p> : null}
                  </div>
                  {isFromTemplate ? (
                    <span className="text-[11px] text-slate-400">Şablondan</span>
                  ) : (
                    <RecordActions
                      editLabel={`${CATEGORY_LABELS[cf.category]} kaydını düzenle`}
                      deleteLabel={`${CATEGORY_LABELS[cf.category]} kaydını sil`}
                      editTestId={`cashflow-edit-${cf.id}`}
                      deleteTestId={`cashflow-delete-${cf.id}`}
                      onEdit={() => setEditingId(cf.id)}
                      onDelete={() => onRemoveCashflow(cf.id)}
                    />
                  )}
                </li>
              );
            })}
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
  );
}
