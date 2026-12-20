"use client";

import React, { useState } from "react";
import { RecordEditSheet } from "@/components/records/recordUi";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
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
  cashflowCategoryLabel,
  getQuickCashflowTags,
  resolveCategoryAutoFixedType,
  resolveQuickCashflowNote,
  type QuickCashflowTag,
} from "./cashflowLabels";
import type { CustomCashflowCategory, CustomCategoryFlow } from "./customCashflowCategories";
import { QuickCategoryTagRow } from "./QuickCategoryTagRow";
import { validateLinkedCashflowAndTemplatePreflight } from "@/components/dashboard/recurringCashflowCommit";

export interface CashflowAddSheetProps {
  defaultDate: string;
  initialFlowType?: CashflowType;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  onClose: () => void;
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onAddCashflowWithRecurringTemplate?: (
    cashflow: Omit<CashflowEntryInput, "id">,
    template: Omit<RecurringCashflowTemplateInput, "id">,
  ) => void;
  onAddedMonth?: (month: string) => void;
  onSwitchToDebt?: () => void;
  modeSwitch?: React.ReactNode;
}

function resolveDefaultDayOfMonth(isoDate: string): string {
  const parsed = Number(isoDate.slice(8, 10));
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 31) {
    return String(parsed);
  }
  return "1";
}

/**
 * Tekil gelir/gider kaydı eklemek için 3 saniyelik hızlı etiket destekli Drawer / Bottom Sheet formu.
 */
