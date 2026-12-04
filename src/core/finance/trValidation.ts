import Decimal from "decimal.js";
import { isValidIsoDate } from "./cashflowEngine";
import { parseFiniteDecimal } from "./fireEngine";
import type { DecimalInput } from "./index";
import type { CurrencyCode, NumericString } from "./types";

const ALLOWED_CURRENCIES: ReadonlySet<string> = new Set(["TRY", "USD", "EUR"]);

/** Decimal degerini belirtilen olcege (scale) ROUND_HALF_UP ile bicimlendirir. */
export function formatScale(value: Decimal, scale: number): NumericString {
  const rounded = value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
  return (rounded.isZero() ? new Decimal(0) : rounded).toFixed(scale);
}

/** Girdiyi sonlu pozitif Decimal olarak dogrular; <= 0 veya gecersizse Poka-Yoke hatasi firlatir. */
export function requirePositiveDecimal(value: DecimalInput, label: string): Decimal {
  const parsed = parseFiniteDecimal(value, label);
  if (parsed.lte(0)) {
    throw new Error(`${label} pozitif olmalidir.`);
  }
  return parsed;
}

/** Girdiyi sonlu negatif olmayan Decimal olarak dogrular; < 0 veya gecersizse Poka-Yoke hatasi firlatir. */
export function requireNonNegativeDecimal(value: DecimalInput, label: string): Decimal {
  const parsed = parseFiniteDecimal(value, label);
  if (parsed.isNegative()) {
    throw new Error(`${label} negatif olamaz.`);
  }
  return parsed;
}

/** Girdiyi (0, 1] araliginda oran olarak dogrular. */
export function requireUnitRate(value: DecimalInput, label: string): Decimal {
  const parsed = parseFiniteDecimal(value, label);
  if (parsed.lte(0) || parsed.gt(1)) {
    throw new Error(`${label} (0, 1] araliginda olmalidir.`);
  }
  return parsed;
}

/** Bos olmayan, makul uzunlukta bir metin/sembol tokeni dogrular. */
export function requireSymbolOrId(value: string, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`${label} metin olmalidir.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new Error(`${label} 1-64 karakter araliginda olmalidir.`);
  }
  return trimmed;
}

/** Para biriminin TRY | USD | EUR oldugunu dogrular. */
export function requireCurrency(currency: string, label = "Para birimi"): CurrencyCode {
  if (!ALLOWED_CURRENCIES.has(currency)) {
    throw new Error(`${label} TRY, USD veya EUR olmalidir.`);
  }
  return currency as CurrencyCode;
}

/** YYYY-MM-DD formatinda gecerli tarih dogrular. */
export function requireIsoDate(dateStr: string, label = "Tarih"): string {
  if (!isValidIsoDate(dateStr)) {
    throw new Error(`${label} gecerli bir YYYY-MM-DD tarihi olmalidir.`);
  }
  return dateStr;
}
