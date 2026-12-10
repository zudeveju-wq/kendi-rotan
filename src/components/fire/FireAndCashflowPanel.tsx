"use client";

import React, { useMemo, useState } from "react";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { tr } from "@/content/tr";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import type { CashflowEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { PrivateNumberInput } from "@/components/records/recordUi";
import {
  buildFireProgressSeries,
  groupCashflowsByMonth,
  mergeManualAndRecurringCashflows,
  sanitizeSeriesPoints,
  shiftYearMonth,
  summarizeCashflows,
  type CashflowEntry,
  type CashflowEntryInput,
  type DecimalInput,
  type RecurringCashflowTemplate,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import { CashflowAddSheet } from "./CashflowAddSheet";
import { CashflowBarAndCategoryCard } from "./CashflowBarAndCategoryCard";
import { FireMilestonesCard } from "./FireMilestonesCard";
import {
  formatYearMonthTr,
  percentInputToRatio,
  resolveOpeningBudgetMonth,
  ratioToPercentInput,
} from "./cashflowLabels";
import { ManualCashflowSection } from "./ManualCashflowSection";
import { RecurringTemplatesSection } from "./RecurringTemplatesSection";

export interface FireAndCashflowPanelProps {
  annualExpense: string;
  expectedRealReturn: string;
  currentPortfolio?: string;
  monthlyContribution?: string;
  withdrawalRate?: string;
  monthlyIncome?: string;
  cashflows: CashflowEntry[];
  recurringTemplates?: RecurringCashflowTemplate[];
  onUpdateFireSettings: (patch: {
    annualExpense?: string;
    expectedRealReturn?: string;
  }) => void;
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onRemoveCashflow: (id: string) => void;
  onUpdateCashflow: (id: string, patch: CashflowEditPatch) => void;
  onAddRecurringTemplate?: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
  onReviseRecurringTemplate?: (
    templateId: string,
    effectiveFromMonth: string,
    newAmount: DecimalInput,
  ) => void;
  onToggleRecurringTemplate?: (templateId: string) => void;
  onRemoveRecurringTemplate?: (templateId: string) => void;
}

/**
 * FIRE hedef ayarlari (% reel getiri girisi), ay secici, tekrarlayan gelir-gider sablonlari,
 * Gelir/Gider/Net sutun grafigi ve kategori dagilimini yoneten butce paneli.
 */
export function FireAndCashflowPanel({
  annualExpense,
  expectedRealReturn,
  currentPortfolio = "0",
  monthlyContribution = "0",
  withdrawalRate = "0.04",
  monthlyIncome,
  cashflows,
  recurringTemplates = [],
  onUpdateFireSettings,
  onAddCashflow,
  onRemoveCashflow,
  onUpdateCashflow,
  onAddRecurringTemplate,
  onReviseRecurringTemplate,
  onToggleRecurringTemplate,
  onRemoveRecurringTemplate,
}: FireAndCashflowPanelProps) {
  const { isPrivacyMode } = usePrivacy();
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const currentMonth = todayIso.slice(0, 7);

  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    resolveOpeningBudgetMonth(cashflows, recurringTemplates, currentMonth),
  );
  const [isCashflowSheetOpen, setIsCashflowSheetOpen] = useState(false);
  const [annualExpenseDraft, setAnnualExpenseDraft] = useState<string>("");
  const [realReturnPctDraft, setRealReturnPctDraft] = useState<string>(() =>
    ratioToPercentInput(expectedRealReturn),
  );

  const chartMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    for (let offset = -5; offset <= 0; offset += 1) {
      monthsSet.add(shiftYearMonth(selectedMonth, offset));
    }
    for (const cf of cashflows) {
      monthsSet.add(cf.flowDate.slice(0, 7));
    }
    return Array.from(monthsSet).sort();
  }, [cashflows, selectedMonth]);

  const mergedAllCashflows = useMemo(
    () => mergeManualAndRecurringCashflows(cashflows, recurringTemplates, chartMonths),
    [cashflows, recurringTemplates, chartMonths],
  );

  const monthlySummaries = useMemo(
    () => groupCashflowsByMonth(mergedAllCashflows, "TRY"),
    [mergedAllCashflows],
  );

  const selectedMonthEntries = useMemo(
    () => mergedAllCashflows.filter((cf) => cf.flowDate.startsWith(selectedMonth)),
    [mergedAllCashflows, selectedMonth],
  );

  const selectedMonthSummary = useMemo(
    () => summarizeCashflows(selectedMonthEntries, { currency: "TRY" }),
    [selectedMonthEntries],
  );

  const fireSeries = useMemo(() => {
    try {
      return buildFireProgressSeries({
        annualExpense,
        currentPortfolio,
        monthlyContribution,
        withdrawalRate,
        expectedRealReturn,
        ...(monthlyIncome !== undefined ? { monthlyIncome } : {}),
      });
    } catch {
      return sanitizeSeriesPoints([]);
    }
  }, [annualExpense, currentPortfolio, expectedRealReturn, monthlyContribution, monthlyIncome, withdrawalRate]);

  const handleAnnualExpenseChange = (raw: string) => {
    setAnnualExpenseDraft(raw);
    if (isPrivacyMode && raw.trim() === "") {
      return;
    }
    onUpdateFireSettings({ annualExpense: raw });
  };

  const handleRealReturnPctChange = (raw: string) => {
    setRealReturnPctDraft(raw);
    const ratio = percentInputToRatio(raw);
    if (ratio !== null) {
      onUpdateFireSettings({ expectedRealReturn: ratio });
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{tr.planning.fireSettingsTitle}</h2>
          <p className="text-xs text-slate-500">
            {tr.planning.fireSettingsSubtitle}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <PrivateNumberInput
            label={tr.planning.annualExpenseLabel}
            value={isPrivacyMode ? annualExpenseDraft : annualExpense}
            masked={isPrivacyMode}
            testId="fire-annual-expense-input"
            onChange={handleAnnualExpenseChange}
          />
          <label className="block text-xs text-slate-600">
            {tr.planning.expectedRealReturnLabel}
            <input
              type="text"
              inputMode="decimal"
              data-testid="real-return-pct-input"
              placeholder="5"
              value={realReturnPctDraft}
              onChange={(e) => handleRealReturnPctChange(e.target.value)}
              className="input-field kr-tabular mt-1"
            />
          </label>
        </div>
      </section>

      <FireMilestonesCard
        annualExpense={annualExpense}
        currentPortfolio={currentPortfolio}
        monthlyContribution={monthlyContribution}
        expectedRealReturn={expectedRealReturn}
        withdrawalRate={withdrawalRate}
        monthlyIncome={monthlyIncome}
        asOfIsoDate={todayIso}
      />

      {!fireSeries.isEmpty ? (
        <FinancialChartCard
          title={tr.overview.fireProjectionTitle}
          series={fireSeries}
          currency="TRY"
        />
      ) : null}

      <section
        aria-label={tr.cashflow.monthlyBudgetAria}
        data-testid="monthly-budget-header"
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:flex-nowrap lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">
              {tr.cashflow.monthlyBudgetTitlePrefix} — {formatYearMonthTr(selectedMonth)}
            </h2>
            <p className="text-xs text-slate-500">
              {tr.cashflow.monthlyBudgetSubtitle}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-nowrap">
            <button
              type="button"
              aria-label={tr.common.prevMonthAria}
              data-testid="month-prev-btn"
              onClick={() => setSelectedMonth((m) => shiftYearMonth(m, -1))}
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              ←
            </button>
            <input
              type="month"
              aria-label={tr.common.monthPickerAria}
              data-testid="budget-month-picker"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="input-field kr-tabular w-auto min-w-0 py-1.5 text-xs"
            />
            <button
              type="button"
              aria-label={tr.common.nextMonthAria}
              data-testid="month-next-btn"
              onClick={() => setSelectedMonth((m) => shiftYearMonth(m, 1))}
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              →
            </button>
            {selectedMonth !== currentMonth ? (
              <button
                type="button"
                onClick={() => setSelectedMonth(currentMonth)}
                className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {tr.common.thisMonth}
              </button>
            ) : null}
            <button
              type="button"
              data-testid="budget-add-cashflow-btn"
              onClick={() => setIsCashflowSheetOpen(true)}
              className="kr-btn-primary shrink-0 whitespace-nowrap"
            >
              {tr.cashflow.addCashflowBtn}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.incomeLabel}</p>
            <p className="kr-tabular mt-1 text-base font-semibold" style={{ color: "var(--positive-text)" }}>
              <MaskedAmount amount={selectedMonthSummary.totalIncome} currency="TRY" />
            </p>
          </div>
          <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.expenseLabel}</p>
            <p className="kr-tabular mt-1 text-base font-semibold" style={{ color: "var(--negative-text)" }}>
              <MaskedAmount amount={selectedMonthSummary.totalExpense} currency="TRY" />
            </p>
          </div>
          <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.netCashflowLabel}</p>
            <p className="kr-tabular mt-1 text-base font-semibold text-slate-900">
              <MaskedAmount amount={selectedMonthSummary.netCashflow} currency="TRY" />
            </p>
          </div>
          <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.savingsRateLabel}</p>
            <p className="kr-tabular mt-1 text-base font-semibold text-slate-900">
              <MaskedMetric value={selectedMonthSummary.savingsRatePct} isPercentage maskWhenPrivate={false} />
            </p>
          </div>
        </div>
      </section>

      <ManualCashflowSection
        selectedMonth={selectedMonth}
        allManualCashflows={cashflows}
        selectedMonthEntries={selectedMonthEntries}
        onRemoveCashflow={onRemoveCashflow}
        onUpdateCashflow={onUpdateCashflow}
        onOpenAddSheet={() => setIsCashflowSheetOpen(true)}
      />

      <CashflowBarAndCategoryCard
        monthlySummaries={monthlySummaries}
        selectedMonth={selectedMonth}
        selectedMonthSummary={selectedMonthSummary}
        onSelectMonth={setSelectedMonth}
      />

      {onAddRecurringTemplate &&
      onReviseRecurringTemplate &&
      onToggleRecurringTemplate &&
      onRemoveRecurringTemplate ? (
        <RecurringTemplatesSection
          templates={recurringTemplates}
          selectedMonth={selectedMonth}
          onAddTemplate={onAddRecurringTemplate}
          onReviseTemplate={onReviseRecurringTemplate}
          onToggleTemplate={onToggleRecurringTemplate}
          onRemoveTemplate={onRemoveRecurringTemplate}
        />
      ) : null}

      {isCashflowSheetOpen ? (
        <CashflowAddSheet
          defaultDate={todayIso}
          onClose={() => setIsCashflowSheetOpen(false)}
          onAddCashflow={onAddCashflow}
          onAddRecurringTemplate={onAddRecurringTemplate}
          onAddedMonth={setSelectedMonth}
        />
      ) : null}
    </div>
  );
}
