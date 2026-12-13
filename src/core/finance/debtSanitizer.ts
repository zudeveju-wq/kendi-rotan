import Decimal from "decimal.js";
import { isValidIsoDate } from "./cashflowEngine";
import type { DecimalInput } from "./index";
import { isValidYearMonth } from "./recurringCashflowEngine";
import type { CurrencyCode, NumericString } from "./types";
import {
  DEBT_INSTITUTION_MAX_LEN,
  DEBT_MAX_INSTALLMENTS,
  DEBT_MAX_PROCESSED_MONTHS,
  DEBT_MAX_RECORDS,
  DEBT_NOTE_MAX_LEN,
  DEBT_TITLE_MAX_LEN,
  type DebtClosedReason,
  type DebtInput,
  type DebtKind,
  type DebtRecord,
} from "./debtTypes";

const ZERO = new Decimal(0);
const VALID_CURRENCIES = new Set<CurrencyCode>(["TRY", "USD", "EUR"]);
const VALID_KINDS = new Set<DebtKind>(["installment", "loan", "credit_card", "other"]);
const VALID_CLOSED_REASONS = new Set<DebtClosedReason>(["paid_off", "early_closed", "refunded"]);
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T/;

export function money2(value: Decimal): NumericString {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function parseStrictDecimal(value: DecimalInput, label: string): Decimal {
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

export function sanitizeOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function sanitizeOptionalIsoTimestamp(raw: unknown): string | undefined {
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

/**
 * Borç / taksit kaydını sıkı doğrular ve normalize eder.
 * autoPayEnabled ve autoPostToCashflow varsayılan olarak false (opt-in) gelir.
 * firstDueDate verilip dueDay verilmemişse dueDay takvim gününden türetilir.
 */
export function createDebtRecord(input: DebtInput): DebtRecord {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id || id.length > 100) throw new Error("Borç kimliği (id) geçersiz.");

  const title = sanitizeOptionalText(input.title, DEBT_TITLE_MAX_LEN);
  if (!title) throw new Error("Borç başlığı boş olamaz.");

  const institution = sanitizeOptionalText(input.institution, DEBT_INSTITUTION_MAX_LEN);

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

  let firstDueDate: string | undefined;
  if (input.firstDueDate !== undefined && input.firstDueDate.trim() !== "") {
    const trimmedDate = input.firstDueDate.trim();
    if (!isValidIsoDate(trimmedDate)) {
      throw new Error("İlk ödeme tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır.");
    }
    firstDueDate = trimmedDate;
  }

  let dueDay: number | undefined;
  if (input.dueDay !== undefined) {
    if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) {
      throw new Error("Ödeme günü 1 ile 31 arasında tam sayı olmalıdır.");
    }
    dueDay = input.dueDay;
  } else if (firstDueDate) {
    dueDay = Number(firstDueDate.slice(8, 10));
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
    ...(institution ? { institution } : {}),
    kind: input.kind,
    currency: input.currency,
    ...(categoryId ? { categoryId } : {}),
    remainingAmount: money2(remainingDec),
    ...(monthlyPayment ? { monthlyPayment } : {}),
    ...(totalInstallments !== undefined ? { totalInstallments } : {}),
    ...(remainingInstallments !== undefined ? { remainingInstallments } : {}),
    ...(dueDay !== undefined ? { dueDay } : {}),
    ...(firstDueDate ? { firstDueDate } : {}),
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
    if (Object.hasOwn(obj, "institution") && obj.institution !== undefined) {
      if (typeof obj.institution !== "string" || obj.institution.trim().length > DEBT_INSTITUTION_MAX_LEN) {
        continue;
      }
    }
    if (Object.hasOwn(obj, "firstDueDate") && obj.firstDueDate !== undefined) {
      if (typeof obj.firstDueDate !== "string" || !isValidIsoDate(obj.firstDueDate.trim())) {
        continue;
      }
    }
    try {
      const valid = createDebtRecord({
        id: String(obj.id),
        title: String(obj.title),
        institution: typeof obj.institution === "string" ? obj.institution : undefined,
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
        firstDueDate: typeof obj.firstDueDate === "string" ? obj.firstDueDate : undefined,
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
