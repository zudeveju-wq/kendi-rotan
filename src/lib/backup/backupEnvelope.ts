import { BackupError, type BackupErrorCode } from "./backupErrors";
import {
  MAX_BACKUP_ARRAY_ITEMS,
  validateBackupPayload,
  type BackupPayload,
} from "./backupPayloadValidation";
import {
  computeDriveClosedBranchesIntegrity,
  sortDriveClosedBranches,
  validateDriveClosedBranches,
  verifyOptionalDriveClosedBranches,
  type DriveClosedBranchRef,
} from "./driveBranchClosure";
import {
  computeDriveChainIntegrity,
  validateDriveBackupChainMeta,
  verifyOptionalDriveChain,
  type DriveBackupChainMeta,
} from "./driveVersionChain";
import { LEGACY_VAULT_FIELDS, stripLegacyVaultFields } from "./legacyVaultStrip";
export {
  BackupError,
  LEGACY_VAULT_FIELDS,
  MAX_BACKUP_ARRAY_ITEMS,
  stripLegacyVaultFields,
  validateBackupPayload,
  type BackupErrorCode,
  type BackupPayload,
};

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
  driveClosedBranches?: DriveClosedBranchRef[];
  closedBranchesIntegritySha256?: string;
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
  driveClosedBranches?: DriveClosedBranchRef[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
  const hasClosed = Array.isArray(options.driveClosedBranches) && options.driveClosedBranches.length > 0;
  const validatedClosed = hasClosed
    ? validateDriveClosedBranches(sortDriveClosedBranches(options.driveClosedBranches!), validatedChain)
    : undefined;
  const closedBranchesIntegritySha256 =
    validatedClosed && chainIntegritySha256
      ? await computeDriveClosedBranchesIntegrity(chainIntegritySha256, validatedClosed)
      : undefined;
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    format: BACKUP_FORMAT,
    exportedAt: (options.now ?? new Date()).toISOString(),
    appVersion: resolveAppVersion(options.appVersion),
    checksumSha256: sha256,
    integritySha256: sha256,
    ...(validatedChain && chainIntegritySha256 ? { driveChain: validatedChain, chainIntegritySha256 } : {}),
    ...(validatedClosed && closedBranchesIntegritySha256
      ? { driveClosedBranches: validatedClosed, closedBranchesIntegritySha256 }
      : {}),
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
  const verifiedClosed = await verifyOptionalDriveClosedBranches(parsed, verifiedChain);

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
    ...(verifiedClosed ?? {}),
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
