import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { decimalsEqual } from "./backupDiffFormatters";

/** Bastaki sifir ("01") kimlik veya nottur; sayi sayilmaz, metin olarak karsilastirilir. */
const NUMERIC_STRING_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/**
 * C5: Kural tersine dondu — her kayit turunde butun alanlar karsilastirilir;
 * yalniz gerekceli kisa yok sayma listesi disarida kalir.
 */
export const DIFF_IGNORED_KEYS = {
  cashflow: new Set<string>(["updatedAt"]),
  holding: new Set<string>([
    "marketValueTry",
    "priceSource",
    "priceAsOf",
    "staleSince",
    "lastError",
    "trades",
    "corporateActions",
    "averageCostTry",
    "averageCostUsdHistorical",
    "realizedPnlTry",
    "realizedPnlUsd",
    "updatedAt",
  ]),
  holdingTrade: new Set<string>([
    "costTry",
    "costUsdHistorical",
    "realizedPnlTry",
    "realizedPnlUsd",
    "proceedsTry",
    "updatedAt",
  ]),
  corporateAction: new Set<string>(["appliedAt"]),
  debt: new Set<string>(["updatedAt", "deletedAt"]),
  termDeposit: new Set<string>(["updatedAt", "deletedAt"]),
  besContract: new Set<string>([]),
  besPending: new Set<string>([]),
  recurringTemplate: new Set<string>([]),
  dividend: new Set<string>([]),
  portfolio: new Set<string>(["createdAt", "updatedAt"]),
  customCategory: new Set<string>(["createdAt"]),
  quickEntry: new Set<string>(["updatedAt"]),
  snapshot: new Set<string>(["fingerprint"]),
} as const;

export function isActiveRecord(item: unknown): boolean {
  if (!item || typeof item !== "object") return false;
  const rec = item as Record<string, unknown>;
  if (!Object.hasOwn(rec, "deletedAt")) return true;
  const deletedAt = rec.deletedAt;
  return deletedAt === undefined || deletedAt === null || (typeof deletedAt === "string" && deletedAt.trim() === "");
}

function isEmptyOptional(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

function isNumericComparable(value: unknown): value is string | number {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && NUMERIC_STRING_RE.test(value.trim());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function valuesSemanticallyEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (isEmptyOptional(a) && isEmptyOptional(b)) return true;
  if ((a === false && b === undefined) || (a === undefined && b === false)) return true;
  if (isNumericComparable(a) && isNumericComparable(b)) {
    return decimalsEqual(a, b);
  }
  if (typeof a === "string" && typeof b === "string") {
    return a.trim() === b.trim();
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, idx) => valuesSemanticallyEqual(item, b[idx]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set<string>([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const va = Object.hasOwn(a, key) ? a[key] : undefined;
      const vb = Object.hasOwn(b, key) ? b[key] : undefined;
      if (!valuesSemanticallyEqual(va, vb)) return false;
    }
    return true;
  }
  return false;
}

export function areRecordsSemanticallyEqual<T extends object>(
  a: T,
  b: T,
  ignoredKeys: ReadonlySet<string>,
): boolean {
  const recA = a as unknown as Record<string, unknown>;
  const recB = b as unknown as Record<string, unknown>;
  const keys = new Set<string>([...Object.keys(recA), ...Object.keys(recB)]);
  for (const key of keys) {
    if (ignoredKeys.has(key)) continue;
    const va = Object.hasOwn(recA, key) ? recA[key] : undefined;
    const vb = Object.hasOwn(recB, key) ? recB[key] : undefined;
    if (!valuesSemanticallyEqual(va, vb)) return false;
  }
  return true;
}

/**
 * L4 + C5: Varlikta yok sayma listesi disindaki tum alanlar karsilastirilir;
 * marketValueTry yalniz updatedAt da degismisse (elle deger duzenlemesi) fark sayilir.
 */
export function areHoldingsSemanticallyEqual(a: HoldingRecord, b: HoldingRecord): boolean {
  if (!areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.holding)) {
    return false;
  }
  const valueDiffers = !decimalsEqual(a.marketValueTry, b.marketValueTry);
  const updatedAtDiffers = (a.updatedAt ?? "") !== (b.updatedAt ?? "");
  return !(valueDiffers && updatedAtDiffers);
}
