import {
  isIncomeFlowType,
  materializeRecurringForMonth,
  summarizeCashflows,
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

function cashflowGroupKey(entry: Pick<CashflowEntry, "flowType" | "category" | "currency">): string {
  return `${isIncomeFlowType(entry.flowType) ? "IN" : "OUT"}|${entry.category}|${entry.currency}`;
}

function notesMatch(manualRaw?: string, tplRaw?: string): boolean {
  const m = (manualRaw ?? "").trim().toLocaleLowerCase("tr-TR");
  const t = (tplRaw ?? "").trim().toLocaleLowerCase("tr-TR");
  return Boolean(m && t && (m === t || t.split(" — ").some((p) => p.trim() === m)));
}

function hasFirstOccurrenceLink(template: RecurringCashflowTemplate): boolean {
  return (
    Object.hasOwn(template, "firstOccurrenceCashflowId") &&
    template.firstOccurrenceCashflowId !== undefined
  );
}

/**
 * FIRE & Bütçe aktif ayı ile aynı özet:
 * - Bağlı seriler (`firstOccurrenceCashflowId` taşıyan şablonlar) Bütçe ve grafikle aynı
 *   saf oluşum kuralını kullanır; sonraki aylardaki otomatik satırlar bağımsız manuel
 *   kayıtlarla yaklaşık eşleştirmeye sokulmaz.
 * - Eski bağsız şablonlar mevcut exact/fuzzy tekilleştirme davranışını korur.
 */
export function summarizeActiveMonthCashflow(
  cashflows: ReadonlyArray<CashflowEntry>,
  recurringTemplates: ReadonlyArray<RecurringCashflowTemplate> = [],
  activeMonth = getTodayIsoDate().slice(0, 7),
): ActiveMonthCashflowSummary {
  const manualMonthEntries = cashflows.filter((entry) => entry.flowDate.startsWith(activeMonth));
  const linkedTemplates = recurringTemplates.filter(hasFirstOccurrenceLink);
  const unlinkedTemplates = recurringTemplates.filter((tpl) => !hasFirstOccurrenceLink(tpl));

  const linkedMaterialized =
    linkedTemplates.length > 0 ? materializeRecurringForMonth(linkedTemplates, activeMonth) : [];
  const unlinkedMaterialized =
    unlinkedTemplates.length > 0 ? materializeRecurringForMonth(unlinkedTemplates, activeMonth) : [];

  const manualIds = new Set(manualMonthEntries.map((entry) => entry.id));
  const appliedTemplates: CashflowEntry[] = [];
  let templateNetImpact = toDecimal("0");

  for (const item of linkedMaterialized) {
    if (manualIds.has(item.id)) continue;
    appliedTemplates.push(item);
    if (item.currency === "TRY") {
      const amt = toDecimal(item.amount);
      templateNetImpact = isIncomeFlowType(item.flowType)
        ? templateNetImpact.plus(amt)
        : templateNetImpact.minus(amt);
    }
  }

  const usedManual = new Set<number>();
  const matchedTpl = new Set<number>();

  unlinkedMaterialized.forEach((item, tIdx) => {
    const byId = manualMonthEntries.findIndex((m, idx) => !usedManual.has(idx) && m.id === item.id);
    if (byId >= 0) {
      usedManual.add(byId);
      matchedTpl.add(tIdx);
      return;
    }
    const grp = cashflowGroupKey(item);
    const amt = toDecimal(item.amount).toFixed(2);
    const exact = manualMonthEntries.findIndex(
      (m, idx) =>
        !usedManual.has(idx) &&
        cashflowGroupKey(m) === grp &&
        toDecimal(m.amount).toFixed(2) === amt,
    );
    if (exact >= 0) {
      usedManual.add(exact);
      matchedTpl.add(tIdx);
    }
  });

  unlinkedMaterialized.forEach((item, tIdx) => {
    if (matchedTpl.has(tIdx)) return;
    const grp = cashflowGroupKey(item);
    const tAmt = toDecimal(item.amount);
    const fuzzy = manualMonthEntries.findIndex(
      (m, idx) =>
        !usedManual.has(idx) &&
        cashflowGroupKey(m) === grp &&
        (toDecimal(m.amount).minus(tAmt).abs().lte("1.00") || notesMatch(m.note, item.note)),
    );
    if (fuzzy >= 0) {
      usedManual.add(fuzzy);
      matchedTpl.add(tIdx);
    }
  });

  unlinkedMaterialized.forEach((item, tIdx) => {
    if (matchedTpl.has(tIdx)) return;
    appliedTemplates.push(item);
    if (item.currency === "TRY") {
      const amt = toDecimal(item.amount);
      templateNetImpact = isIncomeFlowType(item.flowType)
        ? templateNetImpact.plus(amt)
        : templateNetImpact.minus(amt);
    }
  });

  const monthEntries = [...manualMonthEntries, ...appliedTemplates];
  const summary = summarizeCashflows(monthEntries, { currency: "TRY" });
  const net = toDecimal(summary.netCashflow);
  return {
    activeMonth,
    netCashflow: summary.netCashflow,
    savingsRatePct: summary.savingsRatePct,
    totalIncome: summary.totalIncome,
    monthlySavingsTry: net.gt(0) ? net.toFixed(2) : "0.00",
    manualEntryCount: manualMonthEntries.length,
    recurringTemplateCount: appliedTemplates.length,
    totalEntryCount: monthEntries.length,
    recurringTemplateNetImpactTry: templateNetImpact.toFixed(2),
  };
}
