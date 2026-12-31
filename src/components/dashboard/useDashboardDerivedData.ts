"use client";

import { useMemo } from "react";
import { useDailyMarketChanges } from "@/components/portfolio/useDailyMarketChanges";
import { appendTermDepositToAllocation } from "@/components/portfolio/termDepositAllocation";
import {
  buildFireProgressSeries,
  calculateFinancialXRay,
  calculateFireProjection,
  calculatePortfolioDailyPerformance,
  sanitizeSeriesPoints,
  summarizeActiveTermDeposits,
  summarizeAssetAllocation,
  toDecimal,
} from "@/core/finance";
import { buildLiveDashboardInsights } from "./dashboardInsights";
import { getTodayIsoDate } from "./portfolioStoreDefaults";
import { convertTryToDisplay, usePortfolioStore } from "./usePortfolioStore";

export function useDashboardDerivedData(store: ReturnType<typeof usePortfolioStore>) {
  const {
    state,
    holdingModels,
    reconciledHoldings,
    cashflowModels,
    recurringTemplates,
    besSettings,
    netVestedPortfolioTry,
    fireInput,
    marketSyncInfo,
  } = store;

  const displayCurrency = state.displayCurrency;
  const asOfDate = getTodayIsoDate();

  const insights = useMemo(
    () =>
      buildLiveDashboardInsights({
        annualExpense: state.fireSettings.annualExpense,
        holdings: holdingModels.map((h) => {
          const raw = state.holdings.find((item) => item.id === h.id);
          return {
            ...h,
            isBesStateContribution: raw?.isBesStateContribution,
            tradeDate: raw?.tradeDate,
            besContractId: raw?.besContractId,
          };
        }),
        cashflows: cashflowModels,
        recurringTemplates,
        dividends: state.dividends,
        besSettings,
        besContracts: state.besContracts ?? [],
        asOfDate,
      }),
    [
      state.fireSettings.annualExpense,
      state.holdings,
      state.dividends,
      state.besContracts,
      holdingModels,
      cashflowModels,
      recurringTemplates,
      besSettings,
      asOfDate,
    ],
  );

  const vestedPortfolioTry = insights.besBreakdown?.netVestedPortfolioTry ?? netVestedPortfolioTry;
  const monthFlow = insights.activeMonthCashflow;

  const fireInputForMonth = useMemo(
    () => ({
      ...fireInput,
      currentPortfolio: vestedPortfolioTry,
      monthlyContribution: monthFlow.monthlySavingsTry,
      monthlyIncome: monthFlow.totalIncome,
    }),
    [fireInput, vestedPortfolioTry, monthFlow],
  );

  const { fire, effectiveFireInput } = useMemo(() => {
    try {
      return {
        fire: calculateFireProjection(fireInputForMonth),
        effectiveFireInput: {
          annualExpense: String(fireInputForMonth.annualExpense ?? "420000"),
          withdrawalRate: String(fireInputForMonth.withdrawalRate ?? "0.04"),
          currentPortfolio: String(fireInputForMonth.currentPortfolio),
          monthlyContribution: String(fireInputForMonth.monthlyContribution),
          expectedRealReturn: String(fireInputForMonth.expectedRealReturn ?? "0.05"),
        },
      };
    } catch {
      const fallbackInput = {
        annualExpense: "420000",
        currentPortfolio: vestedPortfolioTry,
        monthlyContribution: "0",
        monthlyIncome: "0",
        withdrawalRate: "0.04",
        expectedRealReturn: "0.05",
      };
      return {
        fire: calculateFireProjection(fallbackInput),
        effectiveFireInput: fallbackInput,
      };
    }
  }, [fireInputForMonth, vestedPortfolioTry]);

  const fxRates = useMemo(
    () => ({
      TRY: "1",
      USD: state.usdTryRate,
      ...(marketSyncInfo?.eurTryRate ? { EUR: marketSyncInfo.eurTryRate } : {}),
    }),
    [state.usdTryRate, marketSyncInfo?.eurTryRate],
  );

  const baseAllocation = useMemo(() => summarizeAssetAllocation(holdingModels), [holdingModels]);
  const tdSummary = useMemo(
    () => summarizeActiveTermDeposits(state.termDeposits ?? [], asOfDate, fxRates, state.usdTryRate),
    [state.termDeposits, asOfDate, fxRates, state.usdTryRate],
  );
  const allocation = useMemo(() => appendTermDepositToAllocation(baseAllocation, tdSummary), [baseAllocation, tdSummary]);
  const fireSeries = useMemo(() => {
    try {
      return buildFireProgressSeries(fireInputForMonth);
    } catch {
      return sanitizeSeriesPoints([]);
    }
  }, [fireInputForMonth]);

  const totalCostTry = useMemo(
    () => holdingModels.reduce((acc, item) => acc.plus(toDecimal(item.costTry)), toDecimal("0")).toFixed(2),
    [holdingModels],
  );

  const totalCostUsdHistorical = useMemo(() => {
    const sum = reconciledHoldings
      .filter((h) => toDecimal(h.quantity).gt(0) && h.costUsdHistorical && toDecimal(h.costUsdHistorical).gt(0))
      .reduce((acc, h) => acc.plus(toDecimal(h.costUsdHistorical!)), toDecimal("0"));
    return sum.gt(0) ? sum.toFixed(2) : undefined;
  }, [reconciledHoldings]);

  const dailyChanges = useDailyMarketChanges(
    reconciledHoldings,
    marketSyncInfo?.lastUpdatedAt ?? marketSyncInfo?.statusMessage ?? null,
  );
  const dailyPerformance = useMemo(
    () =>
      calculatePortfolioDailyPerformance(reconciledHoldings, dailyChanges, {
        displayCurrency,
        usdTryRate: state.usdTryRate,
      }),
    [reconciledHoldings, dailyChanges, displayCurrency, state.usdTryRate],
  );

  const financialXRay = useMemo(
    () =>
      calculateFinancialXRay({
        totalPortfolioTry: vestedPortfolioTry,
        totalCostTry,
        totalCostUsdHistorical,
        usdTryRate: state.usdTryRate,
        annualInflationPct: "44.00",
        fireTargetTry: fire.fireTarget,
        fireProgressPct: fire.progressPct,
        fireYearsPart: fire.yearsPart,
        fireMonthsPart: fire.monthsPart,
        dailyPerformance: dailyPerformance.summary,
        termDeposits: state.termDeposits,
        debts: state.debts,
        includeDebtsInNetWorth: state.includeDebtsInNetWorth,
        asOfDate,
        fxRates,
      }),
    [
      vestedPortfolioTry,
      totalCostTry,
      totalCostUsdHistorical,
      state.usdTryRate,
      state.termDeposits,
      state.debts,
      state.includeDebtsInNetWorth,
      asOfDate,
      fxRates,
      fire,
      dailyPerformance.summary,
    ],
  );

  const displayNetCashflow = convertTryToDisplay(monthFlow.netCashflow, displayCurrency, state.usdTryRate);

  const fireGoalExplanation = useMemo(
    () => ({
      ...effectiveFireInput,
      fireTarget: fire.fireTarget,
      fireProgressPct: fire.progressPct,
      fireRunwayLabel: financialXRay.fireRunwayLabel,
    }),
    [effectiveFireInput, fire.fireTarget, fire.progressPct, financialXRay.fireRunwayLabel],
  );

  return {
    displayCurrency,
    insights,
    vestedPortfolioTry,
    monthFlow,
    fireInputForMonth,
    fireGoalExplanation,
    allocation,
    fireSeries,
    dailyChanges,
    dailyPerformance,
    financialXRay,
    displayNetCashflow,
  };
}
