"use client";

import React, { useMemo } from "react";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { formatShortMonthTr } from "@/components/fire/cashflowLabels";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import {
  projectDebtLoadSixMonths,
  summarizeActiveDebts,
  toDecimal,
  type DebtFxRates,
  type DebtRecord,
} from "@/core/finance";

export interface OverviewDebtCardProps {
  debts: ReadonlyArray<DebtRecord>;
  usdTryRate: string;
  eurTryRate?: string;
  onOpenDebtsTab: () => void;
  todayIso?: string;
}

/**
 * Özet ekranında aktif borç özetini (toplam kalan, aylık sabit yük, aktif sayı, ilk aylık ödeme yükü)
 * Bütçe & Hedef sekmesindeki `summarizeActiveDebts` kaynağından sunar.
 */
export function OverviewDebtCard({
  debts,
  usdTryRate,
  eurTryRate,
  onOpenDebtsTab,
  todayIso,
}: OverviewDebtCardProps) {
  const resolvedTodayIso = todayIso ?? getTodayIsoDate();
  const fxRates: DebtFxRates = useMemo(
    () => ({
      TRY: "1",
      USD: usdTryRate,
      ...(eurTryRate ? { EUR: eurTryRate } : {}),
    }),
    [usdTryRate, eurTryRate],
  );

  const summary = useMemo(
    () => summarizeActiveDebts(debts, fxRates, usdTryRate),
    [debts, fxRates, usdTryRate],
  );

  const projection = useMemo(
    () => projectDebtLoadSixMonths(debts, resolvedTodayIso, fxRates, usdTryRate),
    [debts, resolvedTodayIso, fxRates, usdTryRate],
  );

  const nextInstallment = useMemo(
    () => projection.months.find((month) => toDecimal(month.totalMonthlyLoadTry).gt(0)) ?? null,
    [projection.months],
  );

  return (
    <section
      aria-label={tr.overview.debtCardTitle}
      data-testid="overview-debt-card"
      data-kr-card="true"
      className="kr-card flex flex-col justify-between space-y-3 p-4 sm:p-5"
    >
      <div className="kr-card-head-divider flex items-end justify-between gap-2 pb-2.5">
        <div className="min-w-0">
          <p className="kr-eyebrow">{tr.overview.debtCardEyebrow}</p>
          <h2 className="kr-card-serif-title">{tr.overview.debtCardTitle}</h2>
        </div>
        <button
          type="button"
          data-testid="overview-debt-go-debts"
          onClick={onOpenDebtsTab}
          className="kr-text-link-btn shrink-0 whitespace-nowrap"
        >
          {tr.overview.debtCardGoDebts}
        </button>
      </div>

      {summary.activeCount === 0 ? (
        <p data-testid="overview-debt-empty" className="py-2 text-xs text-slate-600">
          {tr.overview.debtCardEmpty}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">{tr.overview.debtCardTotalLabel}</p>
              <p
                data-testid="overview-debt-total"
                className="kr-tabular mt-0.5 text-2xl font-bold tracking-tight text-slate-900"
              >
                <MaskedAmount amount={summary.totalRemainingTry} currency="TRY" />
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">{tr.overview.debtCardActiveCountLabel}</p>
              <p
                data-testid="overview-debt-active-count"
                className="kr-tabular mt-0.5 text-sm font-semibold text-slate-900"
              >
                {summary.activeCount}
              </p>
            </div>
          </div>

          <div className="kr-row-divider grid grid-cols-2 gap-3 pt-3 text-xs">
            <div className="min-w-0">
              <p className="text-slate-500">{tr.overview.debtCardMonthlyLabel}</p>
              <p
                data-testid="overview-debt-monthly"
                className="kr-tabular mt-0.5 truncate text-sm font-semibold text-slate-900"
              >
                <MaskedAmount amount={summary.totalMonthlyPaymentTry} currency="TRY" />
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-slate-500">
                {nextInstallment
                  ? `${formatShortMonthTr(nextInstallment.yearMonth)} ödeme yükü`
                  : tr.overview.debtCardNextInstallmentLabel}
              </p>
              <p
                data-testid="overview-debt-next"
                className="kr-tabular mt-0.5 truncate text-sm font-semibold text-slate-900"
              >
                {nextInstallment ? (
                  <MaskedAmount amount={nextInstallment.totalMonthlyLoadTry} currency="TRY" />
                ) : (
                  "—"
                )}
              </p>
            </div>
          </div>

          {summary.missingFxCurrencies.length > 0 ? (
            <p
              data-testid="overview-debt-fx-warning"
              className="text-[11px]"
              style={{ color: "var(--warning-text)" }}
            >
              {summary.missingFxCurrencies.join(", ")} kuru geçici olarak alınamadığı için yaklaşık kur kullanıldı.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
