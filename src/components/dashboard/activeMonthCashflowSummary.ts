import {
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
  monthlySavingsTry: string;
  manualEntryCount?: number;
  recurringTemplateCount?: number;
  totalEntryCount?: number;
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
  return {
    activeMonth: summary.month,
    netCashflow: summary.netCashflow,
    savingsRatePct: summary.savingsRatePct,
    totalIncome: summary.totalIncome,
    monthlySavingsTry: net.gt(0) ? net.toFixed(2) : "0.00",
    manualEntryCount: summary.manualEntryCount,
    recurringTemplateCount: summary.recurringTemplateCount,
    totalEntryCount: summary.totalEntryCount,
    recurringTemplateNetImpactTry: summary.recurringTemplateNetImpactTry,
  };
}
