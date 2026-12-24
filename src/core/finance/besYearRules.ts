import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import { formatScale, requireIsoDate, requirePositiveDecimal } from "./trValidation";
import type { NumericString } from "./types";

const MONTHS_PER_YEAR = new Decimal(12);

/**
 * Yil verilmeyen eski cagrilar icin varsayilan kural yili (B1: 2026 davranisi korunur).
 */
export const BES_DEFAULT_RULE_YEAR = 2026;

/**
 * Yillik aylik brut asgari ucret tablosu (TL/ay).
 * Yeni yilda yalnizca bu tabloya tek satir eklenir.
 */
export const BES_MONTHLY_GROSS_MIN_WAGE_BY_YEAR: Readonly<Record<number, NumericString>> = {
  2024: "20002.50",
  2025: "26005.50",
  2026: "33030.00",
  2027: "42966.00",
};

const SORTED_WAGE_YEARS = Object.keys(BES_MONTHLY_GROSS_MIN_WAGE_BY_YEAR)
  .map(Number)
  .sort((a, b) => a - b);

export const BES_EARLIEST_KNOWN_WAGE_YEAR = SORTED_WAGE_YEARS[0];
export const BES_LATEST_KNOWN_WAGE_YEAR = SORTED_WAGE_YEARS[SORTED_WAGE_YEARS.length - 1];

export interface BesAnnualMinWageResolution {
  requestedYear: number;
  resolvedFromYear: number;
  monthlyGrossMinimumWage: NumericString;
  annualGrossMinimumWage: NumericString;
  isFallbackToLatest: boolean;
  isCustomWage: boolean;
}

function requireValidRuleYear(year: number): number {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    throw new Error("BES kural yili gecerli bir tamsayi olmalidir.");
  }
  return year;
}

function annualWageForKnownYear(year: number): {
  monthlyGrossMinimumWage: NumericString;
  annualGrossMinimumWage: NumericString;
} {
  const monthly = new Decimal(BES_MONTHLY_GROSS_MIN_WAGE_BY_YEAR[year]);
  return {
    monthlyGrossMinimumWage: formatScale(monthly, 2),
    annualGrossMinimumWage: formatScale(monthly.mul(MONTHS_PER_YEAR), 2),
  };
}

/**
 * Odeme yilina gore BES devlet katkisi oranini dondurur.
 * 2026 ve sonrasi: %20, 2022-2025: %30, 2021 ve oncesi: %25.
 * Yil verilmezse 2026 kurali (%20) uygulanir.
 */
export function getBesStateMatchRateForYear(year?: number): NumericString {
  const targetYear = year === undefined ? BES_DEFAULT_RULE_YEAR : requireValidRuleYear(year);
  if (targetYear >= 2026) {
    return "0.20";
  }
  if (targetYear >= 2022) {
    return "0.30";
  }
  return "0.25";
}

/**
 * ISO odeme tarihinden (YYYY-MM-DD) BES devlet katkisi oranini dondurur.
 */
export function getBesStateMatchRateForDate(paymentDate?: string): NumericString {
  if (paymentDate === undefined) {
    return getBesStateMatchRateForYear(BES_DEFAULT_RULE_YEAR);
  }
  const validDate = requireIsoDate(paymentDate, "BES odeme tarihi");
  return getBesStateMatchRateForYear(Number(validDate.slice(0, 4)));
}

/**
 * Verilen yil icin tablodaki yillik brut asgari ucreti dondurur.
 * Tabloda olmayan ileri yillarda son bilinen yilin degeri kullanilir (isFallbackToLatest = true).
 */
export function getBesAnnualGrossMinWageForYear(year?: number): BesAnnualMinWageResolution {
  const requestedYear = year === undefined ? BES_DEFAULT_RULE_YEAR : requireValidRuleYear(year);
  if (Object.hasOwn(BES_MONTHLY_GROSS_MIN_WAGE_BY_YEAR, requestedYear)) {
    const wages = annualWageForKnownYear(requestedYear);
    return {
      requestedYear,
      resolvedFromYear: requestedYear,
      ...wages,
      isFallbackToLatest: false,
      isCustomWage: false,
    };
  }
  if (requestedYear > BES_LATEST_KNOWN_WAGE_YEAR) {
    const wages = annualWageForKnownYear(BES_LATEST_KNOWN_WAGE_YEAR);
    return {
      requestedYear,
      resolvedFromYear: BES_LATEST_KNOWN_WAGE_YEAR,
      ...wages,
      isFallbackToLatest: true,
      isCustomWage: false,
    };
  }
  const wages = annualWageForKnownYear(BES_EARLIEST_KNOWN_WAGE_YEAR);
  return {
    requestedYear,
    resolvedFromYear: BES_EARLIEST_KNOWN_WAGE_YEAR,
    ...wages,
    isFallbackToLatest: false,
    isCustomWage: false,
  };
}

/**
 * Verilen yillik ucretin tablodaki tanimli yillik ucretlerden birine esit olup olmadigini kontrol eder.
 */
export function isTableBesAnnualGrossMinWage(value: DecimalInput): boolean {
  const dec = requirePositiveDecimal(value, "Yillik brut asgari ucret");
  for (const year of SORTED_WAGE_YEARS) {
    const tableAnnual = new Decimal(BES_MONTHLY_GROSS_MIN_WAGE_BY_YEAR[year]).mul(MONTHS_PER_YEAR);
    if (dec.eq(tableAnnual)) {
      return true;
    }
  }
  return false;
}

/**
 * B3 kurali: Kayitli ucret tablodaki yillik ucretlerden birine esitse "otomatik" sayilir
 * ve hedef yilin tablo degeri kullanilir; degilse kullanicinin ozel ucreti korunur.
 */
export function resolveBesAnnualGrossMinWage(input: {
  year?: number;
  storedAnnualGrossMinimumWage?: DecimalInput | null;
}): BesAnnualMinWageResolution {
  const tableResolution = getBesAnnualGrossMinWageForYear(input.year);
  const rawStored = input.storedAnnualGrossMinimumWage;
  if (rawStored === undefined || rawStored === null || String(rawStored).trim().length === 0) {
    return tableResolution;
  }
  const stored = requirePositiveDecimal(rawStored, "Yillik brut asgari ucret");
  if (isTableBesAnnualGrossMinWage(stored)) {
    return tableResolution;
  }
  return {
    requestedYear: tableResolution.requestedYear,
    resolvedFromYear: tableResolution.requestedYear,
    monthlyGrossMinimumWage: formatScale(stored.div(MONTHS_PER_YEAR), 2),
    annualGrossMinimumWage: formatScale(stored, 2),
    isFallbackToLatest: false,
    isCustomWage: true,
  };
}

/**
 * Tabloda olmayan ileri yil icin tavan kartinda gosterilecek tek satirlik bilgilendirme notu.
 */
export function formatBesWageFallbackNote(resolution: {
  requestedYear: number;
  resolvedFromYear: number;
  isFallbackToLatest: boolean;
}): string | null {
  if (!resolution.isFallbackToLatest) {
    return null;
  }
  return `${resolution.requestedYear} asgari ücreti henüz tanımlı değil; ${resolution.resolvedFromYear} değeriyle hesaplandı.`;
}
