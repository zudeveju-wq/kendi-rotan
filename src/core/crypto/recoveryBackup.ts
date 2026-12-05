import {
  hashRecoveryCode,
  isValidDeviceId,
  isValidRecoveryCode,
  normalizeRecoveryCode,
  verifyRecoveryCode,
} from "@/core/finance/anonymousSession";
import type { Argon2idParams } from "./argon2id";
import {
  decryptVaultRecord,
  encryptVaultRecord,
  validateEncryptedEnvelope,
  type EncryptedEnvelopeV2,
  type HybridKemProvider,
} from "./envelope";
import { NonceRegistry } from "./encoding";
import { VaultCryptoError } from "./errors";

export const RECOVERY_SCHEMA_V1 = "kendi-rotan/recovery/v1" as const;

/**
 * kendi-rotan/recovery/v1 semasiyla tam uyumlu, sifreli ve tasinabilir JSON yedek dosyasi.
 * Duz kurtarma kodu, parola veya finansal veri asla acik metin olarak yer almaz.
 */
export interface EncryptedRecoveryBackup {
  schema: typeof RECOVERY_SCHEMA_V1;
  backupFormatVersion: 2;
  deviceId: string;
  recoveryCodeHash: string;
  exportedAt: string;
  envelope: EncryptedEnvelopeV2;
}

export interface ExportEncryptedBackupInput<T> {
  deviceId: string;
  recoveryCode: string;
  /** Opsiyonel ek kullanici parolasi (verilirse kurtarma kodu + parola birlikte KDF'e girer). */
  passphrase?: string;
  payload: T;
  exportedAt?: string;
  keyVersion?: number;
  kdfParams?: Argon2idParams;
  salt?: Uint8Array;
  nonceRegistry?: NonceRegistry;
  hybridKemProvider?: HybridKemProvider;
}

export interface ImportEncryptedBackupResult<T> {
  schema: typeof RECOVERY_SCHEMA_V1;
  deviceId: string;
  recoveryCodeHash: string;
  exportedAt: string;
  keyVersion: number;
  pqKem: EncryptedEnvelopeV2["pqKem"];
  payload: T;
}

export interface ImportEncryptedBackupOptions {
  passphrase?: string;
  hybridKemProvider?: HybridKemProvider;
}

function buildBackupKdfSecret(recoveryCode: string, passphrase?: string): string {
  const normalizedCode = normalizeRecoveryCode(recoveryCode);
  if (passphrase && passphrase.length > 0) {
    return `${RECOVERY_SCHEMA_V1}|${normalizedCode}|${passphrase}`;
  }
  return `${RECOVERY_SCHEMA_V1}|${normalizedCode}`;
}

/**
 * Kullanicinin tum sifreli kasasini tek tikla tasinabilir JSON yedek dosyasi olarak disari aktarir.
 */
export async function exportEncryptedVaultBackup<T>(
  input: ExportEncryptedBackupInput<T>,
): Promise<{ backup: EncryptedRecoveryBackup; json: string }> {
  if (!isValidDeviceId(input.deviceId)) {
    throw new VaultCryptoError("INVALID_BACKUP_FORMAT", "Yedekleme icin gecerli UUID deviceId gereklidir.");
  }
  if (!isValidRecoveryCode(input.recoveryCode)) {
    throw new VaultCryptoError(
      "INVALID_PASSPHRASE",
      "Kurtarma kodu kendi-rotan/recovery/v1 bicimine uymuyor (XXXX-XXXX-XXXX-XXXX).",
    );
  }

  const recoveryCodeHash = hashRecoveryCode(input.recoveryCode);
  const kdfSecret = buildBackupKdfSecret(input.recoveryCode, input.passphrase);
  const exportedAt = input.exportedAt ?? new Date().toISOString();

  const envelope = await encryptVaultRecord(input.payload, kdfSecret, {
    recordType: "full_vault",
    keyVersion: input.keyVersion ?? 1,
    kdfParams: input.kdfParams,
    salt: input.salt,
    nonceRegistry: input.nonceRegistry,
    hybridKemProvider: input.hybridKemProvider,
  });

  const backup: EncryptedRecoveryBackup = {
    schema: RECOVERY_SCHEMA_V1,
    backupFormatVersion: 2,
    deviceId: input.deviceId,
    recoveryCodeHash,
    exportedAt,
    envelope,
  };

  return {
    backup,
    json: JSON.stringify(backup, null, 2),
  };
}

/**
 * Sifreli JSON yedek dosyasini baska bir cihazda kurtarma kodu (ve varsa ek parola) ile
 * dogrular ve cozer. Yanlis kod/parola veya bozuk authTag durumunda acik hata firlatir.
 */
export async function importEncryptedVaultBackup<T>(
  rawBackup: string | EncryptedRecoveryBackup,
  recoveryCode: string,
  options: ImportEncryptedBackupOptions = {},
): Promise<ImportEncryptedBackupResult<T>> {
  let parsed: unknown;
  if (typeof rawBackup === "string") {
    try {
      parsed = JSON.parse(rawBackup);
    } catch {
      throw new VaultCryptoError("INVALID_BACKUP_FORMAT", "Yedek dosyasi gecerli JSON degil.");
    }
  } else {
    parsed = rawBackup;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new VaultCryptoError("INVALID_BACKUP_FORMAT", "Yedek dosyasi nesne biciminde olmalidir.");
  }

  const record = parsed as Record<string, unknown>;
  if (record.schema !== RECOVERY_SCHEMA_V1) {
    throw new VaultCryptoError(
      "UNSUPPORTED_SCHEMA",
      `Desteklenmeyen yedek semasi; ${RECOVERY_SCHEMA_V1} bekleniyor.`,
    );
  }
  if (record.backupFormatVersion !== 2) {
    throw new VaultCryptoError(
      "UNSUPPORTED_SCHEMA",
      "Desteklenmeyen yedek format surumu (backupFormatVersion: 2 bekleniyor).",
    );
  }
  if (!isValidDeviceId(record.deviceId)) {
    throw new VaultCryptoError("INVALID_BACKUP_FORMAT", "Yedek icindeki deviceId gecersiz.");
  }
  if (typeof record.recoveryCodeHash !== "string" || typeof record.exportedAt !== "string") {
    throw new VaultCryptoError("INVALID_BACKUP_FORMAT", "Yedek ust verisi (recoveryCodeHash/exportedAt) eksik.");
  }

  if (!verifyRecoveryCode(recoveryCode, record.recoveryCodeHash)) {
    throw new VaultCryptoError(
      "RECOVERY_CODE_MISMATCH",
      "Kurtarma kodu bu yedek dosyasiyla eslesmiyor.",
    );
  }

  const envelope = validateEncryptedEnvelope(record.envelope);
  const kdfSecret = buildBackupKdfSecret(recoveryCode, options.passphrase);

  const payload = await decryptVaultRecord<T>(envelope, kdfSecret, {
    hybridKemProvider: options.hybridKemProvider,
  });

  return {
    schema: RECOVERY_SCHEMA_V1,
    deviceId: record.deviceId as string,
    recoveryCodeHash: record.recoveryCodeHash,
    exportedAt: record.exportedAt,
    keyVersion: envelope.keyVersion,
    pqKem: envelope.pqKem,
    payload,
  };
}
