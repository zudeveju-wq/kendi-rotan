import { toDecimal, type CashflowCategory } from "@/core/finance";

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
  OTHER_EXPENSE: "Diğer Gider",
};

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
  return `${label} ${yearShort}`;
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
