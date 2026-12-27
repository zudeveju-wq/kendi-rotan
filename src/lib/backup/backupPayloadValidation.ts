import Decimal from "decimal.js";
import { validatePersistedCollectionIntegrity } from "@/core/finance/collectionIdCollisionValidation";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { BackupError } from "./backupErrors";
import { validateDebtsInBackup } from "./debtBackupValidator";
import { validateTermDepositsInBackup } from "./termDepositBackupValidator";

/** Yedek icindeki tekil dizi alanlari icin ust kayit siniri. */
export const MAX_BACKUP_ARRAY_ITEMS = 10_000;

export type BackupPayload = StoredAppState;

const MONEY_HOLDING_FIELDS = [
  "quantity",
  "marketValueTry",
  "costTry",
  "unitPrice",
  "fxAtTradeDate",
  "costUsdHistorical",
  "averageCostTry",
  "averageCostUsdHistorical",
  "realizedPnlTry",
  "realizedPnlUsd",
] as const;

const OPTIONAL_ARRAY_FIELDS = [
  "portfolios",
  "customCashflowCategories",
  "recurringTemplates",
  "dividends",
  "besContracts",
  "besPendingContributions",
  "termDeposits",
  "debts",
  "quickEntries",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDecimalString(value: unknown): boolean {
  if (typeof value !== "string" || value.trim() === "") {
    return false;
  }
  try {
    return new Decimal(value).isFinite();
  } catch {
    return false;
  }
}

function assertMoneyString(value: unknown, label: string): void {
  if (!isDecimalString(value)) {
    throw new BackupError(
      "INVALID_STRUCTURE",
      `Yedek bozuk: ${label} alanı geçerli bir metin (string) tutar olmalıdır.`,
    );
  }
}

function assertArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new BackupError("MISSING_FIELD", `Yedek eksik veya bozuk: "${label}" listesi bulunamadı.`);
  }
  if (value.length > MAX_BACKUP_ARRAY_ITEMS) {
    throw new BackupError(
      "INVALID_STRUCTURE",
      `Yedek bozuk: "${label}" listesi en fazla ${MAX_BACKUP_ARRAY_ITEMS} kayıt içerebilir.`,
    );
  }
  return value;
}

/** Yedek icerigini (payload) yapisal olarak dogrular; mevcut state'e hicbir sekilde dokunmaz. */
export function validateBackupPayload(payload: unknown): asserts payload is BackupPayload {
  if (!isRecord(payload)) {
    throw new BackupError("MISSING_FIELD", 'Yedek eksik: "payload" alanı bulunamadı.');
  }
  if (payload.version !== 1) {
    throw new BackupError(
      "UNSUPPORTED_VERSION",
      "Yedek içindeki veri sürümü desteklenmiyor. Uygulamayı güncelleyip tekrar deneyin.",
    );
  }
  if (typeof payload.deviceId !== "string" || payload.deviceId === "") {
    throw new BackupError("MISSING_FIELD", 'Yedek eksik: "deviceId" alanı bulunamadı.');
  }
  if (payload.displayCurrency !== "TRY" && payload.displayCurrency !== "USD") {
    throw new BackupError("INVALID_STRUCTURE", "Yedek bozuk: görüntüleme para birimi geçersiz.");
  }
  assertMoneyString(payload.usdTryRate, "usdTryRate");

  const holdings = assertArray(payload.holdings, "holdings");
  holdings.forEach((holding, index) => {
    if (!isRecord(holding) || typeof holding.id !== "string" || typeof holding.symbol !== "string") {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: ${index + 1}. varlık kaydı okunamadı.`);
    }
    for (const field of MONEY_HOLDING_FIELDS) {
      if (holding[field] !== undefined) {
        assertMoneyString(holding[field], `holdings[${index}].${field}`);
      }
    }
    if (holding.trades !== undefined) {
      if (!Array.isArray(holding.trades) || holding.trades.length > MAX_BACKUP_ARRAY_ITEMS) {
        throw new BackupError(
          "INVALID_STRUCTURE",
          `Yedek bozuk: ${index + 1}. varlığın işlem listesi geçersiz veya sınır dışı.`,
        );
      }
    }
    if (holding.corporateActions !== undefined) {
      if (!Array.isArray(holding.corporateActions) || holding.corporateActions.length > 100) {
        throw new BackupError(
          "INVALID_STRUCTURE",
          `Yedek bozuk: ${index + 1}. varlığın kurumsal işlem listesi geçersiz veya sınır dışı.`,
        );
      }
    }
  });

  const cashflows = assertArray(payload.cashflows, "cashflows");
  cashflows.forEach((entry, index) => {
    if (!isRecord(entry) || typeof entry.id !== "string") {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: ${index + 1}. gelir/gider kaydı okunamadı.`);
    }
    assertMoneyString(entry.amount, `cashflows[${index}].amount`);
  });

  assertArray(payload.netWorthSnapshots, "netWorthSnapshots");
  for (const field of OPTIONAL_ARRAY_FIELDS) {
    const candidate = payload[field];
    if (candidate !== undefined && (!Array.isArray(candidate) || candidate.length > MAX_BACKUP_ARRAY_ITEMS)) {
      throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: "${field}" listesi geçersiz veya sınır dışı.`);
    }
  }

  const fire = payload.fireSettings;
  if (!isRecord(fire)) {
    throw new BackupError("MISSING_FIELD", 'Yedek eksik: "fireSettings" alanı bulunamadı.');
  }
  for (const key of ["annualExpense", "withdrawalRate", "expectedRealReturn"] as const) {
    assertMoneyString(fire[key], `fireSettings.${key}`);
  }
  if (payload.besSettings !== undefined && !isRecord(payload.besSettings)) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek bozuk: BES ayarları okunamadı.");
  }
  validateTermDepositsInBackup(payload.termDeposits);
  validateDebtsInBackup(payload.debts, payload.includeDebtsInNetWorth);
  const recurringLinkCheck = validatePersistedCollectionIntegrity(payload);
  if (!recurringLinkCheck.ok) {
    throw new BackupError("INVALID_STRUCTURE", `Yedek bozuk: ${recurringLinkCheck.reason}`);
  }
}
