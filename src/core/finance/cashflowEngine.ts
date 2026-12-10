import Decimal from "decimal.js";
import { parseFiniteDecimal } from "./fireEngine";
import type { DecimalInput } from "./index";
import type { CurrencyCode, NumericString } from "./types";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export type CashflowType = "FIXED_INCOME" | "INCOME" | "FIXED_EXPENSE" | "VARIABLE_EXPENSE";

/** Eski kasa kayitlarindaki kucuk harfli tur adlari kanonik ture eslenir. */
export type CashflowTypeInput =
  | CashflowType
  | "fixed_income"
  | "income"
  | "fixed_expense"
  | "variable_expense";

export const INCOME_CATEGORIES = [
  "SALARY",
  "DIVIDEND",
  "FREELANCE",
  "RENTAL",
  "OTHER_INCOME",
] as const;

export const EXPENSE_CATEGORIES = [
  "HOUSING",
  "FOOD",
  "TRANSPORT",
  "UTILITIES",
  "HEALTH",
  "EDUCATION",
  "ENTERTAINMENT",
  "INVESTMENT",
  "LOAN_INSTALLMENT",
  "CREDIT_CARD",
  "OTHER_EXPENSE",
] as const;

export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type CashflowCategory = IncomeCategory | ExpenseCategory;

export interface CashflowEntryInput {
  id: string;
  flowType: CashflowTypeInput;
  category: string;
  amount: DecimalInput;
  currency: CurrencyCode;
  flowDate: string;
  isRecurring?: boolean;
  note?: string;
  updatedAt?: string;
}

export interface CashflowEntry {
  id: string;
  flowType: CashflowType;
  category: CashflowCategory;
  amount: NumericString;
  currency: CurrencyCode;
  flowDate: string;
  isRecurring: boolean;
  note: string;
  updatedAt?: string;
}

export interface CashflowSummaryOptions {
  startDate?: string;
  endDate?: string;
  currency?: CurrencyCode;
}

export interface CashflowSummary {
  currency: CurrencyCode;
  totalIncome: NumericString;
  totalFixedExpense: NumericString;
  totalVariableExpense: NumericString;
  totalExpense: NumericString;
  netCashflow: NumericString;
  savingsRatePct: NumericString;
  incomeByCategory: Record<string, NumericString>;
  expenseByCategory: Record<string, NumericString>;
  entryCount: number;
}

export interface MonthlyCashflowSummary {
  period: string;
  currency: CurrencyCode;
  totalIncome: NumericString;
  totalExpense: NumericString;
  netCashflow: NumericString;
  savingsRatePct: NumericString;
}

const VALID_CURRENCIES = new Set<CurrencyCode>(["TRY", "USD", "EUR"]);
const INCOME_CATEGORY_SET = new Set<string>(INCOME_CATEGORIES);
const EXPENSE_CATEGORY_SET = new Set<string>(EXPENSE_CATEGORIES);
export const AUTO_FIXED_INCOME_CATEGORIES = new Set<string>(["SALARY", "RENTAL"]);
export const AUTO_FIXED_EXPENSE_CATEGORIES = new Set<string>(["HOUSING", "LOAN_INSTALLMENT"]);

/**
 * Maaş / Kira Geliri -> Sabit Gelir, Konut-Kira / Kredi-Taksit -> Sabit Gider
 * otomatik eşlemesini döndürür; diğer kategorilerde null verir.
 */
export function inferAutoFixedCashflowPreset(
  category: string,
): { flowType: CashflowType; isRecurring: boolean } | null {
  const upper = category.trim().toUpperCase();
  if (AUTO_FIXED_INCOME_CATEGORIES.has(upper)) {
    return { flowType: "FIXED_INCOME", isRecurring: true };
  }
  if (AUTO_FIXED_EXPENSE_CATEGORIES.has(upper)) {
    return { flowType: "FIXED_EXPENSE", isRecurring: true };
  }
  return null;
}
const FLOW_TYPE_ALIASES: Record<string, CashflowType> = {
  fixed_income: "FIXED_INCOME",
  income: "INCOME",
  fixed_expense: "FIXED_EXPENSE",
  variable_expense: "VARIABLE_EXPENSE",
};

