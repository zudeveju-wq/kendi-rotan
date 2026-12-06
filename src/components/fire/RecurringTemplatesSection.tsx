"use client";

import React, { useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import { tr } from "@/content/tr";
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
import { CASHFLOW_TYPE_OPTIONS, cashflowCategoryLabel, formatYearMonthTr } from "./cashflowLabels";

export interface RecurringTemplatesSectionProps {
  templates: RecurringCashflowTemplate[];
  selectedMonth: string;
  onAddTemplate: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
  onReviseTemplate: (templateId: string, effectiveFromMonth: string, newAmount: DecimalInput) => void;
  onToggleTemplate: (templateId: string) => void;
  onRemoveTemplate: (templateId: string) => void;
}

/**
 * Aylik tekrarlayan gelir/gider sablonlari yonetim bolumu.
 * Zam veya tutar guncellemesinde gecmis aylari bozmadan yalnizca secilen aydan itibaren gecerli olur.
 */
export function RecurringTemplatesSection({
  templates,
  selectedMonth,
  onAddTemplate,
  onReviseTemplate,
  onToggleTemplate,
  onRemoveTemplate,
}: RecurringTemplatesSectionProps) {
  const [title, setTitle] = useState("");
  const [flowType, setFlowType] = useState<CashflowType>("INCOME");
  const [category, setCategory] = useState<CashflowCategory>("SALARY");
  const [amount, setAmount] = useState("");
  const [dayOfMonth, setDayOfMonth] = useState("1");
  const [startMonth, setStartMonth] = useState(selectedMonth);
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [revisingId, setRevisingId] = useState<string | null>(null);
  const [revMonth, setRevMonth] = useState(selectedMonth);
  const [revAmount, setRevAmount] = useState("");
  const [revError, setRevError] = useState<string | null>(null);

  const categories = isIncomeFlowType(flowType) ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    try {
      onAddTemplate({
        title: title.trim() || cashflowCategoryLabel(category),
        flowType,
        category,
        amount,
        currency: "TRY",
        dayOfMonth: Number(dayOfMonth) || 1,
        startMonth,
        note: note.trim(),
      });
      setTitle("");
      setAmount("");
      setNote("");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Şablon eklenemedi.");
    }
  };

  const openRevision = (tpl: RecurringCashflowTemplate) => {
    const currentAmount = resolveTemplateAmountForMonth(tpl, selectedMonth);
    setRevisingId(tpl.id);
    setRevMonth(selectedMonth >= tpl.startMonth ? selectedMonth : tpl.startMonth);
    setRevAmount(currentAmount ?? tpl.revisions[tpl.revisions.length - 1]?.amount ?? "");
    setRevError(null);
  };

  const handleSaveRevision = (e: React.FormEvent, templateId: string) => {
    e.preventDefault();
    setRevError(null);
    try {
      onReviseTemplate(templateId, revMonth, revAmount);
      setRevisingId(null);
    } catch (err) {
      setRevError(err instanceof Error ? err.message : "Tutar güncellenemedi.");
    }
  };

  return (
    <section
      aria-label="Aylık Tekrarlayan Şablonlar"
      data-testid="recurring-templates-section"
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-4"
    >
      <div>
        <h2 className="text-base font-semibold text-slate-900">
          Aylık Tekrarlayan Gelir / Gider Şablonları
        </h2>
        <p className="text-xs text-slate-500">
          Maaş, kira ve düzenli faturaları şablon olarak tanımlayın. Zam veya tutar güncellemesi
          geçmiş ayları bozmadan seçtiğiniz yeni aydan itibaren uygulanır.
        </p>
      </div>

      <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs text-slate-600">
          Başlık
          <input
            type="text"
            placeholder="örn. Aylık Maaş, Ev Kirası"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            data-testid="recurring-title-input"
            className="input-field mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Tür
          <select
            value={flowType}
            onChange={(e) => {
              const next = e.target.value as CashflowType;
              setFlowType(next);
              setCategory(isIncomeFlowType(next) ? "SALARY" : "HOUSING");
            }}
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
            onChange={(e) => setCategory(e.target.value as CashflowCategory)}
            className="input-field mt-1"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cashflowCategoryLabel(cat)}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          Tutar (TL)
          <input
            type="text"
            inputMode="decimal"
            placeholder="85000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            data-testid="recurring-amount-input"
            className="input-field mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600">
          Başlangıç Ayı
          <input
            type="month"
            value={startMonth}
            onChange={(e) => setStartMonth(e.target.value)}
            data-testid="recurring-start-month-input"
            className="input-field mt-1"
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
            className="input-field mt-1"
          />
        </label>

        <label className="block text-xs text-slate-600 sm:col-span-2">
          Kısa Not (opsiyonel)
          <input
            type="text"
            maxLength={120}
            placeholder="örn. Net maaş, site aidatı dahil"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="input-field mt-1"
          />
        </label>

        <div className="flex items-end">
          <button type="submit" data-testid="recurring-add-btn" className="kr-btn-primary w-full">
            + Şablon Ekle
          </button>
        </div>
      </form>

      {formError ? <p className="kr-alert-error">{formError}</p> : null}

      {templates.length === 0 ? (
        <EmptyStateCard
          testId="recurring-templates-empty"
          title={tr.emptyStates.recurringTemplatesEmpty}
          description={tr.emptyStates.recurringTemplatesHint}
          compact
        />
      ) : (
        <ul className="space-y-2 border-t border-slate-200 pt-3">
          {templates.map((tpl) => {
            const activeAmount = resolveTemplateAmountForMonth(tpl, selectedMonth);
            const isRevising = revisingId === tpl.id;
            return (
              <li
                key={tpl.id}
                data-testid={`recurring-item-${tpl.id}`}
                className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{tpl.title}</span>
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                        {cashflowCategoryLabel(tpl.category)}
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
                    <button
                      type="button"
                      data-testid={`recurring-revise-btn-${tpl.id}`}
                      onClick={() => (isRevising ? setRevisingId(null) : openRevision(tpl))}
                      className="kr-touch-btn rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100"
                    >
                      Zam / Güncelle
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTemplate(tpl.id)}
                      className="kr-touch-btn rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {tpl.active ? "Duraklat" : "Aktifleştir"}
                    </button>
                    <button
                      type="button"
                      data-testid={`recurring-delete-btn-${tpl.id}`}
                      onClick={() => onRemoveTemplate(tpl.id)}
                      className="kr-touch-btn kr-tone-negative rounded border px-2.5 py-1 text-xs font-medium"
                    >
                      Sil
                    </button>
                  </div>
                </div>

                {isRevising ? (
                  <form
                    onSubmit={(e) => handleSaveRevision(e, tpl.id)}
                    className="grid gap-2 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-3"
                  >
                    <label className="block text-xs text-slate-600">
                      Geçerlilik Ayı (ve sonrası)
                      <input
                        type="month"
                        value={revMonth}
                        min={tpl.startMonth}
                        onChange={(e) => setRevMonth(e.target.value)}
                        data-testid={`recurring-rev-month-${tpl.id}`}
                        className="input-field mt-1"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Yeni Tutar (TL)
                      <input
                        type="text"
                        inputMode="decimal"
                        value={revAmount}
                        onChange={(e) => setRevAmount(e.target.value)}
                        data-testid={`recurring-rev-amount-${tpl.id}`}
                        className="input-field mt-1"
                      />
                    </label>
                    <div className="flex items-end gap-2">
                      <button type="submit" className="kr-btn-primary flex-1">
                        Uygula
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevisingId(null)}
                        className="kr-touch-btn rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
                      >
                        İptal
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 sm:col-span-3">
                      Önceki aylardaki tutarlar korunur; yeni tutar yalnızca {formatYearMonthTr(revMonth)}{" "}
                      ve sonraki aylara yansır.
                    </p>
                    {revError ? <p className="kr-alert-error sm:col-span-3">{revError}</p> : null}
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
