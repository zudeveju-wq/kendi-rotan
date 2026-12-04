import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import type { CurrencyCode } from "./types";

export const PRIVACY_MASK = "****";

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  TRY: "TL",
  USD: "USD",
  EUR: "EUR",
};

function groupThousandsTr(integerPart: string): string {
  return integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Parasal tutari deterministic bicimde formatlar; gizlilik modu aciksa "****" dondurur.
 */
export function formatMoney(
  amount: DecimalInput,
  currency: CurrencyCode = "TRY",
  isPrivate = false,
): string {
  if (isPrivate) {
    return PRIVACY_MASK;
  }

  let parsed: Decimal;
  try {
    parsed = new Decimal(amount);
  } catch {
    return PRIVACY_MASK;
  }

  if (!parsed.isFinite()) {
    return PRIVACY_MASK;
  }

  const isNegative = parsed.isNegative();
  const absFixed = parsed.abs().toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  const [intPart, decPart] = absFixed.split(".");
  const grouped = groupThousandsTr(intPart ?? "0");
  const sign = isNegative ? "-" : "";

  return `${sign}${grouped},${decPart ?? "00"} ${CURRENCY_LABELS[currency]}`;
}

/**
 * Metinsel veya sayisal bir degeri gizlilik moduna gore maskeler.
 */
export function maskSensitiveValue(value: string, isPrivate: boolean): string {
  return isPrivate ? PRIVACY_MASK : value;
}

/**
 * Oran/yuzde gibi metrikleri istege bagli olarak maskeler.
 */
export function formatPercentageMetric(
  pctValue: DecimalInput,
  isPrivate: boolean,
  maskPercentages = false,
): string {
  if (isPrivate && maskPercentages) {
    return PRIVACY_MASK;
  }

  let parsed: Decimal;
  try {
    parsed = new Decimal(pctValue);
  } catch {
    return PRIVACY_MASK;
  }

  if (!parsed.isFinite()) {
    return PRIVACY_MASK;
  }

  return `%${parsed.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)}`;
}
