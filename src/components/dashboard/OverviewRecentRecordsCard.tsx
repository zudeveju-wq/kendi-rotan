"use client";

import React, { useMemo } from "react";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { cashflowCategoryLabel } from "@/components/fire/cashflowLabels";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { tr } from "@/content/tr";
import {
  isIncomeFlowType,
  mergeManualAndRecurringCashflows,
  shiftYearMonth,
  type CashflowEntry,
  type RecurringCashflowTemplate,
} from "@/core/finance";

export const RECENT_RECORDS_LIMIT = 5;

/**
 * Mevcut bütçe kayıtlarından bugünün tarihini aşmayan en güncel N kaydı (salt okuma) seçer.
 */
export function selectRecentCashflows(
  cashflows: ReadonlyArray<CashflowEntry>,
  limit = RECENT_RECORDS_LIMIT,
  todayIso?: string,
): ReadonlyArray<CashflowEntry> {
  if (cashflows.length === 0 || limit <= 0) return [];
  const eligible = todayIso
    ? cashflows.filter((item) => item.flowDate <= todayIso)
    : cashflows;
  return [...eligible]
    .sort((a, b) => {
      const dateCmp = b.flowDate.localeCompare(a.flowDate);
      if (dateCmp !== 0) return dateCmp;
      const updatedCmp = (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
      if (updatedCmp !== 0) return updatedCmp;
      return b.id.localeCompare(a.id);
    })
    .slice(0, limit);
}

function formatShortDateTr(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export interface OverviewRecentRecordsCardProps {
  cashflows: ReadonlyArray<CashflowEntry>;
  recurringTemplates?: ReadonlyArray<RecurringCashflowTemplate>;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onOpenBudgetTab: () => void;
  onOpenCashflowSheet?: () => void;
  todayIso?: string;
}

/**
 * Özet ekranında mevcut bütçe kayıtlarından (tekrarlayan şablonlar dahil) tarihe göre son 5 kaydı salt okuma olarak gösterir.
 * Özet Son işlemler her zaman bugüne çapalıdır; Bütçe ilk açılışta son veri bulunan aya açılabilir (`cashflowLabels.ts:194–201`), bu yüzden pencereler farklı olabilir. Şablon birleştirici Bütçe ile aynıdır; ancak Bütçe seçili ayın ileri tarihli kayıtlarını da gösterir, Özet Son işlemler yalnız bugüne kadar gerçekleşmiş kayıtları gösterir.
 */
export function OverviewRecentRecordsCard({
  cashflows,
  recurringTemplates = [],
  customCategories = [],
  onOpenBudgetTab,
  onOpenCashflowSheet,
  todayIso,
}: OverviewRecentRecordsCardProps) {
  const { isPrivacyMode } = usePrivacy();
  const resolvedTodayIso = todayIso ?? getTodayIsoDate();
  const recent = useMemo(() => {
    const currentMonth = resolvedTodayIso.slice(0, 7);
    const months: string[] = [];
    for (let offset = -5; offset <= 0; offset += 1) {
      months.push(shiftYearMonth(currentMonth, offset));
    }
    const merged =
      recurringTemplates.length > 0
        ? mergeManualAndRecurringCashflows(cashflows, recurringTemplates, months)
        : cashflows;
    return selectRecentCashflows(merged, RECENT_RECORDS_LIMIT, resolvedTodayIso);
  }, [cashflows, recurringTemplates, resolvedTodayIso]);

  return (
    <section
      aria-label={tr.overview.recentRecordsTitle}
      data-testid="overview-recent-records-card"
      data-kr-card="true"
      className="kr-card p-4 sm:p-5 space-y-3"
    >
      <div className="kr-card-head-divider flex items-end justify-between gap-2 pb-2.5">
        <div className="min-w-0">
          <p className="kr-eyebrow">{tr.overview.recentRecordsEyebrow}</p>
          <h2 className="kr-card-serif-title">{tr.overview.recentRecordsTitle}</h2>
        </div>
        <button
          type="button"
          data-testid="recent-records-see-all"
          onClick={onOpenBudgetTab}
          className="kr-text-link-btn shrink-0 whitespace-nowrap"
        >
          {tr.overview.recentRecordsSeeAll}
        </button>
      </div>

      {recent.length === 0 ? (
        <div className="space-y-1 py-2" data-testid="recent-records-empty">
          <p className="text-xs text-slate-600">{tr.overview.recentRecordsEmpty}</p>
          <button
            type="button"
            data-testid="recent-records-add-btn"
            onClick={onOpenCashflowSheet ?? onOpenBudgetTab}
            className="kr-text-link-btn inline-flex min-h-[48px] items-center text-xs"
          >
            Gelir veya gider ekle
          </button>
        </div>
      ) : (
        <ul data-testid="recent-records-list">
          {recent.map((record, index) => {
            const income = isIncomeFlowType(record.flowType);
            const categoryLabel = cashflowCategoryLabel(record.category, customCategories);
            const trimmedNote = record.note.trim();
            const hasNote = trimmedNote.length > 0;
            const title = hasNote ? trimmedNote : categoryLabel;
            const formattedDate = formatShortDateTr(record.flowDate);
            const subtitle = hasNote ? `${categoryLabel} · ${formattedDate}` : formattedDate;
            return (
              <li
                key={record.id}
                data-testid={`recent-record-item-${record.id}`}
                className={`flex items-center justify-between gap-3 py-3.5 ${index > 0 ? "kr-row-divider" : ""}`}
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
                  <p className="kr-tabular truncate text-xs text-slate-500">
                    {subtitle}
                  </p>
                </div>
                <span
                  data-testid={`recent-record-amount-${record.id}`}
                  className="kr-tabular shrink-0 whitespace-nowrap text-sm font-semibold"
                  style={{ color: income ? "var(--positive-text)" : "var(--negative-text)" }}
                >
                  {!isPrivacyMode ? (income ? "+" : "-") : ""}
                  <MaskedAmount amount={record.amount} currency={record.currency} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
