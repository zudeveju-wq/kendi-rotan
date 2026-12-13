import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import { isValidYearMonth } from "./recurringCashflowEngine";
import { resolveDebtFxRate } from "./debtSchedule";
import type { CurrencyCode, NumericString } from "./types";
import {
  DEBT_MAX_INSTALLMENTS,
  DEBT_MAX_PROCESSED_MONTHS,
  DEBT_MAX_RECORDS,
  DEBT_NOTE_MAX_LEN,
  DEBT_TITLE_MAX_LEN,
  type DebtClosedReason,
  type DebtFxRates,
  type DebtInput,
  type DebtKind,
  type DebtPaymentOptions,
  type DebtPaymentResult,
  type DebtRecord,
  type DebtSummary,
  type DebtSummaryItem,
} from "./debtTypes";

const ZERO = new Decimal(0);
const VALID_CURRENCIES = new Set<CurrencyCode>(["TRY", "USD", "EUR"]);
const VALID_KINDS = new Set<DebtKind>(["installment", "loan", "credit_card", "other"]);
const VALID_CLOSED_REASONS = new Set<DebtClosedReason>(["paid_off", "early_closed", "refunded"]);
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T/;

function money2(value: Decimal): NumericString {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function parseStrictDecimal(value: DecimalInput, label: string): Decimal {
  if (typeof value === "string" && value.trim() === "") {
    throw new Error(`${label} boş olamaz.`);
  }
  const normalized = typeof value === "string" ? value.trim() : value;
  const parsed = new Decimal(normalized);
  if (!parsed.isFinite()) {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  return parsed;
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function sanitizeOptionalIsoTimestamp(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!ISO_TS_RE.test(trimmed)) return undefined;
  return Number.isNaN(Date.parse(trimmed)) ? undefined : trimmed;
}

export function normalizeProcessedMonths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string" && isValidYearMonth(item.trim())) {
      valid.add(item.trim());
    }
  }
  const sorted = Array.from(valid).sort();
  if (sorted.length > DEBT_MAX_PROCESSED_MONTHS) {
    return sorted.slice(sorted.length - DEBT_MAX_PROCESSED_MONTHS);
  }
  return sorted;
}

export function defaultCashflowCategoryForDebt(kind: DebtKind): string {
  return kind === "credit_card" ? "CREDIT_CARD" : "LOAN_INSTALLMENT";
}

/**
 * Akilli iki yonlu taksit hesaplayici (decimal.js, ROUND_HALF_UP, 2 ondalik).
 */
export function deriveInstallmentAmounts(params: {
  totalAmount?: DecimalInput;
  monthlyPayment?: DecimalInput;
  installmentCount: number;
}): { totalAmount: NumericString; monthlyPayment: NumericString } {
  if (
    !Number.isInteger(params.installmentCount) ||
    params.installmentCount < 1 ||
    params.installmentCount > DEBT_MAX_INSTALLMENTS
  ) {
    throw new Error(`Taksit sayısı 1 ile ${DEBT_MAX_INSTALLMENTS} arasında tam sayı olmalıdır.`);
  }
  const countDec = new Decimal(params.installmentCount);
  if (params.totalAmount !== undefined && String(params.totalAmount).trim() !== "") {
    const total = parseStrictDecimal(params.totalAmount, "Toplam tutar");
    if (total.lte(ZERO)) throw new Error("Toplam tutar sıfırdan büyük olmalıdır.");
    return {
      totalAmount: money2(total),
      monthlyPayment: money2(total.div(countDec)),
    };
  }
  if (params.monthlyPayment !== undefined && String(params.monthlyPayment).trim() !== "") {
    const monthly = parseStrictDecimal(params.monthlyPayment, "Aylık taksit");
    if (monthly.lte(ZERO)) throw new Error("Aylık taksit sıfırdan büyük olmalıdır.");
    return {
      totalAmount: money2(monthly.mul(countDec)),
      monthlyPayment: money2(monthly),
    };
  }
  throw new Error("Toplam tutar veya aylık taksit girilmelidir.");
}

