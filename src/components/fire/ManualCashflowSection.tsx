"use client";

import React, { useState } from "react";
import { tr } from "@/content/tr";
import { isDebtPaymentCashflowId } from "@/components/dashboard/debtWrites";
import { findLinkedRecurringTemplate } from "@/components/dashboard/linkedCashflowDateGuard";
import type { CashflowEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import { RecordActions } from "@/components/records/recordUi";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import {
  normalizeCashflowType,
  type CashflowEntry,
  type RecurringCashflowTemplate,
} from "@/core/finance";
import { CASHFLOW_TYPE_OPTIONS, cashflowCategoryLabel, formatYearMonthTr } from "./cashflowLabels";
import type { CustomCashflowCategory, CustomCategoryFlow } from "./customCashflowCategories";

function cashflowFlowLabel(flowType: string): string {
  try {
    const normalized = normalizeCashflowType(flowType);
    return CASHFLOW_TYPE_OPTIONS.find((option) => option.value === normalized)?.label ?? "Gider";
  } catch {
    return "Gider";
  }
}

export interface ManualCashflowSectionProps {
  selectedMonth: string;
  allManualCashflows: CashflowEntry[];
  selectedMonthEntries: CashflowEntry[];
  recurringTemplates?: ReadonlyArray<RecurringCashflowTemplate>;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  onRemoveCashflow: (id: string) => void;
  onUpdateCashflow: (id: string, patch: CashflowEditPatch) => void;
  onOpenAddSheet?: () => void;
  embedded?: boolean;
}

/**
 * Secili ayin nakit akis listesi (tekil ve tekrarlayan kayitlar) ile duzenleme/silme islemleri.
 */
export function ManualCashflowSection({
  selectedMonth,
  allManualCashflows,
  selectedMonthEntries,
  recurringTemplates = [],
  customCategories = [],
  onAddCustomCategory,
  onRemoveCashflow,
  onUpdateCashflow,
  onOpenAddSheet,
  embedded = false,
}: ManualCashflowSectionProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = allManualCashflows.find((item) => item.id === editingId) ?? null;
  const editingLinkedTemplate = editing
    ? findLinkedRecurringTemplate(recurringTemplates, editing.id)
    : null;

  const content = (
    <>
      {!embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase text-slate-500">
            {formatYearMonthTr(selectedMonth)} Nakit Akışları ({selectedMonthEntries.length})
          </h3>
          {onOpenAddSheet ? (
            <button
              type="button"
              onClick={onOpenAddSheet}
              data-testid="cashflow-list-add-btn"
              className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              + Tekil Kayıt Ekle
            </button>
          ) : null}
        </div>
      ) : null}

      {selectedMonthEntries.length === 0 ? (
        <EmptyStateCard
          testId="cashflow-month-empty"
          title={tr.emptyStates.cashflowMonthEmpty}
          description={tr.emptyStates.cashflowMonthHint}
          actionLabel={onOpenAddSheet ? tr.emptyStates.cashflowAddCta : undefined}
          onAction={onOpenAddSheet}
          actionTestId="cashflow-empty-add-btn"
          compact
        />
      ) : (
        <ul className="space-y-2">
          {selectedMonthEntries.map((cf) => {
            const isFromTemplate = cf.id.startsWith("rec:");
            const isDebtPayment = isDebtPaymentCashflowId(cf.id);
            const categoryLabel = cashflowCategoryLabel(cf.category, customCategories);
            const hasDebtTitle = isDebtPayment && Boolean(cf.note?.trim());
            const primaryTitle = hasDebtTitle ? cf.note!.trim() : categoryLabel;
            return (
              <li
                key={cf.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-3"
              >
                <div data-cashflow-main className="min-w-[12rem] flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-900">
                    <span>{primaryTitle}</span>
                    {hasDebtTitle ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        {categoryLabel}
                      </span>
                    ) : null}
                    <span className="kr-tabular text-xs text-slate-500">({cf.flowDate})</span>
                  </p>
                  <p className="kr-tabular text-xs text-slate-600">
                    {cashflowFlowLabel(cf.flowType)}:{" "}
                    <MaskedAmount amount={cf.amount} currency="TRY" className="kr-tabular" />
                  </p>
                  {!hasDebtTitle && cf.note ? (
                    <p className="mt-0.5 text-xs text-slate-500">{cf.note}</p>
                  ) : null}
                </div>
                <div data-cashflow-side className="ml-auto flex shrink-0 items-center justify-end gap-2">
                  {isDebtPayment ? (
                    <span
                      data-testid={`cashflow-debt-badge-${cf.id}`}
                      className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700"
                    >
                      Borç Ödemesi
                    </span>
                  ) : cf.isRecurring || isFromTemplate ? (
                    <span className="kr-tone-accent rounded border px-1.5 py-0.5 text-[10px] font-semibold">
                      Tekrarlayan
                    </span>
                  ) : null}
                  {isFromTemplate ? (
                    <span className="text-[11px] text-slate-400">Şablondan</span>
                  ) : (
                    <RecordActions
                      editLabel={`${primaryTitle} kaydını düzenle`}
                      deleteLabel={`${primaryTitle} kaydını sil`}
                      editTestId={`cashflow-edit-${cf.id}`}
                      deleteTestId={`cashflow-delete-${cf.id}`}
                      onEdit={() => setEditingId(cf.id)}
                      onDelete={() => onRemoveCashflow(cf.id)}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing ? (
        <CashflowEditSheet
          entry={editing}
          linkedStartMonth={editingLinkedTemplate?.startMonth}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onClose={() => setEditingId(null)}
          onSave={(patch) => onUpdateCashflow(editing.id, patch)}
        />
      ) : null}
    </>
  );

  if (embedded) {
    return (
      <div
        aria-label={tr.cashflow.manualSectionAria}
        data-testid="manual-cashflow-list-section"
        className="space-y-3"
      >
        {content}
      </div>
    );
  }

  return (
    <section
      aria-label={tr.cashflow.manualSectionAria}
      data-testid="manual-cashflow-list-section"
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
    >
      {content}
    </section>
  );
}
