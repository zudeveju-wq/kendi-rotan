import Decimal from "decimal.js";
import {
  createCashflowEntry,
  normalizeCashflowType,
  resolveCashflowCategory,
  type CashflowCategory,
  type CashflowEntry,
  type CashflowType,
  type CashflowTypeInput,
} from "./cashflowEngine";
import { parseFiniteDecimal } from "./fireEngine";
import type { DecimalInput } from "./index";
import type { CurrencyCode, NumericString } from "./types";

const ZERO = new Decimal(0);
const VALID_CURRENCIES = new Set<CurrencyCode>(["TRY", "USD", "EUR"]);
const FIRST_LINK_ID_RE = /^cf-[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export function isValidFirstOccurrenceCashflowId(value: unknown): value is string {
  return typeof value === "string" && FIRST_LINK_ID_RE.test(value);
}

function readOptionalFirstLinkId(obj: object): string | undefined {
  if (!Object.hasOwn(obj, "firstOccurrenceCashflowId")) return undefined;
  const raw = (obj as { firstOccurrenceCashflowId?: unknown }).firstOccurrenceCashflowId;
  if (raw === undefined) return undefined;
  if (!isValidFirstOccurrenceCashflowId(raw)) {
    throw new Error("İlk oluşum nakit akışı kimliği geçersiz.");
  }
  return raw;
}

export interface RecurringAmountRevisionInput {
  effectiveFromMonth: string;
  amount: DecimalInput;
}

export interface RecurringAmountRevision {
  effectiveFromMonth: string;
  amount: NumericString;
}

export interface RecurringCashflowTemplateInput {
  id: string;
  title: string;
  flowType: CashflowTypeInput;
  category: string;
  amount: DecimalInput;
  currency: CurrencyCode;
  dayOfMonth: number;
  startMonth: string;
  endMonth?: string | null;
  note?: string;
  revisions?: ReadonlyArray<RecurringAmountRevisionInput>;
  active?: boolean;
  firstOccurrenceCashflowId?: string;
}

export interface RecurringCashflowTemplate {
  id: string;
  title: string;
  flowType: CashflowType;
  category: CashflowCategory;
  currency: CurrencyCode;
  dayOfMonth: number;
  startMonth: string;
  endMonth: string | null;
  note: string;
  revisions: RecurringAmountRevision[];
  active: boolean;
  firstOccurrenceCashflowId?: string;
}

export interface CategoryBreakdownItem {
  category: CashflowCategory;
  amount: NumericString;
  sharePct: NumericString;
}

/**
 * YYYY-MM bicimindeki ay dizesinin gecerliligini dogrular.
 */
export function isValidYearMonth(monthStr: string): boolean {
  if (typeof monthStr !== "string" || !/^\d{4}-\d{2}$/.test(monthStr)) {
    return false;
  }
  const year = Number(monthStr.slice(0, 4));
  const month = Number(monthStr.slice(5, 7));
  return Number.isInteger(year) && year >= 1970 && year <= 2100 && month >= 1 && month <= 12;
}

/**
 * Verilen YYYY-MM ayinin son gununu (28..31) dondurur.
 */
export function getDaysInMonth(monthStr: string): number {
  if (!isValidYearMonth(monthStr)) {
    throw new Error("Gecersiz ay formati. YYYY-MM bekleniyor.");
  }
  const year = Number(monthStr.slice(0, 4));
  const month = Number(monthStr.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Verilen YYYY-MM ayina delta ay ekleyip yeni YYYY-MM dondurur.
 */
export function shiftYearMonth(monthStr: string, deltaMonths: number): string {
  if (!isValidYearMonth(monthStr)) {
    throw new Error("Gecersiz ay formati. YYYY-MM bekleniyor.");
  }
  if (!Number.isInteger(deltaMonths)) {
    throw new Error("Ay kaydirma degeri tam sayi olmalidir.");
  }
  const year = Number(monthStr.slice(0, 4));
  const month = Number(monthStr.slice(5, 7));
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

/**
 * Baslangic ve bitis (dahil) arasindaki tum YYYY-MM aylarini sirali dondurur.
 */
export function enumerateYearMonths(startMonth: string, endMonth: string): string[] {
  if (!isValidYearMonth(startMonth) || !isValidYearMonth(endMonth)) {
    throw new Error("Baslangic ve bitis aylari YYYY-MM biciminde olmalidir.");
  }
  if (startMonth > endMonth) {
    return [];
  }
  const months: string[] = [];
  let cursor = startMonth;
  let guard = 0;
  while (cursor <= endMonth && guard < 600) {
    months.push(cursor);
    cursor = shiftYearMonth(cursor, 1);
    guard += 1;
  }
  return months;
}

function normalizePositiveMoney(raw: DecimalInput, fieldName: string): NumericString {
  const dec = parseFiniteDecimal(raw, fieldName);
  if (dec.lte(ZERO)) {
    throw new Error(`${fieldName} sifirdan buyuk olmalidir.`);
  }
  return dec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function normalizeRevisions(
  startMonth: string,
  baseAmount: DecimalInput,
  rawRevisions?: ReadonlyArray<RecurringAmountRevisionInput>,
): RecurringAmountRevision[] {
  const byMonth = new Map<string, NumericString>();

  if (rawRevisions && rawRevisions.length > 0) {
    for (const rev of rawRevisions) {
      if (!isValidYearMonth(rev.effectiveFromMonth)) {
        throw new Error("Revizyon ayi YYYY-MM biciminde olmalidir.");
      }
      byMonth.set(rev.effectiveFromMonth, normalizePositiveMoney(rev.amount, "Sablon tutari"));
    }
  }

  const hasStartCoverage = Array.from(byMonth.keys()).some((m) => m <= startMonth);
  if (!hasStartCoverage) {
    byMonth.set(startMonth, normalizePositiveMoney(baseAmount, "Sablon tutari"));
  }

  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([effectiveFromMonth, amount]) => ({ effectiveFromMonth, amount }));
}

/**
 * Aylik tekrarlayan gelir/gider sablonunu dogrular ve uretir.
 */
export function createRecurringTemplate(
  input: RecurringCashflowTemplateInput,
): RecurringCashflowTemplate {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) {
    throw new Error("Sablon kimligi bos olamaz.");
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) {
    throw new Error("Sablon basligi bos olamaz.");
  }
  if (!VALID_CURRENCIES.has(input.currency)) {
    throw new Error("Gecersiz para birimi.");
  }
  if (!isValidYearMonth(input.startMonth)) {
    throw new Error("Baslangic ayi YYYY-MM biciminde olmalidir.");
  }
  const endMonth =
    typeof input.endMonth === "string" && input.endMonth.trim().length > 0
      ? input.endMonth.trim()
      : null;
  if (endMonth !== null) {
    if (!isValidYearMonth(endMonth)) {
      throw new Error("Bitis ayi YYYY-MM biciminde olmalidir.");
    }
    if (endMonth < input.startMonth) {
      throw new Error("Bitis ayi baslangic ayindan once olamaz.");
    }
  }
  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    throw new Error("Ayin gunu 1-31 araliginda tam sayi olmalidir.");
  }

  const flowType = normalizeCashflowType(input.flowType);
  const category = resolveCashflowCategory(flowType, input.category);
  const revisions = normalizeRevisions(input.startMonth, input.amount, input.revisions);
  const firstOccurrenceCashflowId = readOptionalFirstLinkId(input);

  return {
    id,
    title,
    flowType,
    category: category as CashflowCategory,
    currency: input.currency,
    dayOfMonth: input.dayOfMonth,
    startMonth: input.startMonth,
    endMonth,
    note: typeof input.note === "string" ? input.note.trim() : "",
    revisions,
    active: input.active ?? true,
    ...(firstOccurrenceCashflowId ? { firstOccurrenceCashflowId } : {}),
  };
}

/**
 * Sablona belirli bir aydan itibaren gecerli yeni tutar (zam/guncelleme) ekler.
 * Onceki aylarin tutar gecmisi kesinlikle degistirilmez.
 */
export function applyRecurringTemplateRevision(
  template: RecurringCashflowTemplate,
  effectiveFromMonth: string,
  newAmount: DecimalInput,
): RecurringCashflowTemplate {
  if (!isValidYearMonth(effectiveFromMonth)) {
    throw new Error("Gecerlilik ayi YYYY-MM biciminde olmalidir.");
  }
  if (effectiveFromMonth < template.startMonth) {
    throw new Error("Yeni tutar ayi sablon baslangic ayindan once olamaz.");
  }
  readOptionalFirstLinkId(template);
  const normalized = normalizePositiveMoney(newAmount, "Yeni tutar");
  const nextMap = new Map<string, NumericString>();
  for (const rev of template.revisions) {
    nextMap.set(rev.effectiveFromMonth, rev.amount);
  }
  nextMap.set(effectiveFromMonth, normalized);

  const revisions = Array.from(nextMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, amount]) => ({ effectiveFromMonth: month, amount }));

  return { ...template, revisions };
}

