"use client";

import React, { useState } from "react";
import { RecordEditSheet } from "@/components/records/recordUi";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { VERSION_STALE_BLOCK_MESSAGE, isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isIncomeFlowType,
  resolveTemplateAmountForMonth,
  type CashflowCategory,
  type CashflowType,
  type DecimalInput,
  type RecurringCashflowTemplate,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import {
  CASHFLOW_TYPE_OPTIONS,
  cashflowCategoryLabel,
  formatYearMonthTr,
  getQuickCashflowTags,
} from "./cashflowLabels";
import type { CustomCashflowCategory, CustomCategoryFlow } from "./customCashflowCategories";
import { QuickCategoryTagRow } from "./QuickCategoryTagRow";

export type RecurringTemplateSheetProps =
  | {
      mode: "create";
      selectedMonth: string;
      customCategories?: ReadonlyArray<CustomCashflowCategory>;
      onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
      onClose: () => void;
      onAddTemplate: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
    }
  | {
      mode: "revise";
      template: RecurringCashflowTemplate;
      selectedMonth: string;
      customCategories?: ReadonlyArray<CustomCashflowCategory>;
      onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
      onClose: () => void;
      onReviseTemplate: (templateId: string, effectiveFromMonth: string, newAmount: DecimalInput) => boolean | void;
    };

/**
 * Düzenli gelir/gider şablonu oluşturma ve zam/tutar güncelleme çekmecesi.
 */
export function RecurringTemplateSheet(props: RecurringTemplateSheetProps) {
  if (props.mode === "revise") {
    return <ReviseTemplateForm {...props} />;
  }
  return <CreateTemplateForm {...props} />;
}

function CreateTemplateForm({
  selectedMonth,
  customCategories = [],
  onAddCustomCategory,
  onClose,
  onAddTemplate,
}: Extract<RecurringTemplateSheetProps, { mode: "create" }>) {
  const [title, setTitle] = useState("");
  const [flowType, setFlowType] = useState<CashflowType>("INCOME");
  const [category, setCategory] = useState<string>("SALARY");
  const [amount, setAmount] = useState("");
  const [dayOfMonth, setDayOfMonth] = useState("1");
  const [startMonth, setStartMonth] = useState(selectedMonth);
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();

  const isIncome = isIncomeFlowType(flowType);
  const activeFlow: CustomCategoryFlow = isIncome ? "INCOME" : "EXPENSE";
  const categories = isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const flowCustomCategories = customCategories.filter((item) => item.flow === activeFlow);
  const quickTags = getQuickCashflowTags(isIncome);
  const selectedTagId = quickTags.find((tag) => tag.category === category)?.id ?? null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    runGuarded(() => {
      try {
        onAddTemplate({
          title: title.trim() || cashflowCategoryLabel(category, customCategories),
          flowType,
          category: category as CashflowCategory,
          amount,
          currency: "TRY",
          dayOfMonth: Number(dayOfMonth) || 1,
          startMonth,
          note: note.trim(),
        });
        if (!isVersionWriteBlocked()) onClose();
      } catch (err) {
        setFormError(err instanceof Error ? err.message : "Şablon eklenemedi.");
      }
    });
  };

  return (
    <RecordEditSheet
      title="Yeni Düzenli Şablon Ekle"
      testId="recurring-template-sheet"
      closeButtonVariant="icon"
      onClose={onClose}
    >
      <p className="text-xs text-slate-500">
        Maaş, kira ve düzenli faturaları şablon olarak tanımlayın; her ay otomatik hesaplansın.
      </p>
      <form onSubmit={handleSubmit} className="space-y-3">
        <label className="block text-xs text-slate-600">
          Başlık
          <input
            type="text"
            placeholder="örn. Aylık Maaş, Ev Kirası"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            data-testid="recurring-title-input"
            className="input-field mt-1 w-full"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-600">
            Tür
            <select
              value={flowType}
              onChange={(e) => {
                const next = e.target.value as CashflowType;
                setFlowType(next);
                setCategory(isIncomeFlowType(next) ? "SALARY" : "HOUSING");
              }}
              data-testid="recurring-type-select"
              className="input-field mt-1 w-full"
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
              onChange={(e) => setCategory(e.target.value)}
              data-testid="recurring-category-select"
              className="input-field mt-1 w-full"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cashflowCategoryLabel(cat, customCategories)}
                </option>
              ))}
              {flowCustomCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
        </div>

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

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-600">
            Tutar (TL)
            <input
              type="text"
              inputMode="decimal"
              placeholder="85000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              data-testid="recurring-amount-input"
              className="input-field kr-tabular mt-1 w-full"
            />
          </label>

          <label className="block text-xs text-slate-600">
            Ayın Günü (1-31)
            <input
              type="number"
              min={1}
              max={31}
              value={dayOfMonth}
              onChange={(e) => setDayOfMonth(e.target.value)}
              data-testid="recurring-day-input"
              className="input-field kr-tabular mt-1 w-full"
            />
          </label>
        </div>

        <label className="block text-xs text-slate-600">
          Başlangıç Ayı
          <input
            type="month"
            value={startMonth}
            onChange={(e) => setStartMonth(e.target.value)}
            data-testid="recurring-start-month-input"
            className="input-field kr-tabular mt-1 w-full"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Kısa Not (opsiyonel)
          <input
            type="text"
            maxLength={120}
            placeholder="örn. Net maaş, site aidatı dahil"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            data-testid="recurring-note-input"
            className="input-field mt-1 w-full"
          />
        </label>

        {formError ? <p className="kr-alert-error">{formError}</p> : null}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="kr-touch-btn min-h-[48px] rounded-md border border-slate-300 px-4 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            İptal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            data-testid="recurring-add-btn"
            className="kr-btn-primary min-h-[48px]"
          >
            + Şablon Ekle
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}

