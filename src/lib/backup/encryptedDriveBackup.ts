import {
  decryptVaultRecord,
  encryptVaultRecord,
  validateEncryptedEnvelope,
  type Argon2idParams,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import {
  BackupError,
  MAX_BACKUP_BYTES,
  computePayloadChecksum,
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  type BackupEnvelope,
  type BackupPayload,
  type CreateBackupOptions,
} from "./backupEnvelope";
import {
  computeDriveClosedBranchesIntegrity,
  isSameDriveClosedBranches,
  verifyOptionalDriveClosedBranches,
  type DriveClosedBranchRef,
} from "./driveBranchClosure";
import {
  computeDriveChainIntegrity,
  isSameDriveChainMeta,
  verifyOptionalDriveChain,
  type DriveBackupChainMeta,
} from "./driveVersionChain";

export const ENCRYPTED_DRIVE_BACKUP_FORMAT = "kendi-rotan/backup-e2ee/v1" as const;
export const ENCRYPTED_DRIVE_BACKUP_SCHEMA_VERSION = 1 as const;
export const MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH = 10;

export interface EncryptedDriveBackupPackage {
  schemaVersion: typeof ENCRYPTED_DRIVE_BACKUP_SCHEMA_VERSION;
  format: typeof ENCRYPTED_DRIVE_BACKUP_FORMAT;
  exportedAt: string;
  appVersion: string;
  integritySha256: string;
  driveChain?: DriveBackupChainMeta;
  chainIntegritySha256?: string;
  driveClosedBranches?: DriveClosedBranchRef[];
  closedBranchesIntegritySha256?: string;
  encryptedEnvelope: EncryptedEnvelopeV2;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMaybeJson(raw: string | unknown): unknown {
  if (typeof raw !== "string") {
    return raw;
  }
  if (new TextEncoder().encode(raw).length > MAX_BACKUP_BYTES) {
    throw new BackupError("TOO_LARGE", "Şifreli yedek dosyası 10 MB sınırını aşıyor.");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new BackupError("INVALID_JSON", "Yedek dosyası bozuk: geçerli bir JSON değil.");
  }
}

/** Ham Drive/dosya yedeğinin isteğe bağlı E2EE parola paketi olup olmadığını tespit eder. */
export function isEncryptedDriveBackup(raw: string | unknown): boolean {
  try {
    if (typeof raw === "string" && new TextEncoder().encode(raw).length > MAX_BACKUP_BYTES) {
      return false;
    }
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return isRecord(parsed) && parsed.format === ENCRYPTED_DRIVE_BACKUP_FORMAT;
  } catch {
    return false;
  }
}

/**
 * Kullanıcı parolası ile cihaz içinde AES-256-GCM + Argon2id şifreli Drive yedek paketi üretir.
 * Şifreli zarfa ek olarak SHA-256 bütünlük özeti (integritySha256) ekler.
 */
export async function createEncryptedDriveBackup(
  payload: BackupPayload,
  passphrase: string,
  options: CreateBackupOptions & { kdfParams?: Argon2idParams } = {},
): Promise<EncryptedDriveBackupPackage> {
  const trimmed = typeof passphrase === "string" ? passphrase.trim() : "";
  if (trimmed.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) {
    throw new BackupError(
      "INVALID_PASSPHRASE",
      `Yedek parolası en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.`,
    );
  }

  const innerEnvelope = await createBackupEnvelope(payload, options);
  const encryptedEnvelope = await encryptVaultRecord(innerEnvelope, trimmed, {
    recordType: "full_vault",
    ...(options.kdfParams ? { kdfParams: options.kdfParams } : {}),
  });
  const integritySha256 = await computePayloadChecksum(encryptedEnvelope);
  const validatedChain = innerEnvelope.driveChain;
  const chainIntegritySha256 = validatedChain
    ? await computeDriveChainIntegrity(integritySha256, validatedChain)
    : undefined;
  const validatedClosed = innerEnvelope.driveClosedBranches;
  const closedBranchesIntegritySha256 =
    validatedClosed && chainIntegritySha256
      ? await computeDriveClosedBranchesIntegrity(chainIntegritySha256, validatedClosed)
      : undefined;

  return {
    schemaVersion: ENCRYPTED_DRIVE_BACKUP_SCHEMA_VERSION,
    format: ENCRYPTED_DRIVE_BACKUP_FORMAT,
    exportedAt: innerEnvelope.exportedAt,
    appVersion: innerEnvelope.appVersion,
    integritySha256,
    ...(validatedChain && chainIntegritySha256 ? { driveChain: validatedChain, chainIntegritySha256 } : {}),
    ...(validatedClosed && closedBranchesIntegritySha256
      ? { driveClosedBranches: validatedClosed, closedBranchesIntegritySha256 }
      : {}),
    encryptedEnvelope,
  };
}

/**
 * Şifreli Drive yedek paketinin şema, sürüm, AES-256-GCM/Argon2id zarf yapısı ve
 * SHA-256 bütünlük özetini parola gerekmeden (yükleme öncesi veya çözüm öncesi) doğrular.
 */
export async function validateEncryptedDriveBackupPackage(
  raw: string | unknown,
): Promise<EncryptedDriveBackupPackage> {
  const parsed = parseMaybeJson(raw);
  if (!isRecord(parsed) || parsed.format !== ENCRYPTED_DRIVE_BACKUP_FORMAT) {
    throw new BackupError("INVALID_STRUCTURE", "Şifreli yedek paketi biçimi geçersiz.");
  }
  if (parsed.schemaVersion !== ENCRYPTED_DRIVE_BACKUP_SCHEMA_VERSION) {
    throw new BackupError("UNSUPPORTED_VERSION", "Bu şifreli yedek sürümü desteklenmiyor.");
  }
  if (typeof parsed.exportedAt !== "string" || Number.isNaN(Date.parse(parsed.exportedAt))) {
    throw new BackupError("INVALID_STRUCTURE", "Şifreli yedek tarih alanı geçersiz.");
  }
  if (typeof parsed.appVersion !== "string" || parsed.appVersion.trim() === "") {
    throw new BackupError("INVALID_STRUCTURE", "Şifreli yedek uygulama sürümü eksik.");
  }
  if (typeof parsed.integritySha256 !== "string" || !/^[0-9a-f]{64}$/.test(parsed.integritySha256)) {
    throw new BackupError("INVALID_STRUCTURE", "Şifreli yedek bütünlük özeti (SHA-256) geçersiz.");
  }

  let validatedEnvelope: EncryptedEnvelopeV2;
  try {
    validatedEnvelope = validateEncryptedEnvelope(parsed.encryptedEnvelope);
  } catch {
    throw new BackupError("INVALID_STRUCTURE", "Şifreli yedek zarfı doğrulanamadı.");
  }

  const actualIntegrity = await computePayloadChecksum(parsed.encryptedEnvelope);
  if (actualIntegrity !== parsed.integritySha256) {
    throw new BackupError(
      "CHECKSUM_MISMATCH",
      "Şifreli yedek bütünlük doğrulaması (SHA-256) başarısız: dosya değiştirilmiş veya bozulmuş. Mevcut verileriniz korundu.",
    );
  }

  const verifiedChain = await verifyOptionalDriveChain(parsed, parsed.integritySha256);
  const verifiedClosed = await verifyOptionalDriveClosedBranches(parsed, verifiedChain);

  return {
    schemaVersion: ENCRYPTED_DRIVE_BACKUP_SCHEMA_VERSION,
    format: ENCRYPTED_DRIVE_BACKUP_FORMAT,
    exportedAt: parsed.exportedAt,
    appVersion: parsed.appVersion,
    integritySha256: parsed.integritySha256,
    ...(verifiedChain ?? {}),
    ...(verifiedClosed ?? {}),
    encryptedEnvelope: validatedEnvelope,
  };
}

/**
 * Şifreli Drive yedek paketinin önce SHA-256 bütünlüğünü doğrular, ardından
 * AES-256-GCM + Argon2id ile çözüp iç BackupEnvelope bütünlüğünü teyit eder.
 */
export async function decryptEncryptedDriveBackup(
  raw: string | unknown,
  passphrase: string,
): Promise<BackupEnvelope> {
  const trimmed = typeof passphrase === "string" ? passphrase.trim() : "";
  if (!trimmed) {
    throw new BackupError(
      "PASSPHRASE_REQUIRED",
      "Bu Google Drive yedeği parola ile şifrelenmiş. Geri yüklemek için yedek parolanızı girin.",
    );
  }

  const pkg = await validateEncryptedDriveBackupPackage(raw);

  let decrypted: unknown;
  try {
    decrypted = await decryptVaultRecord<BackupEnvelope>(pkg.encryptedEnvelope, trimmed);
  } catch {
    throw new BackupError(
      "DECRYPTION_FAILED",
      "Yedek parolası yanlış veya şifreli veri bozulmuş. Mevcut verileriniz korundu.",
    );
  }

  const innerEnvelope = await parseAndValidateBackupEnvelope(decrypted);
  if (!isSameDriveChainMeta(pkg.driveChain, innerEnvelope.driveChain)) {
    throw new BackupError(
      "CHECKSUM_MISMATCH",
      "Şifreli yedek sürüm bağı iç zarfla eşleşmiyor. Mevcut verileriniz korundu.",
    );
  }
  if (!isSameDriveClosedBranches(pkg.driveClosedBranches, innerEnvelope.driveClosedBranches)) {
    throw new BackupError(
      "CHECKSUM_MISMATCH",
      "Şifreli yedekte kapatılan sürüm listesi iç zarfla eşleşmiyor. Mevcut verileriniz korundu.",
    );
  }
  return innerEnvelope;
}
