"use client";

import React from "react";
import type { ActiveMonthCashflowSummary } from "@/components/dashboard/activeMonthCashflowSummary";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import { toDecimal } from "@/core/finance";

export interface OverviewMonthCardProps {
  summary: ActiveMonthCashflowSummary;
  onOpenBudgetTab: () => void;
}

/**
 * Özet ekranında aktif ayın gelir, gider, net nakit akışı ve tasarruf oranını
 * Bütçe sekmesiyle aynı `summarizeActiveMonthCashflow` kaynağından sunar.
 */
export function OverviewMonthCard({ summary, onOpenBudgetTab }: OverviewMonthCardProps) {
  const netDec = toDecimal(summary.netCashflow);
  const incomeDec = toDecimal(summary.totalIncome);
  const totalExpense = incomeDec.minus(netDec).toFixed(2);
  const isEmpty =
    (summary.totalEntryCount ?? 0) === 0 && incomeDec.eq(0) && netDec.eq(0);

  return (
    <section
      aria-label={tr.overview.monthCardTitle}
      data-testid="overview-month-card"
      className="kr-card flex flex-col justify-between space-y-3 p-4 sm:p-5"
    >
      <div className="kr-card-head-divider flex items-end justify-between gap-2 pb-2.5">
        <div className="min-w-0">
          <p className="kr-eyebrow">{tr.overview.monthCardEyebrow}</p>
          <h2 className="kr-card-serif-title">{tr.overview.monthCardTitle}</h2>
        </div>
        <button
          type="button"
          data-testid="overview-month-go-budget"
          onClick={onOpenBudgetTab}
          className="kr-text-link-btn shrink-0 whitespace-nowrap"
        >
          {tr.overview.monthCardGoBudget}
        </button>
      </div>

      {isEmpty ? (
        <p data-testid="overview-month-empty" className="py-2 text-xs text-slate-600">
          {tr.overview.monthCardEmpty}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">{tr.overview.monthCardNetLabel}</p>
              <p
                data-testid="overview-month-net"
                className="kr-tabular mt-0.5 text-2xl font-bold tracking-tight"
                style={{
                  color: netDec.gte(0) ? "var(--positive-text)" : "var(--negative-text)",
                }}
              >
                <MaskedAmount amount={summary.netCashflow} currency="TRY" />
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">{tr.overview.monthCardSavingsLabel}</p>
              <p
                data-testid="overview-month-savings-rate"
                className="kr-tabular mt-0.5 text-sm font-semibold text-slate-900"
              >
                <MaskedMetric value={summary.savingsRatePct} isPercentage />
              </p>
            </div>
          </div>

          <div className="kr-row-divider grid grid-cols-2 gap-3 pt-3 text-xs">
            <div className="min-w-0">
              <p className="text-slate-500">{tr.overview.monthCardIncomeLabel}</p>
              <p
                data-testid="overview-month-income"
                className="kr-tabular mt-0.5 truncate text-sm font-semibold"
                style={{ color: "var(--positive-text)" }}
              >
                <MaskedAmount amount={summary.totalIncome} currency="TRY" />
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-slate-500">{tr.overview.monthCardExpenseLabel}</p>
              <p
                data-testid="overview-month-expense"
                className="kr-tabular mt-0.5 truncate text-sm font-semibold"
                style={{ color: "var(--negative-text)" }}
              >
                <MaskedAmount amount={totalExpense} currency="TRY" />
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