function ReviseTemplateForm({
  template,
  selectedMonth,
  onClose,
  onReviseTemplate,
}: Extract<RecurringTemplateSheetProps, { mode: "revise" }>) {
  const initialMonth = selectedMonth >= template.startMonth ? selectedMonth : template.startMonth;
  const currentAmount =
    resolveTemplateAmountForMonth(template, selectedMonth) ??
    template.revisions[template.revisions.length - 1]?.amount ??
    "";

  const [revMonth, setRevMonth] = useState(initialMonth);
  const [revAmount, setRevAmount] = useState(currentAmount);
  const [revError, setRevError] = useState<string | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setRevError(null);
    runGuarded(() => {
      try {
        const saved = onReviseTemplate(template.id, revMonth, revAmount);
        if (saved === false || isVersionWriteBlocked()) {
          setRevError(VERSION_STALE_BLOCK_MESSAGE);
          return;
        }
        onClose();
      } catch (err) {
        setRevError(err instanceof Error ? err.message : "Tutar güncellenemedi.");
      }
    });
  };

  return (
    <RecordEditSheet
      title={`Zam / Güncelle — ${template.title}`}
      testId="recurring-revise-sheet"
      closeButtonVariant="icon"
      onClose={onClose}
    >
      <p className="text-xs text-slate-500">
        Önceki aylardaki tutarlar korunur; yeni tutar yalnızca {formatYearMonthTr(revMonth)} ve sonraki aylara yansır.
      </p>
      <form onSubmit={handleSubmit} className="space-y-3">
        <label className="block text-xs text-slate-600">
          Geçerlilik Ayı (ve sonrası)
          <input
            type="month"
            value={revMonth}
            min={template.startMonth}
            onChange={(e) => setRevMonth(e.target.value)}
            data-testid={`recurring-rev-month-${template.id}`}
            className="input-field kr-tabular mt-1 w-full"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Yeni Tutar (TL)
          <input
            type="text"
            inputMode="decimal"
            value={revAmount}
            onChange={(e) => setRevAmount(e.target.value)}
            data-testid={`recurring-rev-amount-${template.id}`}
            className="input-field kr-tabular mt-1 w-full"
          />
        </label>

        {revError ? <p className="kr-alert-error">{revError}</p> : null}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="kr-touch-btn min-h-[48px] rounded-md border border-slate-300 px-4 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            İptal
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            data-testid={`recurring-rev-submit-${template.id}`}
            className="kr-btn-primary min-h-[48px]"
          >
            Uygula
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}