/**
 * Borç / taksit kaydını sıkı doğrular ve normalize eder.
 * autoPayEnabled ve autoPostToCashflow varsayılan olarak false (opt-in) gelir.
 */
export function createDebtRecord(input: DebtInput): DebtRecord {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id || id.length > 100) throw new Error("Borç kimliği (id) geçersiz.");

  const title = sanitizeOptionalText(input.title, DEBT_TITLE_MAX_LEN);
  if (!title) throw new Error("Borç başlığı boş olamaz.");

  if (!VALID_KINDS.has(input.kind)) throw new Error("Geçersiz borç türü.");
  if (!VALID_CURRENCIES.has(input.currency)) throw new Error("Para birimi TRY, USD veya EUR olmalıdır.");

  const status = input.status === "paid" ? "paid" : "active";
  const remainingDec = parseStrictDecimal(input.remainingAmount, "Kalan tutar");
  if (status === "active" && remainingDec.lte(ZERO)) {
    throw new Error("Aktif borcun kalan tutarı sıfırdan büyük olmalıdır.");
  }
  if (status === "paid" && remainingDec.isNegative()) {
    throw new Error("Ödenmiş borcun kalan tutarı negatif olamaz.");
  }

  let monthlyPayment: NumericString | undefined;
  if (input.monthlyPayment !== undefined && String(input.monthlyPayment).trim() !== "") {
    const monthlyDec = parseStrictDecimal(input.monthlyPayment, "Aylık taksit");
    if (monthlyDec.lte(ZERO)) throw new Error("Aylık taksit sıfırdan büyük olmalıdır.");
    monthlyPayment = money2(monthlyDec);
  }

  let totalInstallments: number | undefined;
  if (input.totalInstallments !== undefined) {
    if (
      !Number.isInteger(input.totalInstallments) ||
      input.totalInstallments < 1 ||
      input.totalInstallments > DEBT_MAX_INSTALLMENTS
    ) {
      throw new Error(`Toplam taksit sayısı 1 ile ${DEBT_MAX_INSTALLMENTS} arasında olmalıdır.`);
    }
    totalInstallments = input.totalInstallments;
  }

  let remainingInstallments: number | undefined;
  if (input.remainingInstallments !== undefined) {
    if (!Number.isInteger(input.remainingInstallments) || input.remainingInstallments < 0) {
      throw new Error("Kalan taksit sayısı 0 veya pozitif tam sayı olmalıdır.");
    }
    if (totalInstallments !== undefined && input.remainingInstallments > totalInstallments) {
      throw new Error("Kalan taksit sayısı toplam taksit sayısını aşamaz.");
    }
    if (totalInstallments === undefined && input.remainingInstallments > DEBT_MAX_INSTALLMENTS) {
      throw new Error(`Kalan taksit sayısı en fazla ${DEBT_MAX_INSTALLMENTS} olabilir.`);
    }
    remainingInstallments = input.remainingInstallments;
  }

  let dueDay: number | undefined;
  if (input.dueDay !== undefined) {
    if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) {
      throw new Error("Ödeme günü 1 ile 31 arasında tam sayı olmalıdır.");
    }
    dueDay = input.dueDay;
  }

  const categoryId = sanitizeOptionalText(input.categoryId, 64);
  const note = sanitizeOptionalText(input.note, DEBT_NOTE_MAX_LEN);
  const closedReason =
    status === "paid" && input.closedReason && VALID_CLOSED_REASONS.has(input.closedReason)
      ? input.closedReason
      : undefined;
  const paidAt = sanitizeOptionalIsoTimestamp(input.paidAt);
  const updatedAt = sanitizeOptionalIsoTimestamp(input.updatedAt) ?? "1970-01-01T00:00:00.000Z";
  const deletedAt = sanitizeOptionalIsoTimestamp(input.deletedAt);

  return {
    id,
    title,
    kind: input.kind,
    currency: input.currency,
    ...(categoryId ? { categoryId } : {}),
    remainingAmount: money2(remainingDec),
    ...(monthlyPayment ? { monthlyPayment } : {}),
    ...(totalInstallments !== undefined ? { totalInstallments } : {}),
    ...(remainingInstallments !== undefined ? { remainingInstallments } : {}),
    ...(dueDay !== undefined ? { dueDay } : {}),
    includeInNetWorth: input.includeInNetWorth !== false,
    autoPayEnabled: input.autoPayEnabled === true,
    autoPostToCashflow: input.autoPostToCashflow === true,
    processedMonths: normalizeProcessedMonths(input.processedMonths),
    status,
    ...(closedReason ? { closedReason } : {}),
    ...(paidAt ? { paidAt } : {}),
    ...(note ? { note } : {}),
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
  };
}

