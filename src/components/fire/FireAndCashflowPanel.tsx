"use client";

import React, { useMemo, useState } from "react";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { buildBudgetSavingsExplanation } from "@/components/explanation/buildExplanations";
import { CalculationInfoButton } from "@/components/explanation/CalculationInfoButton";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import type { CashflowEditPatch } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import {
  buildFireProgressSeries,
  buildMonthlyCashflowWindowSummaries,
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
import { DebtSection, type DebtSectionProps } from "@/components/debt/DebtSection";
import { BudgetUnifiedListCard } from "./BudgetUnifiedListCard";
import { CashflowAddSheet } from "./CashflowAddSheet";
import { CashflowBarAndCategoryCard } from "./CashflowBarAndCategoryCard";
import type { CustomCashflowCategory, CustomCategoryFlow } from "./customCashflowCategories";
import { FireMilestonesCard } from "./FireMilestonesCard";
import { FireSettingsSheet } from "./FireSettingsSheet";
import {
  formatYearMonthTr,
  ratioToPercentInput,
  resolveOpeningBudgetMonth,
} from "./cashflowLabels";

export interface FireAndCashflowPanelProps {
  annualExpense: string;
  expectedRealReturn: string;
  currentPortfolio?: string;
  monthlyContribution?: string;
  withdrawalRate?: string;
  monthlyIncome?: string;
  cashflows: CashflowEntry[];
  recurringTemplates?: RecurringCashflowTemplate[];
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  initialSubTab?: "budget" | "goal";
  onUpdateFireSettings: (patch: {
    annualExpense?: string;
    expectedRealReturn?: string;
  }) => void;
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onAddCashflowWithRecurringTemplate?: (
    cashflow: Omit<CashflowEntryInput, "id">,
    template: Omit<RecurringCashflowTemplateInput, "id">,
  ) => void;
  onRemoveCashflow: (id: string) => void;
  onUpdateCashflow: (id: string, patch: CashflowEditPatch) => void;
  onAddRecurringTemplate?: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
  onReviseRecurringTemplate?: (
    templateId: string,
    effectiveFromMonth: string,
    newAmount: DecimalInput,
  ) => boolean | void;
  onToggleRecurringTemplate?: (templateId: string) => void;
  onRemoveRecurringTemplate?: (templateId: string) => void;
  debtSectionProps?: DebtSectionProps;
}

/**
 * Bütçe (aylık nakit akışı + şablonlar + grafik) ve Hedef (ayarlar + 2x2 kilometre taşları + projeksiyon)
 * görünümlerini 2'li alt sekme ile sunan birleşik panel.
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
  customCategories = [],
  onAddCustomCategory,
  initialSubTab = "budget",
  onUpdateFireSettings,
  onAddCashflow,
  onAddCashflowWithRecurringTemplate,
  onRemoveCashflow,
  onUpdateCashflow,
  onAddRecurringTemplate,
  onReviseRecurringTemplate,
  onToggleRecurringTemplate,
  onRemoveRecurringTemplate,
  debtSectionProps,
}: FireAndCashflowPanelProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const currentMonth = todayIso.slice(0, 7);

  const [subTab, setSubTab] = useState<"budget" | "goal">(initialSubTab);
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    resolveOpeningBudgetMonth(cashflows, recurringTemplates, currentMonth),
  );
  const [isCashflowSheetOpen, setIsCashflowSheetOpen] = useState(false);
  const [isFireSettingsOpen, setIsFireSettingsOpen] = useState(false);

  const chartMonths = useMemo(() => {
    const months: string[] = [];
    for (let offset = -5; offset <= 0; offset += 1) {
      months.push(shiftYearMonth(selectedMonth, offset));
    }
    return months;
  }, [selectedMonth]);

  const mergedAllCashflows = useMemo(
    () => mergeManualAndRecurringCashflows(cashflows, recurringTemplates, chartMonths),
    [cashflows, recurringTemplates, chartMonths],
  );

  const monthlySummaries = useMemo(
    () => buildMonthlyCashflowWindowSummaries(cashflows, recurringTemplates, chartMonths, "TRY"),
    [cashflows, recurringTemplates, chartMonths],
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

  const realReturnPctLabel = (ratioToPercentInput(expectedRealReturn) || "0").replace(".", ",");

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Bütçe ve Hedef görünümleri"
        data-testid="budget-goal-tabs"
        className="inline-flex w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 p-1 sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "budget"}
          data-testid="budget-subtab-btn"
          onClick={() => setSubTab("budget")}
          className={`kr-touch-btn min-h-[48px] flex-1 rounded-md px-4 text-sm font-semibold transition-colors sm:flex-none ${
            subTab === "budget"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Bütçe
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "goal"}
          data-testid="goal-subtab-btn"
          onClick={() => setSubTab("goal")}
          className={`kr-touch-btn min-h-[48px] flex-1 rounded-md px-4 text-sm font-semibold transition-colors sm:flex-none ${
            subTab === "goal"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Hedef
        </button>
      </div>

      {subTab === "budget" ? (
        <>
          <section
            aria-label={tr.cashflow.monthlyBudgetAria}
            data-testid="monthly-budget-header"
            className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:flex-nowrap lg:items-center lg:justify-between">
              <div className="min-w-0 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900">
                    {tr.cashflow.monthlyBudgetTitlePrefix} — {formatYearMonthTr(selectedMonth)}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {tr.cashflow.monthlyBudgetSubtitle}
                  </p>
                </div>
                <CalculationInfoButton
                  payload={buildBudgetSavingsExplanation(
                    selectedMonthSummary,
                    selectedMonthEntries,
                    formatYearMonthTr(selectedMonth),
                    selectedMonth === currentMonth,
                  )}
                  tone="subtle"
                  testId="budget-savings-info-btn"
                />
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-nowrap">
                <button
                  type="button"
                  aria-label={tr.common.prevMonthAria}
                  data-testid="month-prev-btn"
                  onClick={() => setSelectedMonth((m) => shiftYearMonth(m, -1))}
                  className="kr-touch-btn min-h-[48px] min-w-[48px] shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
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
                  className="kr-touch-btn min-h-[48px] min-w-[48px] shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  →
                </button>
                {selectedMonth !== currentMonth ? (
                  <button
                    type="button"
                    onClick={() => setSelectedMonth(currentMonth)}
                    className="kr-touch-btn min-h-[48px] shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {tr.common.thisMonth}
                  </button>
                ) : null}
                <button
                  type="button"
                  data-testid="budget-add-cashflow-btn"
                  onClick={() => setIsCashflowSheetOpen(true)}
                  className="kr-btn-primary min-h-[48px] shrink-0 whitespace-nowrap"
                >
                  {tr.cashflow.addCashflowBtn}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="min-w-0 rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.incomeLabel}</p>
                <p className="kr-tabular mt-1 whitespace-nowrap text-base font-semibold" style={{ color: "var(--positive-text)" }}>
                  <MaskedAmount amount={selectedMonthSummary.totalIncome} currency="TRY" />
                </p>
              </div>
              <div className="min-w-0 rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.expenseLabel}</p>
                <p className="kr-tabular mt-1 whitespace-nowrap text-base font-semibold" style={{ color: "var(--negative-text)" }}>
                  <MaskedAmount amount={selectedMonthSummary.totalExpense} currency="TRY" />
                </p>
              </div>
              <div className="min-w-0 rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.netCashflowLabel}</p>
                <p className="kr-tabular mt-1 whitespace-nowrap text-base font-semibold text-slate-900">
                  <MaskedAmount amount={selectedMonthSummary.netCashflow} currency="TRY" />
                </p>
              </div>
              <div className="min-w-0 rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-[11px] uppercase text-slate-500">{tr.cashflow.savingsRateLabel}</p>
                <p className="kr-tabular mt-1 whitespace-nowrap text-base font-semibold text-slate-900">
                  <MaskedMetric value={selectedMonthSummary.savingsRatePct} isPercentage maskWhenPrivate={false} />
                </p>
              </div>
            </div>
          </section>

          <CashflowBarAndCategoryCard
            monthlySummaries={monthlySummaries}
            selectedMonth={selectedMonth}
            selectedMonthSummary={selectedMonthSummary}
            customCategories={customCategories}
            onSelectMonth={setSelectedMonth}
          />

          <BudgetUnifiedListCard
            selectedMonth={selectedMonth}
            allManualCashflows={cashflows}
            selectedMonthEntries={selectedMonthEntries}
            recurringTemplates={recurringTemplates}
            customCategories={customCategories}
            onAddCustomCategory={onAddCustomCategory}
            onRemoveCashflow={onRemoveCashflow}
            onUpdateCashflow={onUpdateCashflow}
            onOpenAddCashflowSheet={() => setIsCashflowSheetOpen(true)}
            onAddRecurringTemplate={onAddRecurringTemplate}
            onReviseRecurringTemplate={onReviseRecurringTemplate}
            onToggleRecurringTemplate={onToggleRecurringTemplate}
            onRemoveRecurringTemplate={onRemoveRecurringTemplate}
          />

          {debtSectionProps ? (
            <DebtSection
              {...debtSectionProps}
              cashflows={debtSectionProps.cashflows ?? cashflows}
            />
          ) : null}
        </>
      ) : (
        <>
          <section
            aria-label={tr.planning.fireSettingsTitle}
            data-testid="goal-settings-summary"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-center gap-4 sm:gap-6">
              <div>
                <p className="text-[11px] uppercase text-slate-500">{tr.planning.annualExpenseLabel}</p>
                <p className="kr-tabular mt-0.5 text-base font-semibold text-slate-900">
                  <MaskedAmount amount={annualExpense} currency="TRY" />
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase text-slate-500">{tr.planning.expectedRealReturnLabel}</p>
                <p className="kr-tabular mt-0.5 text-base font-semibold text-slate-900">
                  %{realReturnPctLabel}
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="goal-settings-edit-btn"
              onClick={() => setIsFireSettingsOpen(true)}
              className="kr-touch-btn min-h-[48px] shrink-0 rounded-md border border-slate-300 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {tr.common.edit}
            </button>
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
        </>
      )}

      {isCashflowSheetOpen ? (
        <CashflowAddSheet
          defaultDate={todayIso}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onClose={() => setIsCashflowSheetOpen(false)}
          onAddCashflow={onAddCashflow}
          onAddCashflowWithRecurringTemplate={onAddCashflowWithRecurringTemplate}
          onAddedMonth={setSelectedMonth}
        />
      ) : null}

      {isFireSettingsOpen ? (
        <FireSettingsSheet
          annualExpense={annualExpense}
          expectedRealReturn={expectedRealReturn}
          onUpdateFireSettings={onUpdateFireSettings}
          onClose={() => setIsFireSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
}
