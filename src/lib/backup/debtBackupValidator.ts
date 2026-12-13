import Decimal from "decimal.js";
import { isValidIsoDate } from "@/core/finance/cashflowEngine";
import {
  DEBT_INSTITUTION_MAX_LEN,
  DEBT_MAX_INSTALLMENTS,
  DEBT_MAX_PROCESSED_MONTHS,
  DEBT_MAX_RECORDS,
  DEBT_NOTE_MAX_LEN,
  DEBT_TITLE_MAX_LEN,
} from "@/core/finance/debtTypes";
import { BackupError } from "./backupEnvelope";

const VALID_CURRENCIES = new Set(["TRY", "USD", "EUR"]);
const VALID_KINDS = new Set(["installment", "loan", "credit_card", "other"]);
const VALID_CLOSED_REASONS = new Set(["paid_off", "early_closed", "refunded"]);
const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function isDecimalString(value: unknown): boolean {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    return new Decimal(value).isFinite();
  } catch {
    return false;
  }
}

/**
 * Yedek zarfındaki debts dizisini ve includeDebtsInNetWorth bayrağını sıkı doğrular.
 * Geçersiz, tip dışı veya sınır dışı veri BackupError("INVALID_STRUCTURE", ...) fırlatır.
 */
export function validateDebtsInBackup(raw: unknown, includeInNetWorth?: unknown): void {
  if (includeInNetWorth !== undefined && typeof includeInNetWorth !== "boolean") {
    throw new BackupError(
      "INVALID_STRUCTURE",
      'Yedek bozuk: "includeDebtsInNetWorth" alanı boolean olmalıdır.',
    );
  }
  if (raw === undefined) return;
  if (!Array.isArray(raw) || raw.length > DEBT_MAX_RECORDS) {
    throw new BackupError(
      "INVALID_STRUCTURE",
      'Yedek bozuk: "debts" listesi geçersiz veya sınır dışı.',
    );
  }
  raw.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: ${index + 1}. borç kaydı okunamadı.`);
    }
    const rec = item as Record<string, unknown>;
    if (!Object.hasOwn(rec, "id") || typeof rec.id !== "string" || rec.id.trim() === "") {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].id geçersiz.`);
    }
    if (
      !Object.hasOwn(rec, "title") ||
      typeof rec.title !== "string" ||
      rec.title.trim() === "" ||
      rec.title.length > DEBT_TITLE_MAX_LEN
    ) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].title geçersiz.`);
    }
    if (typeof rec.kind !== "string" || !VALID_KINDS.has(rec.kind)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].kind geçersiz.`);
    }
    if (typeof rec.currency !== "string" || !VALID_CURRENCIES.has(rec.currency)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].currency geçersiz.`);
    }
    if (rec.status !== "active" && rec.status !== "paid") {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].status geçersiz.`);
    }
    if (!isDecimalString(rec.remainingAmount)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].remainingAmount geçersiz.`);
    }
    const remDec = new Decimal(rec.remainingAmount as string);
    if ((rec.status === "active" && remDec.lte(0)) || (rec.status === "paid" && remDec.isNegative())) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].remainingAmount sınır dışı.`);
    }
    if (rec.monthlyPayment !== undefined) {
      if (!isDecimalString(rec.monthlyPayment) || new Decimal(rec.monthlyPayment as string).lte(0)) {
        throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].monthlyPayment geçersiz.`);
      }
    }
    if (rec.dueDay !== undefined && (!Number.isInteger(rec.dueDay) || (rec.dueDay as number) < 1 || (rec.dueDay as number) > 31)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].dueDay geçersiz.`);
    }
    if (Object.hasOwn(rec, "firstDueDate") && rec.firstDueDate !== undefined) {
      if (typeof rec.firstDueDate !== "string" || !isValidIsoDate(rec.firstDueDate)) {
        throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].firstDueDate geçersiz.`);
      }
    }
    if (Object.hasOwn(rec, "institution") && rec.institution !== undefined) {
      if (typeof rec.institution !== "string" || rec.institution.length > DEBT_INSTITUTION_MAX_LEN) {
        throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].institution geçersiz.`);
      }
    }
    if (
      rec.totalInstallments !== undefined &&
      (!Number.isInteger(rec.totalInstallments) ||
        (rec.totalInstallments as number) < 1 ||
        (rec.totalInstallments as number) > DEBT_MAX_INSTALLMENTS)
    ) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].totalInstallments geçersiz.`);
    }
    if (
      rec.remainingInstallments !== undefined &&
      (!Number.isInteger(rec.remainingInstallments) ||
        (rec.remainingInstallments as number) < 0 ||
        (rec.remainingInstallments as number) > DEBT_MAX_INSTALLMENTS)
    ) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].remainingInstallments geçersiz.`);
    }
    if (rec.processedMonths !== undefined) {
      if (!Array.isArray(rec.processedMonths) || rec.processedMonths.length > DEBT_MAX_PROCESSED_MONTHS) {
        throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].processedMonths geçersiz.`);
      }
      for (const ym of rec.processedMonths) {
        if (typeof ym !== "string" || !YEAR_MONTH_RE.test(ym)) {
          throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].processedMonths öğesi geçersiz.`);
        }
      }
    }
    if (rec.closedReason !== undefined && (typeof rec.closedReason !== "string" || !VALID_CLOSED_REASONS.has(rec.closedReason))) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].closedReason geçersiz.`);
    }
    if (rec.note !== undefined && (typeof rec.note !== "string" || rec.note.length > DEBT_NOTE_MAX_LEN)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: debts[${index}].note geçersiz.`);
    }
  });
}