/**
 * Verilen YYYY-MM ayi icin sablonun gecerli tutarini cozer; kapsam disindaysa null doner.
 */
export function resolveTemplateAmountForMonth(
  template: RecurringCashflowTemplate,
  month: string,
): NumericString | null {
  if (!template.active || !isValidYearMonth(month)) {
    return null;
  }
  if (month < template.startMonth) {
    return null;
  }
  if (template.endMonth !== null && month > template.endMonth) {
    return null;
  }
  let resolved: NumericString | null = null;
  for (const rev of template.revisions) {
    if (rev.effectiveFromMonth <= month) {
      resolved = rev.amount;
    } else {
      break;
    }
  }
  return resolved;
}

/**
 * Verilen ay icin aktif sablonlardan gerceklesmis CashflowEntry kayitlari uretir.
 */
export function materializeRecurringForMonth(
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  month: string,
): CashflowEntry[] {
  if (!isValidYearMonth(month)) {
    throw new Error("Gecersiz ay formati. YYYY-MM bekleniyor.");
  }
  const maxDay = getDaysInMonth(month);
  const results: CashflowEntry[] = [];

  for (const tpl of templates) {
    const firstLinkId = readOptionalFirstLinkId(tpl);
    if (firstLinkId && month === tpl.startMonth) {
      continue;
    }
    const amount = resolveTemplateAmountForMonth(tpl, month);
    if (amount === null) {
      continue;
    }
    const clampedDay = Math.min(tpl.dayOfMonth, maxDay);
    const flowDate = `${month}-${String(clampedDay).padStart(2, "0")}`;
    const noteText = tpl.note ? `${tpl.title} — ${tpl.note}` : tpl.title;
    results.push(
      createCashflowEntry({
        id: `rec:${tpl.id}:${month}`,
        flowType: tpl.flowType,
        category: tpl.category,
        amount,
        currency: tpl.currency,
        flowDate,
        isRecurring: true,
        note: noteText,
      }),
    );
  }

  return results;
}

