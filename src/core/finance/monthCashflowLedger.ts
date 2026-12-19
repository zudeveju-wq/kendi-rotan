import Decimal from "decimal.js";
import {
  groupCashflowsByMonth,
  isIncomeFlowType,
  summarizeCashflows,
  type CashflowEntry,
  type CashflowSummary,
  type MonthlyCashflowSummary,
} from "./cashflowEngine";
import {
  isValidYearMonth,
  materializeRecurringForMonth,
  resolveTemplateAmountForMonth,
  type RecurringCashflowTemplate,
} from "./recurringCashflowEngine";
import type { CurrencyCode, NumericString } from "./types";

const ZERO = new Decimal(0);

export interface MonthCashflowSummaryResult extends CashflowSummary {
  month: string;
  entries: CashflowEntry[];
  manualEntryCount: number;
  recurringTemplateCount: number;
  totalEntryCount: number;
  recurringTemplateNetImpactTry: NumericString;
}

function readFirstOccurrenceLinkId(template: RecurringCashflowTemplate): string | undefined {
  if (!Object.hasOwn(template, "firstOccurrenceCashflowId")) {
    return undefined;
  }
  const value = template.firstOccurrenceCashflowId;
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function buildLegacySignatureKey(
  flowType: string,
  category: string,
  currency: string,
  amount: string,
  noteTrimmed: string,
): string {
  const normalizedAmount = new Decimal(amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  return JSON.stringify([flowType, category, currency, normalizedAmount, noteTrimmed]);
}

/**
 * Bağsız şablonlar için yalnız `month === tpl.startMonth` iken, eski 15.12 öncesi
 * birebir ilk kayıt imzasını taşıyan şablonlar ve aday manuel kayıtlar grup sayılır.
 * Bir imza anahtarında şablon sayısı = aday manuel sayısı > 0 ise o gruptaki tüm
 * şablonlar bastırılır; sayılar eşit değilse hiçbiri bastırılmaz.
 */
function resolveSuppressedUnlinkedTemplateIdsForMonth(
  monthManuals: ReadonlyArray<CashflowEntry>,
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  month: string,
  claimedByLinked: ReadonlySet<string>,
): Set<string> {
  const templatesByKey = new Map<string, string[]>();

  for (const tpl of templates) {
    if (readFirstOccurrenceLinkId(tpl) !== undefined) {
      continue;
    }
    if (month !== tpl.startMonth) {
      continue;
    }
    const resolvedAmount = resolveTemplateAmountForMonth(tpl, month);
    if (resolvedAmount === null) {
      continue;
    }
    const tplTitleTrimmed = tpl.title.trim();
    const tplNoteTrimmed = tpl.note.trim();
    if (!tplTitleTrimmed || tplNoteTrimmed !== tplTitleTrimmed) {
      continue;
    }
    const key = buildLegacySignatureKey(
      tpl.flowType,
      tpl.category,
      tpl.currency,
      resolvedAmount,
      tplNoteTrimmed,
    );
    const list = templatesByKey.get(key);
    if (list) {
      list.push(tpl.id);
    } else {
      templatesByKey.set(key, [tpl.id]);
    }
  }

  if (templatesByKey.size === 0) {
    return new Set<string>();
  }

  const manualCountByKey = new Map<string, number>();
  for (const entry of monthManuals) {
    if (claimedByLinked.has(entry.id)) continue;
    if (entry.isRecurring !== true) continue;
    const noteTrimmed = entry.note.trim();
    if (!noteTrimmed) continue;
    const key = buildLegacySignatureKey(
      entry.flowType,
      entry.category,
      entry.currency,
      entry.amount,
      noteTrimmed,
    );
    if (!templatesByKey.has(key)) continue;
    manualCountByKey.set(key, (manualCountByKey.get(key) ?? 0) + 1);
  }

  const suppressed = new Set<string>();
  for (const [key, tplIds] of templatesByKey.entries()) {
    const manualCount = manualCountByKey.get(key) ?? 0;
    if (tplIds.length > 0 && tplIds.length === manualCount) {
      for (const id of tplIds) {
        suppressed.add(id);
      }
    }
  }
  return suppressed;
}

/**
 * Verilen aylar için manuel kayıtlar ile aktif tekrarlayan şablon oluşumlarını
 * tek yetkili KR-FIN-AY-01 kuralına göre birleştirir.
 */
export function buildMonthCashflowEntries(
  manualEntries: ReadonlyArray<CashflowEntry>,
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  months: ReadonlyArray<string>,
): CashflowEntry[] {
  const seenManualIds = new Set<string>();
  const merged: CashflowEntry[] = [];

  for (const entry of manualEntries) {
    if (!seenManualIds.has(entry.id)) {
      seenManualIds.add(entry.id);
      merged.push(entry);
    }
  }

  const claimedByLinked = new Set<string>();
  for (const tpl of templates) {
    const linkedId = readFirstOccurrenceLinkId(tpl);
    if (linkedId) {
      claimedByLinked.add(linkedId);
    }
  }

  const uniqueMonths = Array.from(new Set(months.filter(isValidYearMonth))).sort();
  for (const month of uniqueMonths) {
    const monthManuals = merged.filter((entry) => entry.flowDate.startsWith(month));
    const suppressedIds = resolveSuppressedUnlinkedTemplateIdsForMonth(
      monthManuals,
      templates,
      month,
      claimedByLinked,
    );
    const activeTemplatesForMonth =
      suppressedIds.size > 0
        ? templates.filter((tpl) => !suppressedIds.has(tpl.id))
        : templates;

    const seenGeneratedIdsForMonth = new Set<string>();
    const generated = materializeRecurringForMonth(activeTemplatesForMonth, month);
    for (const item of generated) {
      if (!seenGeneratedIdsForMonth.has(item.id)) {
        seenGeneratedIdsForMonth.add(item.id);
        merged.push(item);
      }
    }
  }

  return merged.sort((a, b) => a.flowDate.localeCompare(b.flowDate));
}

/**
 * Manuel kayitlarla belirli aylardaki tekrarlayan sablonlari tek yetkili kuralla birlestirir.
 */
export function mergeManualAndRecurringCashflows(
  manualEntries: ReadonlyArray<CashflowEntry>,
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  months: ReadonlyArray<string>,
): CashflowEntry[] {
  return buildMonthCashflowEntries(manualEntries, templates, months);
}

/**
 * Tek bir YYYY-MM ayı için tüm nakit akışı özetini (Özet, Bütçe, FIRE tek kaynağı) üretir.
 */
export function summarizeMonthCashflow(
  manualEntries: ReadonlyArray<CashflowEntry>,
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  month: string,
): MonthCashflowSummaryResult {
  const seenManualIds = new Set<string>();
  const uniqueMonthManuals: CashflowEntry[] = [];
  for (const entry of manualEntries) {
    if (seenManualIds.has(entry.id)) continue;
    seenManualIds.add(entry.id);
    if (entry.flowDate.startsWith(month)) {
      uniqueMonthManuals.push(entry);
    }
  }
  const entries = buildMonthCashflowEntries(uniqueMonthManuals, templates, [month]).filter((entry) =>
    entry.flowDate.startsWith(month),
  );
  const manualEntryCount = uniqueMonthManuals.length;
  const recurringTemplateCount = Math.max(0, entries.length - manualEntryCount);

  let templateNetImpact = ZERO;
  for (let i = 0, skippedManuals = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const isManualRef = uniqueMonthManuals.includes(entry);
    if (isManualRef && skippedManuals < manualEntryCount) {
      skippedManuals += 1;
      continue;
    }
    if (entry.currency === "TRY") {
      const amountDec = new Decimal(entry.amount);
      templateNetImpact = isIncomeFlowType(entry.flowType)
        ? templateNetImpact.plus(amountDec)
        : templateNetImpact.minus(amountDec);
    }
  }

  const summary = summarizeCashflows(entries, { currency: "TRY" });
  return {
    ...summary,
    month,
    entries,
    manualEntryCount,
    recurringTemplateCount,
    totalEntryCount: entries.length,
    recurringTemplateNetImpactTry: templateNetImpact
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toFixed(2),
  };
}

/**
 * Yalnızca verilen YYYY-MM penceresindeki ayların tek kaynak özetini döner (pencere dışı aylar hariç).
 */
export function buildMonthlyCashflowWindowSummaries(
  manualEntries: ReadonlyArray<CashflowEntry>,
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  months: ReadonlyArray<string>,
  currency: CurrencyCode = "TRY",
): MonthlyCashflowSummary[] {
  const allowedMonths = new Set(months.filter(isValidYearMonth));
  if (allowedMonths.size === 0) {
    return [];
  }
  const merged = buildMonthCashflowEntries(manualEntries, templates, Array.from(allowedMonths));
  const windowed = merged.filter((entry) => allowedMonths.has(entry.flowDate.slice(0, 7)));
  return groupCashflowsByMonth(windowed, currency);
}
