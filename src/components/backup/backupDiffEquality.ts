import { toDecimal } from "@/core/finance";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { decimalsEqual } from "./backupDiffFormatters";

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

/**
 * FARK-SAYI-METIN: Yalniz burada listelenen alanlar Decimal ile karsilastirilir.
 * Diger metin alanlari (kimlik, not, dis islem no vb.) kirpilmis metin olarak karsilastirilir.
 */
export const DIFF_NUMERIC_KEYS = {
  cashflow: new Set<string>(["amount"]),
  holding: new Set<string>([
    "marketValueTry",
    "quantity",
    "costTry",
    "unitPrice",
    "fxAtTradeDate",
    "costUsdHistorical",
  ]),
  holdingTrade: new Set<string>(["quantity", "unitPrice", "feeAmount", "fxAtTradeDate"]),
  corporateAction: new Set<string>([
    "ratioNumerator",
    "ratioDenominator",
    "ratePct",
    "subscriptionPrice",
    "commission",
    "usdTryRate",
    "preQuantity",
    "postQuantity",
  ]),
  debt: new Set<string>([
    "remainingAmount",
    "monthlyPayment",
    "totalInstallments",
    "remainingInstallments",
    "dueDay",
  ]),
  termDeposit: new Set<string>(["principal", "annualGrossRate", "withholdingTaxRate"]),
  besContract: new Set<string>([
    "participantPrincipalTry",
    "statePrincipalTry",
    "pendingContributionTry",
    "recurringPlan.amountTry",
    "recurringPlan.dayOfMonth",
    "recurringPlan.settlementDays",
    "funds[].weightPercent",
  ]),
  besPending: new Set<string>(["amountTry", "settlementDays"]),
  recurringTemplate: new Set<string>(["dayOfMonth", "revisions[].amount"]),
  dividend: new Set<string>(["grossAmount", "withholdingTax", "fxRateTry"]),
  portfolio: new Set<string>([]),
  customCategory: new Set<string>([]),
  quickEntry: new Set<string>([
    "amount",
    "quantity",
    "unitPrice",
    "costTry",
    "fxAtTradeDate",
    "costUsdHistorical",
  ]),
  snapshot: new Set<string>(["netWorth"]),
} as const;

const EMPTY_NUMERIC_KEYS: ReadonlySet<string> = new Set<string>();
const NUMERIC_LITERAL_RE = /^-?\d+(?:\.\d+)?$/;
const SINGLE_COMMA_DECIMAL_RE = /^-?\d+,\d+$/;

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

function parseExactNumericString(value: unknown): string | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (NUMERIC_LITERAL_RE.test(trimmed)) return trimmed;
  if (SINGLE_COMMA_DECIMAL_RE.test(trimmed)) return trimmed.replace(",", ".");
  return null;
}

function exactDecimalsEqual(a: string, b: string): boolean {
  try {
    return toDecimal(a).equals(toDecimal(b));
  } catch {
    return false;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function areObjectsEqual(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  fieldPath: string,
  numericKeys: ReadonlySet<string>,
): boolean {
  const keys = new Set<string>([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const va = Object.hasOwn(a, key) ? a[key] : undefined;
    const vb = Object.hasOwn(b, key) ? b[key] : undefined;
    const nextPath = fieldPath ? `${fieldPath}.${key}` : key;
    if (!valuesSemanticallyEqual(va, vb, nextPath, numericKeys)) return false;
  }
  return true;
}

export function valuesSemanticallyEqual(
  a: unknown,
  b: unknown,
  fieldPath = "",
  numericKeys: ReadonlySet<string> = EMPTY_NUMERIC_KEYS,
): boolean {
  if (Object.is(a, b)) return true;
  if (isEmptyOptional(a) && isEmptyOptional(b)) return true;
  if ((a === false && b === undefined) || (a === undefined && b === false)) return true;
  if (numericKeys.has(fieldPath)) {
    const numA = parseExactNumericString(a);
    const numB = parseExactNumericString(b);
    if (numA !== null && numB !== null) return exactDecimalsEqual(numA, numB);
  }
  if (typeof a === "string" && typeof b === "string") {
    return a.trim() === b.trim();
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const elemPath = fieldPath ? `${fieldPath}[]` : "[]";
    return a.length === b.length && a.every((item, idx) => valuesSemanticallyEqual(item, b[idx], elemPath, numericKeys));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    return areObjectsEqual(a, b, fieldPath, numericKeys);
  }
  return false;
}

export function areRecordsSemanticallyEqual<T extends object>(
  a: T,
  b: T,
  ignoredKeys: ReadonlySet<string>,
  numericKeys: ReadonlySet<string> = EMPTY_NUMERIC_KEYS,
): boolean {
  const recA = a as unknown as Record<string, unknown>;
  const recB = b as unknown as Record<string, unknown>;
  const keys = new Set<string>([...Object.keys(recA), ...Object.keys(recB)]);
  for (const key of keys) {
    if (ignoredKeys.has(key)) continue;
    const va = Object.hasOwn(recA, key) ? recA[key] : undefined;
    const vb = Object.hasOwn(recB, key) ? recB[key] : undefined;
    if (!valuesSemanticallyEqual(va, vb, key, numericKeys)) return false;
  }
  return true;
}

/**
 * L4 + C5: Varlikta yok sayma listesi disindaki tum alanlar karsilastirilir;
 * marketValueTry yalniz updatedAt da degismisse (elle deger duzenlemesi) fark sayilir.
 */
export function areHoldingsSemanticallyEqual(a: HoldingRecord, b: HoldingRecord): boolean {
  if (!areRecordsSemanticallyEqual(a, b, DIFF_IGNORED_KEYS.holding, DIFF_NUMERIC_KEYS.holding)) {
    return false;
  }
  const valueDiffers = !decimalsEqual(a.marketValueTry, b.marketValueTry);
  const updatedAtDiffers = (a.updatedAt ?? "") !== (b.updatedAt ?? "");
  return !(valueDiffers && updatedAtDiffers);
}