/**
 * Kurus yuvarlama ve son taksit kilidi ile borç ödemesi uygular.
 * Son taksitte (remainingInstallments === 1) veya payment >= remainingAmount olduğunda
 * hayalet 0.01 TL bırakmadan tam "0.00" ve status = "paid" / closedReason = "paid_off" yapar.
 */
export function applyDebtPayment(
  record: DebtRecord,
  paymentAmount: DecimalInput,
  options: DebtPaymentOptions,
): DebtPaymentResult {
  if (record.status !== "active") {
    throw new Error("Yalnızca aktif borçlara ödeme işlenebilir.");
  }
  const remainingDec = parseStrictDecimal(record.remainingAmount, "Kalan tutar");
  const requestedDec = parseStrictDecimal(paymentAmount, "Ödeme tutarı");
  if (requestedDec.lte(ZERO)) {
    throw new Error("Ödeme tutarı sıfırdan büyük olmalıdır.");
  }

  const isFinalInstallment = record.remainingInstallments === 1;
  const shouldClose = Boolean(options.markPaidOff) || isFinalInstallment || requestedDec.gte(remainingDec);
  const effectiveDec = shouldClose ? remainingDec : requestedDec;
  const nextRemainingDec = shouldClose ? ZERO : remainingDec.minus(effectiveDec);

  let nextRemainingInstallments = record.remainingInstallments;
  if (shouldClose && record.remainingInstallments !== undefined) {
    nextRemainingInstallments = 0;
  } else if (record.remainingInstallments !== undefined && record.remainingInstallments > 0) {
    nextRemainingInstallments = Math.max(0, record.remainingInstallments - 1);
  }

  const nextProcessedMonths =
    options.yearMonth && isValidYearMonth(options.yearMonth)
      ? normalizeProcessedMonths([...record.processedMonths, options.yearMonth])
      : record.processedMonths;

  const updated: DebtRecord = {
    ...record,
    remainingAmount: money2(nextRemainingDec),
    ...(nextRemainingInstallments !== undefined ? { remainingInstallments: nextRemainingInstallments } : {}),
    processedMonths: nextProcessedMonths,
    status: shouldClose ? "paid" : "active",
    ...(shouldClose ? { closedReason: "paid_off", paidAt: options.nowIso } : {}),
    updatedAt: options.nowIso,
  };

  return {
    record: updated,
    effectivePayment: money2(effectiveDec),
    paidOff: shouldClose,
  };
}

/**
 * Erken kapatma veya iade durumunda gecmis processedMonths / giderlere dokunmadan borcu kapatir.
 */