export function normalizeCashflowType(raw: unknown): CashflowType {
  if (typeof raw !== "string") {
    throw new Error("Gecersiz nakit akisi turu.");
  }
  const trimmed = raw.trim();
  if (
    trimmed === "FIXED_INCOME" ||
    trimmed === "INCOME" ||
    trimmed === "FIXED_EXPENSE" ||
    trimmed === "VARIABLE_EXPENSE"
  ) {
    return trimmed;
  }
  const alias = FLOW_TYPE_ALIASES[trimmed.toLowerCase()];
  if (!alias) {
    throw new Error("Gecersiz nakit akisi turu.");
  }
  return alias;
}

export function isIncomeFlowType(flowType: unknown): boolean {
  try {
    const normalized = normalizeCashflowType(flowType);
    return normalized === "FIXED_INCOME" || normalized === "INCOME";
  } catch {
    return false;
  }
}

/**
 * Bilinen kategori anahtarlarini kanoniklestirir.
 * Karsi turdeki anahtarlari reddeder; ozel/bilinmeyen metni oldugu gibi korur.
 */
export function resolveCashflowCategory(flowType: CashflowType, category: unknown): string {
  const trimmed = typeof category === "string" ? category.trim() : "";
  if (!trimmed) {
    throw new Error("Kategori bos olamaz.");
  }
  const upper = trimmed.toUpperCase();
  if (isIncomeFlowType(flowType)) {
    if (INCOME_CATEGORY_SET.has(upper)) return upper;
    if (EXPENSE_CATEGORY_SET.has(upper)) {
      throw new Error(`Gecersiz gelir kategorisi: ${String(category)}`);
    }
    return trimmed;
  }
  if (EXPENSE_CATEGORY_SET.has(upper)) return upper;
  if (INCOME_CATEGORY_SET.has(upper)) {
    throw new Error(`Gecersiz gider kategorisi: ${String(category)}`);
  }
  return trimmed;
}

/**
 * YYYY-MM-DD bicimindeki takvim tarihinin gecerliligini katı sekilde dogrular.
 */