/**
 * Manuel kayitlarla belirli aylardaki tekrarlayan sablonlari birlestirir.
 */
export function mergeManualAndRecurringCashflows(
  manualEntries: ReadonlyArray<CashflowEntry>,
  templates: ReadonlyArray<RecurringCashflowTemplate>,
  months: ReadonlyArray<string>,
): CashflowEntry[] {
  const seenIds = new Set<string>();
  const merged: CashflowEntry[] = [];

  for (const entry of manualEntries) {
    if (!seenIds.has(entry.id)) {
      seenIds.add(entry.id);
      merged.push(entry);
    }
  }

  const uniqueMonths = Array.from(new Set(months.filter(isValidYearMonth))).sort();
  for (const month of uniqueMonths) {
    const generated = materializeRecurringForMonth(templates, month);
    for (const item of generated) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        merged.push(item);
      }
    }
  }

  return merged.sort((a, b) => a.flowDate.localeCompare(b.flowDate));
}

/**
 * Kategori haritasindan yuzde paylariyla sirali kategori dagilimi uretir.
 */
export function buildCategoryBreakdown(
  categoryMap: Record<string, NumericString>,
): CategoryBreakdownItem[] {
  const entries = Object.entries(categoryMap)
    .map(([category, amount]) => ({
      category: category as CashflowCategory,
      dec: new Decimal(amount),
    }))
    .filter((item) => item.dec.gt(ZERO))
    .sort((a, b) => b.dec.cmp(a.dec));

  const total = entries.reduce((acc, item) => acc.plus(item.dec), ZERO);
  if (total.lte(ZERO)) {
    return [];
  }

  return entries.map((item) => ({
    category: item.category,
    amount: item.dec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    sharePct: item.dec.div(total).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
  }));
}
