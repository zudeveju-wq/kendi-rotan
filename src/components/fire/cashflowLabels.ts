import {
  inferAutoFixedCashflowPreset,
  toDecimal,
  type CashflowCategory,
  type CashflowType,
} from "@/core/finance";
import {
  findCustomCashflowCategory,
  formatFallbackCustomCategoryId,
  pickFallbackCustomCategoryColor,
  type CustomCashflowCategory,
} from "./customCashflowCategories";

export const CATEGORY_LABELS: Record<CashflowCategory, string> = {
  SALARY: "Maaş",
  DIVIDEND: "Temettü",
  FREELANCE: "Ek Gelir",
  RENTAL: "Kira Geliri",
  OTHER_INCOME: "Diğer Gelir",
  HOUSING: "Konut / Kira",
  FOOD: "Gıda",
  TRANSPORT: "Ulaşım",
  UTILITIES: "Faturalar",
  HEALTH: "Sağlık",
  EDUCATION: "Eğitim",
  ENTERTAINMENT: "Yaşam / Eğlence",
  INVESTMENT: "Yatırım",
  LOAN_INSTALLMENT: "Kredi / Taksit",
  CREDIT_CARD: "Kredi Kartı",
  OTHER_EXPENSE: "Diğer Gider",
};

export const CASHFLOW_TYPE_OPTIONS: ReadonlyArray<{ value: CashflowType; label: string }> = [
  { value: "FIXED_INCOME", label: "Sabit Gelir" },
  { value: "INCOME", label: "Değişken Gelir" },
  { value: "FIXED_EXPENSE", label: "Sabit Gider" },
  { value: "VARIABLE_EXPENSE", label: "Değişken Gider" },
];

export interface QuickCashflowTag {
  id: string;
  label: string;
  category: CashflowCategory;
}

export const QUICK_EXPENSE_TAGS: ReadonlyArray<QuickCashflowTag> = [
  { id: "market", label: "Market", category: "FOOD" },
  { id: "kira", label: "Kira", category: "HOUSING" },
  { id: "kredi-taksit", label: "Kredi-Taksit", category: "LOAN_INSTALLMENT" },
  { id: "fatura", label: "Fatura", category: "UTILITIES" },
  { id: "ulasim", label: "Ulaşım", category: "TRANSPORT" },
  { id: "yeme-icme", label: "Yeme-İçme", category: "ENTERTAINMENT" },
  { id: "saglik", label: "Sağlık", category: "HEALTH" },
  { id: "diger-gider", label: "Diğer", category: "OTHER_EXPENSE" },
];

export const QUICK_INCOME_TAGS: ReadonlyArray<QuickCashflowTag> = [
  { id: "maas", label: "Maaş", category: "SALARY" },
  { id: "ek-gelir", label: "Ek Gelir", category: "FREELANCE" },
  { id: "temettu", label: "Temettü", category: "DIVIDEND" },
  { id: "kira-geliri", label: "Kira Geliri", category: "RENTAL" },
  { id: "diger-gelir", label: "Diğer", category: "OTHER_INCOME" },
];

export function getQuickCashflowTags(isIncome: boolean): ReadonlyArray<QuickCashflowTag> {
  return isIncome ? QUICK_INCOME_TAGS : QUICK_EXPENSE_TAGS;
}

/**
 * Seçilen kategori Maaş/Kira Geliri veya Kira/Kredi-Taksit ise otomatik sabit tür/tekrar döndürür.
 */
export function resolveCategoryAutoFixedType(
  category: CashflowCategory,
): { flowType: CashflowType; isRecurring: boolean } | null {
  return inferAutoFixedCashflowPreset(category);
}

/**
 * Açıklama boş bırakıldıysa seçili hızlı etiketin adını başlık/not olarak döndürür.
 */
export function resolveQuickCashflowNote(
  rawNote: string,
  selectedTag: QuickCashflowTag | null,
  category: string,
  customCategories?: ReadonlyArray<CustomCashflowCategory>,
): string {
  const trimmed = rawNote.trim();
  if (trimmed.length > 0) {
    return trimmed;
  }
  return selectedTag?.label ?? cashflowCategoryLabel(category, customCategories);
}

const EXPENSE_CATEGORY_COLORS: Partial<Record<CashflowCategory, string>> = {
  HOUSING: "var(--negative)",
  CREDIT_CARD: "var(--accent-primary)",
  LOAN_INSTALLMENT: "var(--accent-gold)",
  FOOD: "oklch(0.68 0.16 42)",
  INVESTMENT: "oklch(0.66 0.15 162)",
  UTILITIES: "oklch(0.68 0.13 210)",
  TRANSPORT: "oklch(0.66 0.13 190)",
  HEALTH: "oklch(0.66 0.17 345)",
  EDUCATION: "oklch(0.64 0.17 285)",
  ENTERTAINMENT: "oklch(0.66 0.16 315)",
  OTHER_EXPENSE: "oklch(0.64 0.04 256)",
};