export function isValidIsoDate(dateStr: string): boolean {
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = dateStr.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

/**
 * Gelir veya gider kaydini dogrular ve normalize edilmis CashflowEntry uretir.
 * Sifir/negatif tutar, gecersiz tarih veya gecersiz kategori durumlarinda hata firlatir.
 */
export function createCashflowEntry(input: CashflowEntryInput): CashflowEntry {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (id.length === 0) {
    throw new Error("Kayit kimligi (id) bos olamaz.");
  }

  if (!VALID_CURRENCIES.has(input.currency)) {
    throw new Error("Gecersiz para birimi.");
  }

  if (!isValidIsoDate(input.flowDate)) {
    throw new Error("Gecersiz tarih formati. YYYY-MM-DD bekleniyor.");
  }

  const flowType = normalizeCashflowType(input.flowType);
  const normalizedCategory = resolveCashflowCategory(flowType, input.category);

  const amount = parseFiniteDecimal(input.amount, "Tutar");
  if (amount.lte(ZERO)) {
    throw new Error("Tutar sifirdan buyuk olmalidir.");
  }

  const cleanUpdatedAt =
    typeof input.updatedAt === "string" && input.updatedAt.trim()
      ? input.updatedAt.trim()
      : undefined;

  return {
    id,
    flowType,
    category: normalizedCategory as CashflowCategory,
    amount: amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    currency: input.currency,
    flowDate: input.flowDate,
    isRecurring: Boolean(input.isRecurring),
    note: typeof input.note === "string" ? input.note.trim() : "",
    ...(cleanUpdatedAt ? { updatedAt: cleanUpdatedAt } : {}),
  };
}

/**
 * Gelir-gider kayitlarini donem ve para birimi bazinda ozetler.
 */
export function summarizeCashflows(
  entries: ReadonlyArray<CashflowEntry>,
  options: CashflowSummaryOptions = {},
): CashflowSummary {
  const targetCurrency: CurrencyCode = options.currency ?? "TRY";

  if (options.startDate !== undefined && !isValidIsoDate(options.startDate)) {
    throw new Error("Baslangic tarihi gecersiz.");
  }
  if (options.endDate !== undefined && !isValidIsoDate(options.endDate)) {
    throw new Error("Bitis tarihi gecersiz.");
  }
  if (
    options.startDate !== undefined &&
    options.endDate !== undefined &&
    options.startDate > options.endDate
  ) {
    throw new Error("Baslangic tarihi bitis tarihinden buyuk olamaz.");
  }

  let totalIncome = ZERO;
  let totalFixedExpense = ZERO;
  let totalVariableExpense = ZERO;
  const incomeMap = new Map<string, Decimal>();
  const expenseMap = new Map<string, Decimal>();
  let entryCount = 0;

  for (const rawEntry of entries) {
    const entry = createCashflowEntry(rawEntry);
    if (entry.currency !== targetCurrency) {
      continue;
    }
    if (options.startDate && entry.flowDate < options.startDate) {
      continue;
    }
    if (options.endDate && entry.flowDate > options.endDate) {
      continue;
    }

    const amount = new Decimal(entry.amount);
    entryCount += 1;

    if (isIncomeFlowType(entry.flowType)) {
      totalIncome = totalIncome.plus(amount);
      incomeMap.set(entry.category, (incomeMap.get(entry.category) ?? ZERO).plus(amount));
    } else if (entry.flowType === "FIXED_EXPENSE") {
      totalFixedExpense = totalFixedExpense.plus(amount);
      expenseMap.set(entry.category, (expenseMap.get(entry.category) ?? ZERO).plus(amount));
    } else {
      totalVariableExpense = totalVariableExpense.plus(amount);
      expenseMap.set(entry.category, (expenseMap.get(entry.category) ?? ZERO).plus(amount));
    }
  }

  const totalExpense = totalFixedExpense.plus(totalVariableExpense);
  const netCashflow = totalIncome.minus(totalExpense);
  const savingsRatePct = totalIncome.lte(ZERO)
    ? ZERO
    : netCashflow.div(totalIncome).mul(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const incomeByCategory: Record<string, NumericString> = {};
  for (const [cat, val] of incomeMap.entries()) {
    incomeByCategory[cat] = val.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  }

  const expenseByCategory: Record<string, NumericString> = {};
  for (const [cat, val] of expenseMap.entries()) {
    expenseByCategory[cat] = val.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  }

  return {
    currency: targetCurrency,
    totalIncome: totalIncome.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    totalFixedExpense: totalFixedExpense.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    totalVariableExpense: totalVariableExpense.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    totalExpense: totalExpense.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    netCashflow: netCashflow.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    savingsRatePct: savingsRatePct.toFixed(2),
    incomeByCategory,
    expenseByCategory,
    entryCount,
  };
}

/**
 * Kayitlari YYYY-MM aylik donemlere gore kronolojik sirali ozetler.
 */
export function groupCashflowsByMonth(
  entries: ReadonlyArray<CashflowEntry>,
  currency: CurrencyCode = "TRY",
): MonthlyCashflowSummary[] {
  const byMonth = new Map<string, CashflowEntry[]>();

  for (const rawEntry of entries) {
    const entry = createCashflowEntry(rawEntry);
    if (entry.currency !== currency) {
      continue;
    }
    const period = entry.flowDate.slice(0, 7);
    const list = byMonth.get(period) ?? [];
    list.push(entry);
    byMonth.set(period, list);
  }

  const periods = Array.from(byMonth.keys()).sort();
  return periods.map((period) => {
    const summary = summarizeCashflows(byMonth.get(period) ?? [], { currency });
    return {
      period,
      currency,
      totalIncome: summary.totalIncome,
      totalExpense: summary.totalExpense,
      netCashflow: summary.netCashflow,
      savingsRatePct: summary.savingsRatePct,
    };
  });
}
