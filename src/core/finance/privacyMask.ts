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
 * Fiyat < 1 ise 4, aksi halde 2 ondalik. Grafik ekseni ve kotasyon etiketi bu olcegi kullanir.
 */
export function quoteFractionDigits(amount: DecimalInput): number {
  try {
    const parsed = new Decimal(amount);
    if (!parsed.isFinite()) {
      return 2;
    }
    return parsed.abs().lt(1) ? 4 : 2;
  } catch {
    return 2;
  }
}

function formatGroupedAmount(parsed: Decimal, digits: number): string {
  const isNegative = parsed.isNegative();
  const absFixed = parsed.abs().toDecimalPlaces(digits, Decimal.ROUND_HALF_UP).toFixed(digits);
  const [intPart, decPart] = absFixed.split(".");
  const grouped = groupThousandsTr(intPart ?? "0");
  const sign = isNegative ? "-" : "";
  return `${sign}${grouped},${decPart ?? "0".repeat(digits)}`;
}

/**
 * Piyasa kotasyonunu dinamik hassasiyetle formatlar (0,0612 USD / 124,50 TL).
 */
export function formatQuotePrice(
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
  return `${formatGroupedAmount(parsed, quoteFractionDigits(parsed))} ${CURRENCY_LABELS[currency]}`;
}

const AXIS_SUFFIX: Record<CurrencyCode, string> = {
  TRY: "₺",
  USD: "$",
  EUR: "€",
};

/** Lightweight Charts eksen/crosshair etiketi. */
export function formatAxisQuote(amount: DecimalInput, currency: CurrencyCode): string {
  let parsed: Decimal;
  try {
    parsed = new Decimal(amount);
  } catch {
    return "";
  }
  if (!parsed.isFinite()) {
    return "";
  }
  return `${formatGroupedAmount(parsed, quoteFractionDigits(parsed))} ${AXIS_SUFFIX[currency]}`;
}

/**
 * Kripto USD fiyatinin guncel kurla TL karsiligi. Ana etiketin altinda ikincil satir.
 */
export function formatApproxTry(priceUsd: DecimalInput, usdTryRate: DecimalInput): string | null {
  try {
    const usd = new Decimal(priceUsd);
    const rate = new Decimal(usdTryRate);
    if (!usd.isFinite() || !rate.isFinite() || rate.lte(0) || usd.lte(0)) {
      return null;
    }
    const tryAmount = usd.mul(rate);
    return `≈ ₺${formatGroupedAmount(tryAmount, quoteFractionDigits(tryAmount))}`;
  } catch {
    return null;
  }
}

/**
 * TL toplam varligin guncel kurla yaklasik USD karsiligi (or. "≈ $34.722").
 * Gizlilik modu aciksa "****" dondurur.
 */
export function formatApproxUsd(
  amountTry: DecimalInput,
  usdTryRate: DecimalInput,
  isPrivate = false,
): string | null {
  if (isPrivate) {
    return PRIVACY_MASK;
  }
  try {
    const tryDec = new Decimal(amountTry);
    const rateDec = new Decimal(usdTryRate);
    if (!tryDec.isFinite() || !rateDec.isFinite() || rateDec.lte(0)) {
      return null;
    }
    const usd = tryDec.div(rateDec);
    const isNegative = usd.isNegative();
    const absUsd = usd.abs();
    const sign = isNegative ? "-" : "";
    if (absUsd.isZero() || absUsd.gte(100)) {
      const roundedInt = absUsd.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
      return `≈ ${sign}$${groupThousandsTr(roundedInt)}`;
    }
    return `≈ ${sign}$${formatGroupedAmount(absUsd, 2)}`;
  } catch {
    return null;
  }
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
