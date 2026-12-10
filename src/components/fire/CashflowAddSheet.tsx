"use client";

import React, { useState } from "react";
import { RecordEditSheet } from "@/components/records/recordUi";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isIncomeFlowType,
  type CashflowCategory,
  type CashflowEntryInput,
  type CashflowType,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import {
  CASHFLOW_TYPE_OPTIONS,
  CATEGORY_LABELS,
  getQuickCashflowTags,
  resolveCategoryAutoFixedType,
  resolveQuickCashflowNote,
  type QuickCashflowTag,
} from "./cashflowLabels";

export interface CashflowAddSheetProps {
  defaultDate: string;
  initialFlowType?: CashflowType;
  onClose: () => void;
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onAddRecurringTemplate?: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
  onAddedMonth?: (month: string) => void;
}

/**
 * Tekil gelir/gider kaydı eklemek için 3 saniyelik hızlı etiket destekli Drawer / Bottom Sheet formu.
 */
export function CashflowAddSheet({
  defaultDate,
  initialFlowType = "VARIABLE_EXPENSE",
  onClose,
  onAddCashflow,
  onAddRecurringTemplate,
  onAddedMonth,
}: CashflowAddSheetProps) {
  const initialIsIncome = isIncomeFlowType(initialFlowType);
  const initialTags = getQuickCashflowTags(initialIsIncome);
  const initialCategory: CashflowCategory =
    initialTags[0]?.category ?? (initialIsIncome ? "SALARY" : "FOOD");
  const initialAutoPreset = resolveCategoryAutoFixedType(initialCategory);
  const [flowType, setFlowType] = useState<CashflowType>(
    initialAutoPreset ? initialAutoPreset.flowType : initialFlowType,
  );
  const [autoFixedActive, setAutoFixedActive] = useState<boolean>(Boolean(initialAutoPreset));
  const [selectedTagId, setSelectedTagId] = useState<string | null>(initialTags[0]?.id ?? null);
  const [category, setCategory] = useState<CashflowCategory>(initialCategory);
  const [amount, setAmount] = useState("2500");
  const [flowDate, setFlowDate] = useState<string>(defaultDate);
  const [note, setNote] = useState("");
  const [repeatMonthly, setRepeatMonthly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();
  const isIncome = isIncomeFlowType(flowType);
  const isFixedType = flowType === "FIXED_INCOME" || flowType === "FIXED_EXPENSE";
  const showRepeat = isFixedType && Boolean(onAddRecurringTemplate);

  const availableCategories = isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const quickTags = getQuickCashflowTags(isIncome);
  const selectedTag = quickTags.find((tag) => tag.id === selectedTagId) ?? null;

  const handleFlowTypeChange = (next: CashflowType) => {
    const nextIsIncome = isIncomeFlowType(next);
    const nextTags = getQuickCashflowTags(nextIsIncome);
    if (nextIsIncome !== isIncome) {
      const nextCat = nextTags[0]?.category ?? (nextIsIncome ? "SALARY" : "FOOD");
      const preset = resolveCategoryAutoFixedType(nextCat);
      const resolvedFlowType = preset ? preset.flowType : next;
      setFlowType(resolvedFlowType);
      setAutoFixedActive(Boolean(preset));
      setSelectedTagId(nextTags[0]?.id ?? null);
      setCategory(nextCat);
      if (resolvedFlowType !== "FIXED_INCOME" && resolvedFlowType !== "FIXED_EXPENSE") {
        setRepeatMonthly(false);
      }
      return;
    }
    setFlowType(next);
    setAutoFixedActive(false);
    if (next !== "FIXED_INCOME" && next !== "FIXED_EXPENSE") {
      setRepeatMonthly(false);
    }
  };

  const applyCategoryFlowType = (nextCategory: CashflowCategory) => {
    const preset = resolveCategoryAutoFixedType(nextCategory);
    if (preset) {
      setFlowType(preset.flowType);
      setAutoFixedActive(true);
    } else if (autoFixedActive) {
      setFlowType(isIncome ? "INCOME" : "VARIABLE_EXPENSE");
      setAutoFixedActive(false);
      setRepeatMonthly(false);
    }
  };

  const handleSelectTag = (tag: QuickCashflowTag) => {
    setSelectedTagId(tag.id);
    setCategory(tag.category);
    applyCategoryFlowType(tag.category);
  };

  const handleCategoryChange = (nextCategory: CashflowCategory) => {
    setCategory(nextCategory);
    const matched = quickTags.find((tag) => tag.category === nextCategory) ?? null;
    setSelectedTagId(matched?.id ?? null);
    applyCategoryFlowType(nextCategory);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const effectiveDate = flowDate.trim() || defaultDate;
    const resolvedNote = resolveQuickCashflowNote(note, selectedTag, category);
    try {
      runGuarded(() => {
        if (showRepeat && repeatMonthly && onAddRecurringTemplate) {
          const day = Number(effectiveDate.slice(8, 10));
          onAddRecurringTemplate({
            title: resolvedNote,
            flowType,
            category,
            amount,
            currency: "TRY",
            dayOfMonth: Number.isInteger(day) && day >= 1 ? day : 1,
            startMonth: effectiveDate.slice(0, 7),
            note: resolvedNote,
          });
        } else {
          const autoPreset = resolveCategoryAutoFixedType(category);
          const recurring = isFixedType || Boolean(autoPreset?.isRecurring);
          onAddCashflow({
            flowType,
            category,
            amount,
            currency: "TRY",
            flowDate: effectiveDate,
            ...(recurring ? { isRecurring: true } : {}),
            note: resolvedNote,
          });
        }
        if (effectiveDate.length >= 7) {
          onAddedMonth?.(effectiveDate.slice(0, 7));
        }
        onClose();
      });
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
        Tutar yaz, kategori etiketine dokun ve kaydet — tarih bugüne hazırdır.
      </p>

      <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-2">
        <div
          role="group"
          aria-label="Hızlı gelir veya gider seçimi"
          className="grid grid-cols-2 gap-2 sm:col-span-2"
        >
          <button
            type="button"
            data-testid="cashflow-quick-expense-btn"
            aria-pressed={!isIncome}
            onClick={() => handleFlowTypeChange(isFixedType ? "FIXED_EXPENSE" : "VARIABLE_EXPENSE")}
            className={`kr-touch-target rounded-md border px-3 text-sm font-semibold ${
              !isIncome ? "kr-chip-active" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            Gider
          </button>
          <button
            type="button"
            data-testid="cashflow-quick-income-btn"
            aria-pressed={isIncome}
            onClick={() => handleFlowTypeChange(isFixedType ? "FIXED_INCOME" : "INCOME")}
            className={`kr-touch-target rounded-md border px-3 text-sm font-semibold ${
              isIncome ? "kr-chip-active" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            Gelir
          </button>
        </div>

        <label className="block text-xs text-slate-600 sm:col-span-2">
          Tutar (TL)
          <input
            type="text"
            inputMode="decimal"
            data-testid="cashflow-amount-input"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="input-field kr-tabular mt-1 text-base font-semibold"
          />
        </label>

        <div className="space-y-1.5 sm:col-span-2">
          <span className="block text-xs text-slate-600">Hızlı Kategori Etiketleri</span>
          <div
            role="group"
            aria-label="Hızlı kategori etiketleri"
            data-testid="cashflow-quick-tags"
            className="flex flex-wrap gap-1.5"
          >
            {quickTags.map((tag) => {
              const active = selectedTagId === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  data-testid={`cashflow-tag-${tag.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectTag(tag)}
                  className={`kr-touch-target rounded-full border px-3 text-xs font-semibold ${
                    active
                      ? "kr-chip-active"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {tag.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block text-xs text-slate-600">
          Tür
          <select
            value={flowType}
            onChange={(e) => handleFlowTypeChange(e.target.value as CashflowType)}
            data-testid="cashflow-type-select"
            className="input-field mt-1"
          >
            {CASHFLOW_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Kategori
          <select
            value={category}
            onChange={(e) => handleCategoryChange(e.target.value as CashflowCategory)}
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
          Tarih
          <input
            type="date"
            data-testid="cashflow-date-input"
            value={flowDate}
            onChange={(e) => setFlowDate(e.target.value)}
            className="input-field kr-tabular mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Kısa Not (opsiyonel)
          <input
            type="text"
            maxLength={120}
            data-testid="cashflow-note-input"
            placeholder={selectedTag ? `Boş bırakılırsa "${selectedTag.label}" yazılır` : "örn. Market alışverişi"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        {showRepeat ? (
          <label className="flex items-center gap-2 text-xs text-slate-700 sm:col-span-2">
            <input
              type="checkbox"
              data-testid="cashflow-repeat-monthly"
              checked={repeatMonthly}
              onChange={(e) => setRepeatMonthly(e.target.checked)}
            />
            Her ay otomatik tekrarla (düzenli şablon oluştur)
          </label>
        ) : null}

        {error ? <p className="kr-alert-error sm:col-span-2">{error}</p> : null}

        <div className="flex flex-wrap justify-end gap-2 pt-1 sm:col-span-2">
          <button
            type="button"
            onClick={onClose}
            className="kr-touch-btn rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
          >
            Vazgeç
          </button>
          <button type="submit" disabled={isSubmitting} data-testid="cashflow-submit-btn" className="kr-btn-primary">
            Kayıt Ekle
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}
