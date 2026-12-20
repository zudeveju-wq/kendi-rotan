import Decimal from "decimal.js";
import { validatePersistedCollectionIntegrity } from "@/core/finance/collectionIdCollisionValidation";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { BackupError, type BackupErrorCode } from "./backupErrors";
import { validateDebtsInBackup } from "./debtBackupValidator";
import {
  computeDriveChainIntegrity,
  validateDriveBackupChainMeta,
  verifyOptionalDriveChain,
  type DriveBackupChainMeta,
} from "./driveVersionChain";
import { LEGACY_VAULT_FIELDS, stripLegacyVaultFields } from "./legacyVaultStrip";
import { validateTermDepositsInBackup } from "./termDepositBackupValidator";
export { BackupError, LEGACY_VAULT_FIELDS, stripLegacyVaultFields, type BackupErrorCode };

/**
 * Tasinabilir yedek zarfi (kendi-rotan/backup/v2).
 * Saf mantik: DOM/depolama erisimi yoktur; yalnizca Web Crypto SHA-256 kullanir.
 * Tutarlar JSON icinde metin (string) olarak kalir; decimal.js hassasiyeti asla number'a inmez.
 */

export const BACKUP_FORMAT = "kendi-rotan/backup/v2" as const;
export const BACKUP_SCHEMA_VERSION = 2 as const;
/** Dosya ve Drive yedekleri icin ortak boyut siniri (10 MB). */
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
/** Kanonik JSON serilestirme derinlik tavanı (stack overflow korumasi). */
export const MAX_JSON_DEPTH = 32;
/** Yedek icindeki tekil dizi alanlari icin ust kayit siniri. */
export const MAX_BACKUP_ARRAY_ITEMS = 10_000;

export type BackupPayload = StoredAppState;

export interface BackupEnvelope {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  format: typeof BACKUP_FORMAT;
  exportedAt: string;
  appVersion: string;
  checksumSha256: string;
  /** Aralik 2026 butunluk kilidi: SHA-256 ozeti (eski v2 yedeklerde opsiyonel). */
  integritySha256?: string;
  /** Ayri surumlu Drive yedekleri icin dogrulanabilir ust-alt surum bagi. */
  driveChain?: DriveBackupChainMeta;
  chainIntegritySha256?: string;
  payload: BackupPayload;
}

export interface BackupSummary {
  portfolioCount: number;
  assetCount: number;
  /** Varlik alim/satim islemleri (holdings[].trades) toplami. */
  tradeCount: number;
  /** Gelir/gider kayitlari. */
  cashflowCount: number;
  exportedAt: string;
}

export interface CreateBackupOptions {
  appVersion?: string;
  now?: Date;
  driveChain?: DriveBackupChainMeta;
}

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

