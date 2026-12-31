import {
  RECURRING_ENTRY_ID_PREFIX,
  summarizeMonthCashflow,
  toDecimal,
  type CashflowEntry,
  type RecurringCashflowTemplate,
} from "@/core/finance";
import { getTodayIsoDate } from "./portfolioStoreDefaults";

export interface ActiveMonthCashflowSummary {
  activeMonth: string;
  netCashflow: string;
  savingsRatePct: string;
  totalIncome: string;
  totalExpense?: string;
  monthlySavingsTry: string;
  manualEntryCount?: number;
  recurringTemplateCount?: number;
  totalEntryCount?: number;
  hasNonTryEntries?: boolean;
  recurringTemplateNetImpactTry?: string;
}

/**
 * Özet, Bütçe ve FIRE için tek yetkili `summarizeMonthCashflow` sarmalayıcısı.
 */
export function summarizeActiveMonthCashflow(
  cashflows: ReadonlyArray<CashflowEntry>,
  recurringTemplates: ReadonlyArray<RecurringCashflowTemplate> = [],
  activeMonth = getTodayIsoDate().slice(0, 7),
): ActiveMonthCashflowSummary {
  const summary = summarizeMonthCashflow(cashflows, recurringTemplates, activeMonth);
  const net = toDecimal(summary.netCashflow);
  const tryEntries = summary.entries.filter((e) => e.currency === "TRY");
  const recurringTryCount = tryEntries.filter((e) => e.id.startsWith(RECURRING_ENTRY_ID_PREFIX)).length;
  return {
    activeMonth: summary.month,
    netCashflow: summary.netCashflow,
    savingsRatePct: summary.savingsRatePct,
    totalIncome: summary.totalIncome,
    totalExpense: summary.totalExpense,
    monthlySavingsTry: net.gt(0) ? net.toFixed(2) : "0.00",
    manualEntryCount: tryEntries.length - recurringTryCount,
    recurringTemplateCount: recurringTryCount,
    totalEntryCount: summary.totalEntryCount,
    hasNonTryEntries: summary.entries.length > tryEntries.length,
    recurringTemplateNetImpactTry: summary.recurringTemplateNetImpactTry,
  };
}