const INCOME_CATEGORY_COLORS: Partial<Record<CashflowCategory, string>> = {
  SALARY: "var(--positive-text)",
  DIVIDEND: "var(--accent-primary)",
  FREELANCE: "var(--accent-gold)",
  RENTAL: "oklch(0.68 0.13 205)",
  OTHER_INCOME: "oklch(0.64 0.15 292)",
};

export function cashflowCategoryLabel(
  category: string,
  customCategories?: ReadonlyArray<CustomCashflowCategory>,
): string {
  if (Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, category)) {
    return CATEGORY_LABELS[category as CashflowCategory];
  }
  const custom = findCustomCashflowCategory(category, customCategories);
  if (custom) return custom.name;
  return formatFallbackCustomCategoryId(category) ?? category;
}

export function expenseCategoryColor(
  category: string,
  customCategories?: ReadonlyArray<CustomCashflowCategory>,
): string {
  const custom = findCustomCashflowCategory(category, customCategories);
  if (custom) return custom.color;
  if (category.trim().startsWith("cat_")) return pickFallbackCustomCategoryColor(category);
  return EXPENSE_CATEGORY_COLORS[category as CashflowCategory] ?? "var(--negative)";
}

export function incomeCategoryColor(
  category: string,
  customCategories?: ReadonlyArray<CustomCashflowCategory>,
): string {
  const custom = findCustomCashflowCategory(category, customCategories);
  if (custom) return custom.color;
  if (category.trim().startsWith("cat_")) return pickFallbackCustomCategoryColor(category);
  return INCOME_CATEGORY_COLORS[category as CashflowCategory] ?? "var(--positive-text)";
}

const TR_MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
] as const;

const TR_MONTHS_SHORT = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
] as const;

/**
 * Güncel ay doluysa onu, değilse kayıt bulunan en son ayı açılış ayı seçer.
 */
export function resolveOpeningBudgetMonth(
  cashflows: ReadonlyArray<{ flowDate: string }>,
  templates: ReadonlyArray<{ startMonth: string; endMonth?: string | null; active?: boolean }>,
  todayMonth: string,
): string {
  const covers = (month: string) => {
    if (cashflows.some((cf) => cf.flowDate.startsWith(month))) return true;
    return templates.some((tpl) => {
      if (tpl.active === false) return false;
      if (!/^\d{4}-\d{2}$/.test(tpl.startMonth) || tpl.startMonth > month) return false;
      if (tpl.endMonth && tpl.endMonth < month) return false;
      return true;
    });
  };
  if (covers(todayMonth)) return todayMonth;
  const manual = cashflows
    .map((cf) => cf.flowDate.slice(0, 7))
    .filter((month) => /^\d{4}-\d{2}$/.test(month))
    .sort();
  const pastOrCurrent = manual.filter((month) => month <= todayMonth);
  return pastOrCurrent.at(-1) ?? manual.at(-1) ?? todayMonth;
}

export function formatYearMonthTr(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) {
    return ym;
  }
  const year = ym.slice(0, 4);
  const idx = Number(ym.slice(5, 7)) - 1;
  const label = TR_MONTHS[idx] ?? ym.slice(5, 7);
  return `${label} ${year}`;
}

export function formatShortMonthTr(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) {
    return ym;
  }
  const yearShort = ym.slice(2, 4);
  const idx = Number(ym.slice(5, 7)) - 1;
  const label = TR_MONTHS_SHORT[idx] ?? ym.slice(5, 7);
  return `${label} '${yearShort}`;
}

/**
 * Oran formatindaki ("0.05") reel getiriyi yuzde giris metnine ("5") donusturur.
 */
export function ratioToPercentInput(ratioStr: string): string {
  try {
    const dec = toDecimal(ratioStr).mul(100);
    return dec.toDecimalPlaces(2).toString();
  } catch {
    return "";
  }
}

/**
 * Kullanicinin girdigi yuzde degerini ("5" veya "7,5") oran formatina ("0.05") cevirir.
 */
export function percentInputToRatio(percentStr: string): string | null {
  const normalized = percentStr.trim().replace(",", ".");
  if (!normalized || normalized === "-" || normalized === ".") {
    return null;
  }
  try {
    const dec = toDecimal(normalized);
    if (!dec.isFinite()) {
      return null;
    }
    return dec.div(100).toDecimalPlaces(6).toString();
  } catch {
    return null;
  }
}
