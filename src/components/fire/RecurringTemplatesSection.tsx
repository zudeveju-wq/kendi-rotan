"use client";

import React, { useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import { tr } from "@/content/tr";
import {
  resolveTemplateAmountForMonth,
  type DecimalInput,
  type RecurringCashflowTemplate,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import { cashflowCategoryLabel, formatYearMonthTr } from "./cashflowLabels";
import {
  findCustomCashflowCategory,
  type CustomCashflowCategory,
  type CustomCategoryFlow,
} from "./customCashflowCategories";
import { RecurringTemplateSheet } from "./RecurringTemplateSheet";

export interface RecurringTemplatesSectionProps {
  templates: RecurringCashflowTemplate[];
  selectedMonth: string;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  onAddTemplate?: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
  onReviseTemplate?: (templateId: string, effectiveFromMonth: string, newAmount: DecimalInput) => boolean | void;
  onToggleTemplate?: (templateId: string) => void;
  onRemoveTemplate?: (templateId: string) => void;
  onOpenAddSheet?: () => void;
  embedded?: boolean;
}

/**
 * Aylik tekrarlayan gelir/gider sablonlari liste gorunumu.
 * Ekleme ve zam/guncelleme islemleri cekmece (RecurringTemplateSheet) uzerinden yapilir.
 */
export function RecurringTemplatesSection({
  templates,
  selectedMonth,
  customCategories = [],
  onAddCustomCategory,
  onAddTemplate,
  onReviseTemplate,
  onToggleTemplate,
  onRemoveTemplate,
  onOpenAddSheet,
  embedded = false,
}: RecurringTemplatesSectionProps) {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [revisingTemplate, setRevisingTemplate] = useState<RecurringCashflowTemplate | null>(null);

  const openCreate = onOpenAddSheet ?? (onAddTemplate ? () => setIsCreateOpen(true) : undefined);

  const body = (
    <>
      {!embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Aylık Tekrarlayan Gelir / Gider Şablonları
            </h2>
            <p className="text-xs text-slate-500">
              Maaş, kira ve düzenli faturaları şablon olarak tanımlayın. Zam veya tutar güncellemesi
              geçmiş ayları bozmadan seçtiğiniz yeni aydan itibaren uygulanır.
            </p>
          </div>
          {openCreate ? (
            <button
              type="button"
              onClick={openCreate}
              data-testid="recurring-open-add-sheet-btn"
              className="kr-btn-primary min-h-[48px] shrink-0"
            >
              + Şablon Ekle
            </button>
          ) : null}
        </div>
      ) : null}

      {templates.length === 0 ? (
        <EmptyStateCard
          testId="recurring-templates-empty"
          title={tr.emptyStates.recurringTemplatesEmpty}
          description={tr.emptyStates.recurringTemplatesHint}
          actionLabel={openCreate ? "+ Şablon Ekle" : undefined}
          onAction={openCreate}
          actionTestId="recurring-empty-add-btn"
          compact
        />
      ) : (
        <ul className="space-y-2">
          {templates.map((tpl) => {
            const activeAmount = resolveTemplateAmountForMonth(tpl, selectedMonth);
            const customCat = findCustomCashflowCategory(tpl.category, customCategories);
            return (
              <li
                key={tpl.id}
                data-testid={`recurring-item-${tpl.id}`}
                className="rounded-md border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{tpl.title}</span>
                      <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                        {customCat ? (
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: customCat.color }}
                            aria-hidden="true"
                          />
                        ) : null}
                        {cashflowCategoryLabel(tpl.category, customCategories)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Her ayın {tpl.dayOfMonth}. günü · Başlangıç: {formatYearMonthTr(tpl.startMonth)}
                      </span>
                      {!tpl.active ? (
                        <span className="kr-tone-gold rounded border px-1.5 py-0.5 text-[11px] font-medium">
                          Duraklatıldı
                        </span>
                      ) : null}
                    </div>
                    <p className="kr-tabular mt-1 text-xs text-slate-600">
                      {formatYearMonthTr(selectedMonth)} Tutarı:{" "}
                      {activeAmount ? (
                        <strong className="text-slate-900">
                          <MaskedAmount amount={activeAmount} currency={tpl.currency} />
                        </strong>
                      ) : (
                        <span className="text-slate-500">Bu ayda geçerli değil</span>
                      )}
                      {tpl.revisions.length > 1 ? (
                        <span className="ml-2 text-[11px] text-slate-500">
                          ({tpl.revisions.length} dönem güncellemesi)
                        </span>
                      ) : null}
                    </p>
                    {tpl.note ? <p className="mt-0.5 text-xs text-slate-500">Not: {tpl.note}</p> : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onReviseTemplate ? (
                      <button
                        type="button"
                        data-testid={`recurring-revise-btn-${tpl.id}`}
                        onClick={() => setRevisingTemplate(tpl)}
                        className="kr-touch-btn min-h-[48px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100"
                      >
                        Zam / Güncelle
                      </button>
                    ) : null}
                    {onToggleTemplate ? (
                      <button
                        type="button"
                        onClick={() => onToggleTemplate(tpl.id)}
                        className="kr-touch-btn min-h-[48px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {tpl.active ? "Duraklat" : "Aktifleştir"}
                      </button>
                    ) : null}
                    {onRemoveTemplate ? (
                      <button
                        type="button"
                        data-testid={`recurring-delete-btn-${tpl.id}`}
                        onClick={() => onRemoveTemplate(tpl.id)}
                        className="kr-touch-btn kr-tone-negative min-h-[48px] rounded border px-2.5 py-1 text-xs font-medium"
                      >
                        Sil
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {isCreateOpen && onAddTemplate ? (
        <RecurringTemplateSheet
          mode="create"
          selectedMonth={selectedMonth}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onClose={() => setIsCreateOpen(false)}
          onAddTemplate={onAddTemplate}
        />
      ) : null}

      {revisingTemplate && onReviseTemplate ? (
        <RecurringTemplateSheet
          mode="revise"
          template={revisingTemplate}
          selectedMonth={selectedMonth}
          onClose={() => setRevisingTemplate(null)}
          onReviseTemplate={onReviseTemplate}
        />
      ) : null}
    </>
  );

  if (embedded) {
    return (
      <div
        aria-label={tr.cashflow.recurringSectionAria}
        data-testid="recurring-templates-section"
        className="space-y-3"
      >
        {body}
      </div>
    );
  }

  return (
    <section
      aria-label={tr.cashflow.recurringSectionAria}
      data-testid="recurring-templates-section"
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-4"
    >
      {body}
    </section>
  );
}
