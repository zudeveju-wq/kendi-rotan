"use client";

import React, { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { buildCategoryBreakdown, type CashflowSummary } from "@/core/finance";
import {
  cashflowCategoryLabel,
  expenseCategoryColor,
  formatYearMonthTr,
  incomeCategoryColor,
} from "./cashflowLabels";
import type { CustomCashflowCategory } from "./customCashflowCategories";

export interface CashflowCategoryBreakdownCardProps {
  selectedMonth: string;
  selectedMonthSummary: CashflowSummary;
  customCategories: ReadonlyArray<CustomCashflowCategory>;
  masked: boolean;
}

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

function clampSharePct(raw: string): Decimal {
  try {
    const d = new Decimal(raw);
    if (!d.isFinite() || d.lte(ZERO)) return ZERO;
    return d.gt(HUNDRED) ? HUNDRED : d;
  } catch {
    return ZERO;
  }
}

/**
 * Seçili ayın Kategori Dağılımı kartı.
 * Gelir ve gider sekmelerinde her iki gizlilik modunda gerçek yüzde ve tutarlı çubuk genişliği gösterir.
 */
export function CashflowCategoryBreakdownCard({
  selectedMonth,
  selectedMonthSummary,
  customCategories,
  masked,
}: CashflowCategoryBreakdownCardProps) {
  const [breakdownMode, setBreakdownMode] = useState<"EXPENSE" | "INCOME">("EXPENSE");

  const expenseBreakdown = useMemo(
    () => buildCategoryBreakdown(selectedMonthSummary.expenseByCategory),
    [selectedMonthSummary.expenseByCategory],
  );
  const incomeBreakdown = useMemo(
    () => buildCategoryBreakdown(selectedMonthSummary.incomeByCategory),
    [selectedMonthSummary.incomeByCategory],
  );
  const activeBreakdown = breakdownMode === "EXPENSE" ? expenseBreakdown : incomeBreakdown;

  return (
    <section
      aria-label="Kategori Dağılımı"
      data-testid="cashflow-category-breakdown-card"
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Kategori Dağılımı</h3>
          <p className="text-xs text-slate-500">{formatYearMonthTr(selectedMonth)}</p>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setBreakdownMode("EXPENSE")}
            className={`kr-touch-btn min-h-[48px] px-4 rounded-md border text-xs font-medium ${
              breakdownMode === "EXPENSE"
                ? "kr-chip-active"
                : "border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
          >
            Giderler
          </button>
          <button
            type="button"
            onClick={() => setBreakdownMode("INCOME")}
            className={`kr-touch-btn min-h-[48px] px-4 rounded-md border text-xs font-medium ${
              breakdownMode === "INCOME"
                ? "kr-chip-active"
                : "border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
          >
            Gelirler
          </button>
        </div>
      </div>

      {activeBreakdown.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          Bu ay için {breakdownMode === "EXPENSE" ? "gider" : "gelir"} kategorisi kaydı yok.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {activeBreakdown.map((item) => {
            const pctWidth = `${clampSharePct(item.sharePct).toString()}%`;
            const barColor =
              breakdownMode === "EXPENSE"
                ? expenseCategoryColor(item.category, customCategories)
                : incomeCategoryColor(item.category, customCategories);
            return (
              <li key={item.category} data-category={item.category} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-800">
                    <span
                      className="inline-block h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: barColor }}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {cashflowCategoryLabel(item.category, customCategories)}
                    </span>
                  </span>
                  <span className="kr-tabular shrink-0 whitespace-nowrap text-slate-700">
                    <MaskedAmount amount={item.amount} currency="TRY" forcePrivate={masked} />{" "}
                    <span className="text-slate-500">
                      (
                      <MaskedMetric
                        value={item.sharePct}
                        isPercentage
                        maskWhenPrivate={false}
                        forcePrivate={masked}
                      />
                      )
                    </span>
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full"
                    style={{ height: "100%", width: pctWidth, backgroundColor: barColor }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