export function CashflowAddSheet({
  defaultDate,
  initialFlowType = "VARIABLE_EXPENSE",
  customCategories = [],
  onAddCustomCategory,
  onClose,
  onAddCashflow,
  onAddCashflowWithRecurringTemplate,
  onAddedMonth,
  onSwitchToDebt,
  modeSwitch,
}: CashflowAddSheetProps) {
  const initialIsIncome = isIncomeFlowType(initialFlowType);
  const initialTags = getQuickCashflowTags(initialIsIncome);
  const initialCategory: string =
    initialTags[0]?.category ?? (initialIsIncome ? "SALARY" : "FOOD");
  const initialAutoPreset = resolveCategoryAutoFixedType(initialCategory as CashflowCategory);
  const [flowType, setFlowType] = useState<CashflowType>(
    initialAutoPreset ? initialAutoPreset.flowType : initialFlowType,
  );
  const [autoFixedActive, setAutoFixedActive] = useState<boolean>(Boolean(initialAutoPreset));
  const [selectedTagId, setSelectedTagId] = useState<string | null>(initialTags[0]?.id ?? null);
  const [category, setCategory] = useState<string>(initialCategory);
  const [amount, setAmount] = useState("");
  const [flowDate, setFlowDate] = useState<string>(defaultDate);
  const [note, setNote] = useState("");
  const [repeatMonthly, setRepeatMonthly] = useState(false);
  const [repeatDay, setRepeatDay] = useState<string>(() => resolveDefaultDayOfMonth(defaultDate));
  const [repeatDayTouched, setRepeatDayTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();
  const isIncome = isIncomeFlowType(flowType);
  const isFixedType = flowType === "FIXED_INCOME" || flowType === "FIXED_EXPENSE";
  const showRepeat = Boolean(onAddCashflowWithRecurringTemplate);

  const availableCategories = isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const activeFlow: CustomCategoryFlow = isIncome ? "INCOME" : "EXPENSE";
  const flowCustomCategories = customCategories.filter((item) => item.flow === activeFlow);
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
      return;
    }
    setFlowType(next);
    setAutoFixedActive(false);
  };

  const applyCategoryFlowType = (nextCategory: string) => {
    const preset = resolveCategoryAutoFixedType(nextCategory as CashflowCategory);
    if (preset) {
      setFlowType(preset.flowType);
      setAutoFixedActive(true);
    } else if (autoFixedActive) {
      setFlowType(isIncome ? "INCOME" : "VARIABLE_EXPENSE");
      setAutoFixedActive(false);
    }
  };

  const handleSelectTag = (tag: QuickCashflowTag) => {
    setSelectedTagId(tag.id);
    setCategory(tag.category);
    applyCategoryFlowType(tag.category);
  };

  const handleSelectCustomCategory = (custom: CustomCashflowCategory) => {
    setSelectedTagId(null);
    setCategory(custom.id);
    if (autoFixedActive) {
      setFlowType(isIncome ? "INCOME" : "VARIABLE_EXPENSE");
      setAutoFixedActive(false);
    }
  };

  const handleCategoryChange = (nextCategory: string) => {
    setCategory(nextCategory);
    const matched = quickTags.find((tag) => tag.category === nextCategory) ?? null;
    setSelectedTagId(matched?.id ?? null);
    applyCategoryFlowType(nextCategory);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const effectiveDate = flowDate.trim() || defaultDate;
    const resolvedNote = resolveQuickCashflowNote(note, selectedTag, category, customCategories);
    try {
      runGuarded(() => {
        const autoPreset = resolveCategoryAutoFixedType(category as CashflowCategory);
        const recurring = (showRepeat && repeatMonthly) || isFixedType || Boolean(autoPreset?.isRecurring);
        const cashflowInput: Omit<CashflowEntryInput, "id"> = {
          flowType,
          category,
          amount,
          currency: "TRY",
          flowDate: effectiveDate,
          ...(recurring ? { isRecurring: true } : {}),
          note: resolvedNote,
        };
        if (showRepeat && repeatMonthly && onAddCashflowWithRecurringTemplate) {
          const rawDay = Number(repeatDay);
          const fallbackDay = Number(effectiveDate.slice(8, 10));
          const resolvedDay = Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 31 ? rawDay : Number.isInteger(fallbackDay) && fallbackDay >= 1 && fallbackDay <= 31 ? fallbackDay : 1;
          const templateInput: Omit<RecurringCashflowTemplateInput, "id"> = {
            title: resolvedNote,
            flowType,
            category,
            amount,
            currency: "TRY",
            dayOfMonth: resolvedDay,
            startMonth: effectiveDate.slice(0, 7),
            note: resolvedNote,
          };
          validateLinkedCashflowAndTemplatePreflight(cashflowInput, templateInput);
          onAddCashflowWithRecurringTemplate(cashflowInput, templateInput);
        } else {
          onAddCashflow(cashflowInput);
        }
        if (isVersionWriteBlocked()) return;
        if (effectiveDate.length >= 7) onAddedMonth?.(effectiveDate.slice(0, 7));
        onClose();
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <RecordEditSheet
      title="Gelir / Gider Ekle"
      subtitle="Bu ayın nakit akışına işlenir."
      testId="cashflow-add-sheet"
      onClose={onClose}
      closeButtonVariant="icon"
    >
      {modeSwitch ?? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <p>Tutar yaz, kategori etiketine dokun ve kaydet — tarih bugüne hazırdır.</p>
          {onSwitchToDebt ? (
            <button
              type="button"
              data-testid="cashflow-switch-to-debt-btn"
              onClick={() => {
                onClose();
                onSwitchToDebt();
              }}
              className="min-h-[36px] shrink-0 font-semibold underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
            >
              Taksitli alışveriş mi? Borç &amp; Taksit ekle
            </button>
          ) : null}
        </div>
      )}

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
            className={`kr-filter-chip w-full ${!isIncome ? "is-selected" : ""}`}
          >
            Gider
          </button>
          <button
            type="button"
            data-testid="cashflow-quick-income-btn"
            aria-pressed={isIncome}
            onClick={() => handleFlowTypeChange(isFixedType ? "FIXED_INCOME" : "INCOME")}
            className={`kr-filter-chip w-full ${isIncome ? "is-selected" : ""}`}
          >
            Gelir
          </button>
        </div>

        <label className="block text-xs text-slate-600 sm:col-span-2">
          Tutar (TL)
          <input
            type="text"
            inputMode="decimal"
            placeholder="Örn: 1500,00"
            data-testid="cashflow-amount-input"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              if (error) setError(null);
            }}
            className="input-field kr-tabular mt-1 text-base font-semibold"
          />
        </label>

        <QuickCategoryTagRow
          flow={activeFlow}
          builtInTags={quickTags}
          customCategories={customCategories}
          selectedTagId={selectedTagId}
          selectedCategory={category}
          onSelectBuiltInTag={handleSelectTag}
          onSelectCustomCategory={handleSelectCustomCategory}
          onAddCustomCategory={onAddCustomCategory}
        />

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
            onChange={(e) => handleCategoryChange(e.target.value)}
            data-testid="cashflow-category-select"
            className="input-field mt-1"
          >
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
            {flowCustomCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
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
            onChange={(e) => {
              const nextDate = e.target.value;
              setFlowDate(nextDate);
              if (!repeatDayTouched) {
                setRepeatDay(resolveDefaultDayOfMonth(nextDate));
              }
            }}
            className="input-field kr-tabular mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Kısa Not (opsiyonel)
          <input
            type="text"
            maxLength={120}
            data-testid="cashflow-note-input"
            placeholder={
              selectedTag
                ? `Boş bırakılırsa "${selectedTag.label}" yazılır`
                : `Boş bırakılırsa "${cashflowCategoryLabel(category, customCategories)}" yazılır`
            }
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        {showRepeat ? (
          <div className="space-y-2 sm:col-span-2">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                data-testid="cashflow-repeat-monthly"
                checked={repeatMonthly}
                onChange={(e) => setRepeatMonthly(e.target.checked)}
              />
              Her ay tekrarla (düzenli şablon oluştur)
            </label>
            {repeatMonthly ? (
              <label className="block text-xs text-slate-600">
                Ayın Günü (1-31)
                <input
                  type="number"
                  min={1}
                  max={31}
                  data-testid="cashflow-repeat-day-input"
                  value={repeatDay}
                  onChange={(e) => {
                    setRepeatDayTouched(true);
                    setRepeatDay(e.target.value);
                  }}
                  className="input-field kr-tabular mt-1 w-28"
                />
              </label>
            ) : null}
          </div>
        ) : null}

        {error ? <p role="alert" className="kr-alert-error sm:col-span-2">{error}</p> : null}

        <div className="pt-1 sm:col-span-2">
          <button type="submit" disabled={isSubmitting} data-testid="cashflow-submit-btn" className="kr-btn-primary w-full">
            Kayıt Ekle
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}
