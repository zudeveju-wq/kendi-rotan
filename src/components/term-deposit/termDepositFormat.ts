import Decimal from "decimal.js";
import { formatPercentageMetric } from "@/core/finance";

/** Türkçe yüzde biçimi: "45" -> "%45,00", "17.5" -> "%17,50". */
export function formatTrPercent(value: string | number | Decimal): string {
  return formatPercentageMetric(value, false, false);
}

/** Kullanıcı girdisindeki virgülü noktaya çevirir ve boşlukları temizler. */
export function normalizeDecimalInput(raw: string): string {
  return raw.trim().replace(/\s+/g, "").replace(",", ".");
}

/** YYYY-MM-DD tarihini Türkçe kısa görünüme (GG.AA.YYYY) çevirir. */
export function formatTrDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function isPositiveDecimalText(raw: string): boolean {
  const normalized = normalizeDecimalInput(raw);
  if (!normalized) return false;
  try {
    const dec = new Decimal(normalized);
    return dec.isFinite() && dec.gt(0);
  } catch {
    return false;
  }
}

export function isNonNegativeDecimalText(raw: string): boolean {
  const normalized = normalizeDecimalInput(raw);
  if (!normalized) return false;
  try {
    const dec = new Decimal(normalized);
    return dec.isFinite() && dec.gte(0);
  } catch {
    return false;
  }
}
