import Decimal from "decimal.js";
import { TERM_DEPOSIT_BANK_MAX_LEN, TERM_DEPOSIT_NOTE_MAX_LEN } from "@/core/finance/termDepositTypes";
import { BackupError, MAX_BACKUP_ARRAY_ITEMS } from "./backupEnvelope";

const VALID_CURRENCIES = new Set(["TRY", "USD", "EUR"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isDecimalString(value: unknown): boolean {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    return new Decimal(value).isFinite();
  } catch {
    return false;
  }
}

/**
 * Yedek zarfındaki termDeposits dizisini sıkı doğrular.
 * Geçersiz alan, aşırı kayıt sayısı veya metin sınırı aşımı BackupError fırlatır.
 */
export function validateTermDepositsInBackup(raw: unknown): void {
  if (raw === undefined) return;
  if (!Array.isArray(raw) || raw.length > MAX_BACKUP_ARRAY_ITEMS) {
    throw new BackupError(
      "INVALID_STRUCTURE",
      'Yedek bozuk: "termDeposits" listesi geçersiz veya sınır dışı.',
    );
  }
  raw.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: ${index + 1}. vadeli mevduat kaydı okunamadı.`);
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== "string" || rec.id.trim() === "") {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: ${index + 1}. vadeli mevduat kimliği geçersiz.`);
    }
    if (typeof rec.currency !== "string" || !VALID_CURRENCIES.has(rec.currency)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: termDeposits[${index}].currency geçersiz.`);
    }
    for (const field of ["principal", "annualGrossRate", "withholdingTaxRate"] as const) {
      if (!isDecimalString(rec[field])) {
        throw new BackupError(
          "INVALID_STRUCTURE",
          `Yedek bozuk: termDeposits[${index}].${field} alanı geçerli bir metin (string) tutar olmalıdır.`,
        );
      }
    }
    for (const field of ["startDate", "maturityDate"] as const) {
      if (typeof rec[field] !== "string" || !ISO_DATE_RE.test(rec[field])) {
        throw new BackupError(
          "INVALID_STRUCTURE",
          `Yedek bozuk: termDeposits[${index}].${field} alanı geçerli tarih biçiminde olmalıdır.`,
        );
      }
    }
    if (rec.status !== "active" && rec.status !== "closed") {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: termDeposits[${index}].status geçersiz.`);
    }
    if (rec.bankName !== undefined && (typeof rec.bankName !== "string" || rec.bankName.length > TERM_DEPOSIT_BANK_MAX_LEN)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: termDeposits[${index}].bankName geçersiz.`);
    }
    if (rec.note !== undefined && (typeof rec.note !== "string" || rec.note.length > TERM_DEPOSIT_NOTE_MAX_LEN)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: termDeposits[${index}].note geçersiz.`);
    }
  });
}
