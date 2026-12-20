"use client";

import React, { useState } from "react";
import type { CashflowEditPatch } from "@/components/dashboard/recordTypes";
import type {
  CashflowEntry,
  DecimalInput,
  RecurringCashflowTemplate,
  RecurringCashflowTemplateInput,
} from "@/core/finance";
import type { CustomCashflowCategory, CustomCategoryFlow } from "./customCashflowCategories";
import { ManualCashflowSection } from "./ManualCashflowSection";
import { RecurringTemplatesSection } from "./RecurringTemplatesSection";
import { RecurringTemplateSheet } from "./RecurringTemplateSheet";

export interface BudgetUnifiedListCardProps {
  selectedMonth: string;
  allManualCashflows: CashflowEntry[];
  selectedMonthEntries: CashflowEntry[];
  recurringTemplates: RecurringCashflowTemplate[];
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  onRemoveCashflow: (id: string) => void;
  onUpdateCashflow: (id: string, patch: CashflowEditPatch) => void;
  onOpenAddCashflowSheet: () => void;
  onAddRecurringTemplate?: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
  onReviseRecurringTemplate?: (
    templateId: string,
    effectiveFromMonth: string,
    newAmount: DecimalInput,
  ) => boolean | void;
  onToggleRecurringTemplate?: (templateId: string) => void;
  onRemoveRecurringTemplate?: (templateId: string) => void;
}

/**
 * Seçili ayın işlemleri ve düzenli şablonları tek kartta, 2'li geçişle sunan birleşik liste kartı.
 */
export function BudgetUnifiedListCard({
  selectedMonth,
  allManualCashflows,
  selectedMonthEntries,
  recurringTemplates,
  customCategories = [],
  onAddCustomCategory,
  onRemoveCashflow,
  onUpdateCashflow,
  onOpenAddCashflowSheet,
  onAddRecurringTemplate,
  onReviseRecurringTemplate,
  onToggleRecurringTemplate,
  onRemoveRecurringTemplate,
}: BudgetUnifiedListCardProps) {
  const [listTab, setListTab] = useState<"month" | "recurring">("month");
  const [isCreateTemplateOpen, setIsCreateTemplateOpen] = useState(false);

  const hasRecurringSupport =
    Boolean(
      onAddRecurringTemplate &&
        onReviseRecurringTemplate &&
        onToggleRecurringTemplate &&
        onRemoveRecurringTemplate,
    ) || recurringTemplates.length > 0;

  return (
    <section
      aria-label="Bütçe işlemleri ve düzenli şablonlar"
      data-testid="budget-unified-list-card"
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Bütçe listesi görünümü"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={listTab === "month"}
            data-testid="budget-list-tab-month"
            onClick={() => setListTab("month")}
            className={`kr-touch-btn min-h-[48px] rounded-md px-3 text-xs font-semibold transition-colors ${
              listTab === "month"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Bu Ayın İşlemleri ({selectedMonthEntries.length})
          </button>

          {hasRecurringSupport ? (
            <button
              type="button"
              role="tab"
              aria-selected={listTab === "recurring"}
              data-testid="budget-list-tab-recurring"
              onClick={() => setListTab("recurring")}
              className={`kr-touch-btn min-h-[48px] rounded-md px-3 text-xs font-semibold transition-colors ${
                listTab === "recurring"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Düzenli Şablonlar ({recurringTemplates.length})
            </button>
          ) : null}
        </div>

        {listTab === "month" ? (
          <button
            type="button"
            onClick={onOpenAddCashflowSheet}
            data-testid="cashflow-list-add-btn"
            className="kr-touch-btn min-h-[48px] shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            + Kayıt Ekle
          </button>
        ) : onAddRecurringTemplate ? (
          <button
            type="button"
            onClick={() => setIsCreateTemplateOpen(true)}
            data-testid="recurring-open-add-sheet-btn"
            className="kr-touch-btn min-h-[48px] shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            + Şablon Ekle
          </button>
        ) : null}
      </div>

      {listTab === "month" ? (
        <ManualCashflowSection
          embedded
          selectedMonth={selectedMonth}
          allManualCashflows={allManualCashflows}
          selectedMonthEntries={selectedMonthEntries}
          recurringTemplates={recurringTemplates}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onRemoveCashflow={onRemoveCashflow}
          onUpdateCashflow={onUpdateCashflow}
          onOpenAddSheet={onOpenAddCashflowSheet}
        />
      ) : (
        <RecurringTemplatesSection
          embedded
          templates={recurringTemplates}
          selectedMonth={selectedMonth}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onAddTemplate={onAddRecurringTemplate}
          onReviseTemplate={onReviseRecurringTemplate}
          onToggleTemplate={onToggleRecurringTemplate}
          onRemoveTemplate={onRemoveRecurringTemplate}
          onOpenAddSheet={
            onAddRecurringTemplate ? () => setIsCreateTemplateOpen(true) : undefined
          }
        />
      )}

      {isCreateTemplateOpen && onAddRecurringTemplate ? (
        <RecurringTemplateSheet
          mode="create"
          selectedMonth={selectedMonth}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onClose={() => setIsCreateTemplateOpen(false)}
          onAddTemplate={onAddRecurringTemplate}
        />
      ) : null}
    </section>
  );
}