/** Anahtarlari siralayan kanonik JSON; checksum her ortamda ayni sonucu verir. */
export function canonicalStringify(value: unknown, depth = 0): string {
  if (depth > MAX_JSON_DEPTH) {
    throw new BackupError(
      "INVALID_STRUCTURE",
      `Yedek yapısı en fazla ${MAX_JSON_DEPTH} düzey derinliğinde olabilir.`,
    );
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : canonicalStringify(item, depth + 1))).join(",")}]`;
  }
  if (isRecord(value)) {
    const parts = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalStringify(value[key], depth + 1)}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function computePayloadChecksum(payload: unknown): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new BackupError(
      "CRYPTO_UNAVAILABLE",
      "Bu ortamda güvenli şifreleme (Web Crypto) desteklenmiyor; yedek doğrulanamadı.",
    );
  }
  const bytes = new TextEncoder().encode(canonicalStringify(payload));
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function resolveAppVersion(explicit?: string): string {
  return explicit ?? process.env.NEXT_PUBLIC_APP_VERSION ?? "0.1.0";
}

export async function createBackupEnvelope(
  payload: BackupPayload,
  options: CreateBackupOptions = {},
): Promise<BackupEnvelope> {
  validateBackupPayload(payload);
  // Derin kopya: sonradan state degisse bile zarf ve checksum tutarli kalir.
  const frozen = stripLegacyVaultFields(JSON.parse(JSON.stringify(payload)) as BackupPayload);
  const sha256 = await computePayloadChecksum(frozen);
  const validatedChain = options.driveChain ? validateDriveBackupChainMeta(options.driveChain) : undefined;
  const chainIntegritySha256 = validatedChain
    ? await computeDriveChainIntegrity(sha256, validatedChain)
    : undefined;
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    format: BACKUP_FORMAT,
    exportedAt: (options.now ?? new Date()).toISOString(),
    appVersion: resolveAppVersion(options.appVersion),
    checksumSha256: sha256,
    integritySha256: sha256,
    ...(validatedChain && chainIntegritySha256 ? { driveChain: validatedChain, chainIntegritySha256 } : {}),
    payload: frozen,
  };
}

export function serializeBackupEnvelope(envelope: BackupEnvelope): string {
  return JSON.stringify(envelope);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Ham JSON metnini (veya ayristirilmis nesneyi) dogrulayip BackupEnvelope dondurur; hata durumunda BackupError firlatir. */
export async function parseAndValidateBackupEnvelope(raw: string | unknown): Promise<BackupEnvelope> {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    if (byteLength(raw) > MAX_BACKUP_BYTES) {
      throw new BackupError("TOO_LARGE", "Yedek dosyası 10 MB sınırını aşıyor.");
    }
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new BackupError("INVALID_JSON", "Yedek dosyası bozuk: geçerli bir JSON değil.");
    }
  }
  if (!isRecord(parsed)) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek dosyası bozuk: beklenen yedek zarfı bulunamadı.");
  }

  // Geriye donuk uyumluluk: zarfsiz eski duz JSON (v1 StoredAppState) yedeklerini guvenle oku.
  const isLegacyPlainState =
    parsed.format === undefined &&
    parsed.schemaVersion === undefined &&
    parsed.payload === undefined &&
    parsed.version === 1 &&
    typeof parsed.deviceId === "string" &&
    Array.isArray(parsed.holdings);
  if (isLegacyPlainState) {
    validateBackupPayload(parsed);
    const frozen = stripLegacyVaultFields(JSON.parse(JSON.stringify(parsed)) as BackupPayload);
    const sha256 = await computePayloadChecksum(frozen);
    return {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      format: BACKUP_FORMAT,
      exportedAt: typeof parsed.updatedAt === "string" && !Number.isNaN(Date.parse(parsed.updatedAt))
        ? parsed.updatedAt
        : new Date().toISOString(),
      appVersion: "legacy-v1",
      checksumSha256: sha256,
      integritySha256: sha256,
      payload: frozen,
    };
  }

  for (const field of ["schemaVersion", "format", "exportedAt", "appVersion", "checksumSha256", "payload"]) {
    if (parsed[field] === undefined || parsed[field] === null) {
      throw new BackupError("MISSING_FIELD", `Yedek eksik: "${field}" alanı bulunamadı.`);
    }
  }
  if (parsed.format !== BACKUP_FORMAT || parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new BackupError(
      "UNSUPPORTED_VERSION",
      "Bu yedek sürümü desteklenmiyor. Uygulamayı güncelleyip tekrar deneyin.",
    );
  }
  if (
    typeof parsed.exportedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T/.test(parsed.exportedAt) ||
    Number.isNaN(Date.parse(parsed.exportedAt))
  ) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek bozuk: yedek tarihi geçersiz.");
  }
  if (typeof parsed.appVersion !== "string") {
    throw new BackupError("INVALID_STRUCTURE", "Yedek bozuk: uygulama sürümü geçersiz.");
  }
  if (typeof parsed.checksumSha256 !== "string" || !/^[0-9a-f]{64}$/.test(parsed.checksumSha256)) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek bozuk: bütünlük özeti (SHA-256) geçersiz.");
  }
  if (
    parsed.integritySha256 !== undefined &&
    (typeof parsed.integritySha256 !== "string" || !/^[0-9a-f]{64}$/.test(parsed.integritySha256))
  ) {
    throw new BackupError("INVALID_STRUCTURE", "Yedek bozuk: integritySha256 bütünlük özeti geçersiz.");
  }

  const actual = await computePayloadChecksum(parsed.payload);
  if (
    actual !== parsed.checksumSha256 ||
    (parsed.integritySha256 !== undefined && actual !== parsed.integritySha256)
  ) {
    throw new BackupError(
      "CHECKSUM_MISMATCH",
      "Yedek bütünlük doğrulaması başarısız: dosya değiştirilmiş veya bozulmuş. Mevcut verileriniz korundu.",
    );
  }
  validateBackupPayload(parsed.payload);
  const verifiedChain = await verifyOptionalDriveChain(parsed, parsed.checksumSha256);

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    format: BACKUP_FORMAT,
    exportedAt: parsed.exportedAt,
    appVersion: parsed.appVersion,
    checksumSha256: parsed.checksumSha256,
    ...(typeof parsed.integritySha256 === "string"
      ? { integritySha256: parsed.integritySha256 }
      : {}),
    ...(verifiedChain ?? {}),
    payload: stripLegacyVaultFields(parsed.payload),
  };
}

/** Geri yukleme onizlemesi icin saf ozet. */
export function summarizeBackupEnvelope(envelope: BackupEnvelope): BackupSummary {
  const { payload } = envelope;
  const tradeCount = payload.holdings.reduce(
    (total, holding) => total + (Array.isArray(holding.trades) ? holding.trades.length : 0),
    0,
  );
  return {
    portfolioCount: Array.isArray(payload.portfolios) ? payload.portfolios.length : 0,
    assetCount: payload.holdings.length,
    tradeCount,
    cashflowCount: payload.cashflows.length,
    exportedAt: envelope.exportedAt,
  };
}