export function closeDebtEarly(
  record: DebtRecord,
  reason: "early_closed" | "refunded",
  nowIso: string,
): DebtRecord {
  return {
    ...record,
    remainingAmount: "0.00",
    ...(record.remainingInstallments !== undefined ? { remainingInstallments: 0 } : {}),
    status: "paid",
    closedReason: reason,
    paidAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Aktif borçların (status === "active" && !deletedAt) TL toplamlarını hesaplar.
 */
export function summarizeActiveDebts(
  debts: ReadonlyArray<DebtRecord> | undefined,
  fxRates?: DebtFxRates,
  fallbackUsdTryRate?: DecimalInput,
): DebtSummary {
  let totalRemainingTry = ZERO;
  let deductedRemainingTry = ZERO;
  let totalMonthlyPaymentTry = ZERO;
  let activeCount = 0;
  const missingSet = new Set<CurrencyCode>();
  const items: DebtSummaryItem[] = [];

  for (const record of debts ?? []) {
    if (record.status !== "active" || record.deletedAt) continue;
    let remainingDec: Decimal;
    try {
      remainingDec = new Decimal(record.remainingAmount);
      if (!remainingDec.isFinite() || remainingDec.lte(ZERO)) continue;
    } catch {
      continue;
    }

    const { rate, missing } = resolveDebtFxRate(record.currency, fxRates, fallbackUsdTryRate);
    if (missing) missingSet.add(record.currency);

    const remainingTryDec = remainingDec.mul(rate);
    let monthlyTryDec = ZERO;
    if (record.monthlyPayment) {
      try {
        const monthlyDec = new Decimal(record.monthlyPayment);
        if (monthlyDec.isFinite() && monthlyDec.gt(ZERO)) {
          monthlyTryDec = monthlyDec.mul(rate);
        }
      } catch {
        // gecersiz taksit tutarini atla
      }
    }

    totalRemainingTry = totalRemainingTry.plus(remainingTryDec);
    if (record.includeInNetWorth !== false) {
      deductedRemainingTry = deductedRemainingTry.plus(remainingTryDec);
    }
    totalMonthlyPaymentTry = totalMonthlyPaymentTry.plus(monthlyTryDec);
    activeCount += 1;

    items.push({
      record,
      fxRateUsed: rate.toFixed(6),
      remainingTry: money2(remainingTryDec),
      monthlyPaymentTry: money2(monthlyTryDec),
    });
  }

  return {
    totalRemainingTry: money2(totalRemainingTry),
    deductedRemainingTry: money2(deductedRemainingTry),
    totalMonthlyPaymentTry: money2(totalMonthlyPaymentTry),
    activeCount,
    missingFxCurrencies: Array.from(missingSet),
    items,
  };
}

/**
 * Dis kaynaktan (yerel depo, JSON yedek, Drive) gelen borc listesini siki dogrular.
 */
export function sanitizeDebts(raw: unknown): DebtRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: DebtRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= DEBT_MAX_RECORDS) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (!Object.hasOwn(obj, "id") || !Object.hasOwn(obj, "title")) continue;
    if (!Object.hasOwn(obj, "kind") || !Object.hasOwn(obj, "currency")) continue;
    if (typeof obj.remainingAmount !== "string") continue;
    try {
      const valid = createDebtRecord({
        id: String(obj.id),
        title: String(obj.title),
        kind: obj.kind as DebtKind,
        currency: obj.currency as CurrencyCode,
        categoryId: typeof obj.categoryId === "string" ? obj.categoryId : undefined,
        remainingAmount: obj.remainingAmount,
        monthlyPayment: typeof obj.monthlyPayment === "string" ? obj.monthlyPayment : undefined,
        totalInstallments:
          typeof obj.totalInstallments === "number" ? obj.totalInstallments : undefined,
        remainingInstallments:
          typeof obj.remainingInstallments === "number" ? obj.remainingInstallments : undefined,
        dueDay: typeof obj.dueDay === "number" ? obj.dueDay : undefined,
        includeInNetWorth: typeof obj.includeInNetWorth === "boolean" ? obj.includeInNetWorth : true,
        autoPayEnabled: obj.autoPayEnabled === true,
        autoPostToCashflow: obj.autoPostToCashflow === true,
        processedMonths: Array.isArray(obj.processedMonths) ? (obj.processedMonths as string[]) : [],
        status: obj.status === "paid" ? "paid" : "active",
        closedReason:
          typeof obj.closedReason === "string" ? (obj.closedReason as DebtClosedReason) : undefined,
        paidAt: typeof obj.paidAt === "string" ? obj.paidAt : undefined,
        note: typeof obj.note === "string" ? obj.note : undefined,
        updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
        deletedAt: typeof obj.deletedAt === "string" ? obj.deletedAt : undefined,
      });
      if (seen.has(valid.id)) continue;
      seen.add(valid.id);
      out.push(valid);
    } catch {
      // Bozuk kayit sessizce elenir
    }
  }
  return out;
}
