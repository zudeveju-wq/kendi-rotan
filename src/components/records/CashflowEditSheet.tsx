"use client";

import React, { useState } from "react";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isIncomeFlowType,
  type CashflowCategory,
  type CashflowEntry,
  type CashflowType,
} from "@/core/finance";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import type { CashflowEditPatch } from "@/components/dashboard/recordTypes";
import {
  CASHFLOW_TYPE_OPTIONS,
  CATEGORY_LABELS,
  getQuickCashflowTags,
} from "@/components/fire/cashflowLabels";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { QuickCategoryTagRow } from "@/components/fire/QuickCategoryTagRow";
import { PrivateNumberInput, RecordEditSheet, pickDraft } from "./recordUi";

export function CashflowEditSheet({
  entry,
  customCategories = [],
  onAddCustomCategory,
  onClose,
  onSave,
}: {
  entry: CashflowEntry;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory;
  onClose: () => void;
  onSave: (patch: CashflowEditPatch) => void;
}) {
  const { isPrivacyMode } = usePrivacy();
  const [flowType, setFlowType] = useState<CashflowType>(entry.flowType);
  const [category, setCategory] = useState<string>(entry.category);
  const [flowDate, setFlowDate] = useState(entry.flowDate);
  const [amount, setAmount] = useState(isPrivacyMode ? "" : entry.amount);
  const [note, setNote] = useState(entry.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const isIncome = isIncomeFlowType(flowType);
  const activeFlow: CustomCategoryFlow = isIncome ? "INCOME" : "EXPENSE";
  const categories = isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const flowCustomCategories = customCategories.filter((item) => item.flow === activeFlow);
  const quickTags = getQuickCashflowTags(isIncome);
  const selectedTagId = quickTags.find((tag) => tag.category === category)?.id ?? null;

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      onSave({
        flowType,
        category: category as CashflowCategory,
        flowDate,
        amount: pickDraft(amount, entry.amount, isPrivacyMode),
        currency: "TRY",
        note: note.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt güncellenemedi.");
    }
  };

  return (
    <RecordEditSheet title="Gelir-gider kaydını düzenle" testId="cashflow-edit-sheet" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          Tür
          <select
            className="input-field mt-1 w-full"
            value={flowType}
            onChange={(event) => {
              const next = event.target.value as CashflowType;
              setFlowType(next);
              setCategory(isIncomeFlowType(next) ? "SALARY" : "FOOD");
            }}
          >
            {CASHFLOW_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <QuickCategoryTagRow
          flow={activeFlow}
          builtInTags={quickTags}
          customCategories={customCategories}
          selectedTagId={selectedTagId}
          selectedCategory={category}
          onSelectBuiltInTag={(tag) => setCategory(tag.category)}
          onSelectCustomCategory={(cat) => setCategory(cat.id)}
          onAddCustomCategory={onAddCustomCategory}
        />
        <label className="block text-xs text-slate-600">
          Kategori
          <select className="input-field mt-1 w-full" value={category} onChange={(event) => setCategory(event.target.value)}>
            {categories.map((item) => (
              <option key={item} value={item}>
                {CATEGORY_LABELS[item]}
              </option>
            ))}
            {flowCustomCategories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <PrivateNumberInput label="Tutar (TL)" value={amount} masked={isPrivacyMode} testId="cashflow-edit-amount" onChange={setAmount} />
        <label className="block text-xs text-slate-600">
          Tarih
          <input
            className="input-field kr-tabular mt-1 w-full"
            type="date"
            data-testid="cashflow-edit-date"
            value={flowDate}
            onChange={(event) => setFlowDate(event.target.value)}
          />
        </label>
        <label className="block text-xs text-slate-600 sm:col-span-2">
          Kısa Not
          <input
            className="input-field mt-1 w-full"
            type="text"
            maxLength={120}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {error ? <p className="kr-alert-error sm:col-span-2">{error}</p> : null}
        <button type="submit" className="kr-btn-primary" data-testid="cashflow-edit-save">
          Kaydet
        </button>
      </form>
    </RecordEditSheet>
  );
}
