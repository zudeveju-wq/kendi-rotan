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
 * Fiyat < 0.0001 ise 8, < 0.01 ise 6, < 1 ise 4, aksi halde 2 ondalik.
 * Grafik ekseni ve kotasyon olcegi bunu kullanir.
 */
export function quoteFractionDigits(amount: DecimalInput): number {
  try {
    const parsed = new Decimal(amount);
    if (!parsed.isFinite()) {
      return 2;
    }
    const abs = parsed.abs();
    if (abs.isZero()) {
      return 2;
    }
    if (abs.lt("0.0001")) {
      return 8;
    }
    if (abs.lt("0.01")) {
      return 6;
    }
    return abs.lt(1) ? 4 : 2;
  } catch {
    return 2;
  }
}

/**
 * Birim fiyat ve birim maliyet (WAC) icin anlamli ondalik basamak sayisi.
 * < 1 icin en az 4, >= 1 icin en az 2 hane gosterir; anlamli basamaklari 8 haneye kadar korur.
 */
export function unitPriceFractionDigits(amount: DecimalInput, maxDigits = 8): number {
  try {
    const parsed = new Decimal(amount);
    if (!parsed.isFinite()) {
      return 2;
    }
    const abs = parsed.abs();
    if (abs.isZero()) {
      return 2;
    }
    const minDigits = abs.lt(1) ? 4 : 2;
    const boundedMax = Math.max(minDigits, Math.min(8, maxDigits));
    const fixed = abs.toDecimalPlaces(boundedMax, Decimal.ROUND_HALF_UP).toFixed(boundedMax);
    const trimmed = fixed.replace(/0+$/, "");
    const dotIndex = trimmed.indexOf(".");
    const significant = dotIndex >= 0 ? trimmed.length - dotIndex - 1 : 0;
    return Math.max(minDigits, Math.min(boundedMax, significant));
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
 * Birim fiyat veya agirlikli ortalama birim maliyeti (WAC) hassas bicimde formatlar
 * (0,9985 USD / 0,0866 USD / 0,10981 USD / 145,50 USD). Gizlilik modunda "****" doner.
 */
export function formatUnitPrice(
  amount: DecimalInput,
  currency: CurrencyCode = "TRY",
  isPrivate = false,
  maxDigits = 8,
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
  return `${formatGroupedAmount(parsed, unitPriceFractionDigits(parsed, maxDigits))} ${CURRENCY_LABELS[currency]}`;
}

/**
 * Piyasa kotasyonunu dinamik hassasiyetle formatlar (0,0612 USD / 0,10981 USD / 124,50 TL).
 * IEEE-754 float32/float64 artıklarını (ör. 7.230000019 -> 7,23 TL) decimal.js ile temizler.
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
  const abs = parsed.abs();
  const maxDigits = abs.gte(1) ? 4 : abs.gte("0.0001") ? 6 : 8;
  return formatUnitPrice(parsed, currency, false, maxDigits);
}

const AXIS_SUFFIX: Record<CurrencyCode, string> = {
  TRY: "₺",
  USD: "$",
  EUR: "€",
};

/** Eksen etiketi: < 10 en az 4 hane, < 0,01 en az 6, >= 10 tam 2 hane. */
function axisFractionBounds(abs: Decimal): { max: number; min: number } {
  if (!abs.isFinite() || abs.isZero() || abs.gte(10)) return { max: 2, min: 2 };
  if (abs.lt("0.0001")) return { max: 8, min: 6 };
  if (abs.lt("0.01")) return { max: 6, min: 4 };
  return { max: 4, min: 4 };
}

function formatAxisGrouped(parsed: Decimal): string {
  const { max, min } = axisFractionBounds(parsed.abs());
  const fixed = parsed.abs().toDecimalPlaces(max, Decimal.ROUND_HALF_UP).toFixed(max);
  const [intPart, decRaw] = fixed.split(".");
  let decPart = decRaw ?? "";
  while (decPart.length > min && decPart.endsWith("0")) decPart = decPart.slice(0, -1);
  const sign = parsed.isNegative() ? "-" : "";
  return `${sign}${groupThousandsTr(intPart ?? "0")},${decPart}`;
}

/** Lightweight Charts eksen/crosshair etiketi. tr-TR, fiyat büyüklüğüne göre basamak. */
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
  return `${formatAxisGrouped(parsed)} ${AXIS_SUFFIX[currency]}`;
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

  const body = parsed.abs().toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2).replace(".", ",");
  return parsed.isNegative() ? `-%${body}` : `%${body}`;
}

/** Grafik dönem değişimi: pozitif `+%5,00`, negatif `-%27,86`. */
export function formatSignedTrPercent(pctValue: DecimalInput): string {
  const formatted = formatPercentageMetric(pctValue, false, false);
  if (formatted.startsWith("-%") || formatted === "%0,00") return formatted;
  return `+${formatted}`;
}
