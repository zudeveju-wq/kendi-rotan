"use client";

import React from "react";
import { CATEGORY_LABELS, formatYearMonthTr } from "@/components/fire/cashflowLabels";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import { DEBT_NOTE_MAX_LEN, EXPENSE_CATEGORIES, isValidIsoDate } from "@/core/finance";

export interface DebtFormOptionsProps {
  isCreditCard?: boolean;
  firstDueDate: string;
  onFirstDueDateChange: (value: string) => void;
  todayIso: string;
  categoryId: string;
  onCategoryIdChange: (value: string) => void;
  expenseCustomCategories: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  newCategoryName: string;
  onNewCategoryNameChange: (value: string) => void;
  onAddInlineCategory: () => void;
  includeInNetWorth: boolean;
  onIncludeInNetWorthChange: (value: boolean) => void;
  autoPayEnabled: boolean;
  onAutoPayEnabledChange: (value: boolean) => void;
  autoPostToCashflow: boolean;
  onAutoPostToCashflowChange: (value: boolean) => void;
  note: string;
  onNoteChange: (value: string) => void;
}

function buildFirstDueHint(firstDueDate: string, todayIso: string, isCreditCard = false): string {
  const trimmed = firstDueDate.trim();
  if (!trimmed || !isValidIsoDate(trimmed)) {
    return isCreditCard
      ? "Seçilirse ekstre son ödeme günü olarak kaydedilir."
      : "Seçilirse ayın günü otomatik belirlenir.";
  }
  const day = Number(trimmed.slice(8, 10));
  const monthLabel = formatYearMonthTr(trimmed.slice(0, 7));
  if (isCreditCard) {
    return `Son ödeme: ${day} ${monthLabel}`;
  }
  if (trimmed > todayIso) {
    return `Her ayın ${day}. günü · ${monthLabel}'den başlar`;
  }
  return `Her ayın ${day}. günü · ${monthLabel} dahil edilir`;
}

export function DebtFormOptions({
  isCreditCard = false,
  firstDueDate,
  onFirstDueDateChange,
  todayIso,
  categoryId,
  onCategoryIdChange,
  expenseCustomCategories,
  onAddCustomCategory,
  newCategoryName,
  onNewCategoryNameChange,
  onAddInlineCategory,
  includeInNetWorth,
  onIncludeInNetWorthChange,
  autoPayEnabled,
  onAutoPayEnabledChange,
  autoPostToCashflow,
  onAutoPostToCashflowChange,
  note,
  onNoteChange,
}: DebtFormOptionsProps) {
  return (
    <>
      <div className="min-w-0">
        <label className="block text-xs text-slate-600">
          {isCreditCard ? "Son Ödeme Tarihi (opsiyonel)" : "Sonraki / İlk Ödeme Tarihi (opsiyonel)"}
          <input
            type="date"
            data-testid="debt-first-due-date-input"
            value={firstDueDate}
            onChange={(e) => onFirstDueDateChange(e.target.value)}
            className="kr-input kr-tabular mt-1"
          />
        </label>
        <p data-testid="debt-first-due-hint" className="mt-1 text-[11px] text-slate-500">
          {buildFirstDueHint(firstDueDate, todayIso, isCreditCard)}
        </p>
      </div>

      <label className="block text-xs text-slate-600">
        Gider Kategorisi
        <select
          value={categoryId}
          onChange={(e) => onCategoryIdChange(e.target.value)}
          data-testid="debt-category-select"
          className="kr-input mt-1"
        >
          {EXPENSE_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS[cat]}
            </option>
          ))}
          {expenseCustomCategories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      </label>

      {onAddCustomCategory ? (
        <div className="flex items-end gap-2 sm:col-span-2">
          <label className="min-w-0 flex-1 text-xs text-slate-600">
            Yeni Özel Gider Kategorisi
            <input
              type="text"
              maxLength={32}
              placeholder="Örn: Mobilya"
              value={newCategoryName}
              onChange={(e) => onNewCategoryNameChange(e.target.value)}
              className="kr-input mt-1"
            />
          </label>
          <button
            type="button"
            onClick={onAddInlineCategory}
            className="kr-btn-secondary min-h-[48px] shrink-0 px-3 text-xs"
          >
            + Kategori
          </button>
        </div>
      ) : null}

      <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700 sm:col-span-2">
        <label className="flex min-h-[36px] items-center gap-2">
          <input
            type="checkbox"
            checked={includeInNetWorth}
            onChange={(e) => onIncludeInNetWorthChange(e.target.checked)}
          />
          Net varlık hesabından düş
        </label>
        {!isCreditCard ? (
          <>
            <label className="flex min-h-[36px] items-center gap-2">
              <input
                type="checkbox"
                checked={autoPayEnabled}
                onChange={(e) => onAutoPayEnabledChange(e.target.checked)}
              />
              Ödeme gününde taksiti otomatik düş
            </label>
            {autoPayEnabled ? (
              <label className="flex min-h-[36px] items-start gap-2 pl-5">
                <input
                  type="checkbox"
                  checked={autoPostToCashflow}
                  onChange={(e) => onAutoPostToCashflowChange(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Bu otomatik taksiti giderlere de yaz (aynı harcamayı elle eklediyseniz kapalı tutun)
                </span>
              </label>
            ) : null}
          </>
        ) : null}
      </div>

      <label className="block text-xs text-slate-600 sm:col-span-2">
        Not (opsiyonel)
        <input
          type="text"
          maxLength={DEBT_NOTE_MAX_LEN}
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          className="kr-input mt-1"
        />
      </label>
    </>
  );
}
