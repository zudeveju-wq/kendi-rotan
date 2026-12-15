import {
  createVaultV2,
  importEncryptedVaultBackup,
  unlockVaultV2WithPassphrase,
  unlockVaultV2WithRecoveryCode,
  type Argon2idParams,
  type EncryptedRecoveryBackup,
  type HybridKemProvider,
  type UnifiedVaultEnvelopeV2,
  type VaultSessionKeyHandle,
} from "@/core/crypto";
import {
  BackupError,
  canonicalStringify,
  parseAndValidateBackupEnvelope,
  type BackupEnvelope,
} from "./backupEnvelope";
import { decryptEncryptedDriveBackup } from "./encryptedDriveBackup";
import { DRIVE_BACKUP_FILE_NAME } from "./googleDriveAuth";

/**
 * Paket 3.2.1-2 surum ve yerel izolasyon korumalari hazir olmadan v2 zarfinin
 * yazilmasinin YASAK oldugu ortak eski hedefler.
 */
export const FORBIDDEN_LEGACY_V2_TARGETS = new Set<string>([
  DRIVE_BACKUP_FILE_NAME,
  "kendi_rotan_state_v1",
  "kendi_rotan_drive_sync_meta_v1",
  "kendi_rotan_drive_last_backup_at",
  "kendi_rotan_drive_auto_sync_enabled",
]);

/**
 * v2 kasa zarfinin eski ortak Drive dosyasina veya eski ortak yerel depoya
 * yazilmasini fail-closed engelleyen izolasyon bekcisi.
 */
export function assertVaultV2TargetIsolated(targetKeyOrFileName: string): void {
  const normalized = typeof targetKeyOrFileName === "string" ? targetKeyOrFileName.trim() : "";
  if (!normalized || FORBIDDEN_LEGACY_V2_TARGETS.has(normalized)) {
    throw new BackupError(
      "UNSUPPORTED_VERSION",
      "Birlesik kasa zarfi v2 ortak eski Drive dosyasina veya eski yerel depoya yazilamaz; 3.2.1-2 izolasyonu gereklidir.",
    );
  }
}

export interface VaultV2MigrationResult<TSource> {
  envelopeV2: UnifiedVaultEnvelopeV2;
  recoveryCode: string;
  sessionKey: VaultSessionKeyHandle;
  /** Gecis sirasinda dokunulmadan korunan eski kaynak kopyasi. */
  preservedLegacySource: TSource;
}

async function createAndVerifyMigratedVaultV2<TPayload>(input: {
  payload: TPayload;
  newPassphrase: string;
  newRecoveryCode?: string;
  kdfParams?: Argon2idParams;
  appVersion?: string;
}): Promise<{
  envelopeV2: UnifiedVaultEnvelopeV2;
  recoveryCode: string;
  sessionKey: VaultSessionKeyHandle;
}> {
  const created = await createVaultV2<TPayload>({
    payload: input.payload,
    passphrase: input.newPassphrase,
    recoveryCode: input.newRecoveryCode,
    kdfParams: input.kdfParams,
    appVersion: input.appVersion,
  });

  // Yalitilmis geciste yeni v2 kopya hem parola hem kurtarma kodu ile dogrulanmadan donulmez.
  const expectedCanonical = canonicalStringify(input.payload);
  const byPassphrase = await unlockVaultV2WithPassphrase<TPayload>(created.envelope, input.newPassphrase);
  if (canonicalStringify(byPassphrase.payload) !== expectedCanonical) {
    throw new BackupError("CHECKSUM_MISMATCH", "v2 gecis dogrulamasi (parola) eslesmedi; eski veri korundu.");
  }
  const byRecovery = await unlockVaultV2WithRecoveryCode<TPayload>(created.envelope, created.recoveryCode);
  if (canonicalStringify(byRecovery.payload) !== expectedCanonical) {
    throw new BackupError("CHECKSUM_MISMATCH", "v2 gecis dogrulamasi (kurtarma kodu) eslesmedi; eski veri korundu.");
  }

  return {
    envelopeV2: created.envelope,
    recoveryCode: created.recoveryCode,
    sessionKey: created.sessionKey,
  };
}

/**
 * Eski sifresiz yedegi (kendi-rotan/backup/v2 veya legacy duz state) yalitilmis
 * sentetik akista dogrular, v2 zarfina tasir ve eski kopyayi bozmadan korur.
 */
export async function migrateLegacyPlainBackupToVaultV2(
  rawLegacyBackup: string | unknown,
  options: {
    newPassphrase: string;
    newRecoveryCode?: string;
    kdfParams?: Argon2idParams;
  },
): Promise<VaultV2MigrationResult<string | unknown>> {
  const validatedEnvelope = await parseAndValidateBackupEnvelope(rawLegacyBackup);
  const verified = await createAndVerifyMigratedVaultV2<BackupEnvelope>({
    payload: validatedEnvelope,
    newPassphrase: options.newPassphrase,
    newRecoveryCode: options.newRecoveryCode,
    kdfParams: options.kdfParams,
    appVersion: validatedEnvelope.appVersion,
  });
  return { ...verified, preservedLegacySource: rawLegacyBackup };
}

/**
 * Eski E2EE Drive yedegini (kendi-rotan/backup-e2ee/v1) kendi parolasiyla acar,
 * yeni v2 zarfini uretip dogrular ve eski v1 kopyasini aynen korur.
 */
export async function migrateEncryptedDriveV1ToVaultV2(
  rawDriveV1: string | unknown,
  options: {
    legacyPassphrase: string;
    newPassphrase?: string;
    newRecoveryCode?: string;
    kdfParams?: Argon2idParams;
  },
): Promise<VaultV2MigrationResult<string | unknown>> {
  const decryptedEnvelope = await decryptEncryptedDriveBackup(rawDriveV1, options.legacyPassphrase);
  const targetPassphrase = options.newPassphrase ?? options.legacyPassphrase;
  const verified = await createAndVerifyMigratedVaultV2<BackupEnvelope>({
    payload: decryptedEnvelope,
    newPassphrase: targetPassphrase,
    newRecoveryCode: options.newRecoveryCode,
    kdfParams: options.kdfParams,
    appVersion: decryptedEnvelope.appVersion,
  });
  return { ...verified, preservedLegacySource: rawDriveV1 };
}

/**
 * Eski kurtarma yedegini (kendi-rotan/recovery/v1) 16 karakterlik v1 kurtarma koduyla
 * (ve varsa ek parolayla) acar, 160-bit yeni kurtarma kodlu v2 zarfina tasir ve eski kopyayi korur.
 */
export async function migrateRecoveryV1ToVaultV2<T>(
  rawRecoveryV1: string | EncryptedRecoveryBackup,
  options: {
    legacyRecoveryCode: string;
    legacyPassphrase?: string;
    hybridKemProvider?: HybridKemProvider;
    newPassphrase: string;
    newRecoveryCode?: string;
    kdfParams?: Argon2idParams;
  },
): Promise<VaultV2MigrationResult<string | EncryptedRecoveryBackup>> {
  const imported = await importEncryptedVaultBackup<T>(rawRecoveryV1, options.legacyRecoveryCode, {
    passphrase: options.legacyPassphrase,
    hybridKemProvider: options.hybridKemProvider,
  });
  const verified = await createAndVerifyMigratedVaultV2<T>({
    payload: imported.payload,
    newPassphrase: options.newPassphrase,
    newRecoveryCode: options.newRecoveryCode,
    kdfParams: options.kdfParams,
  });
  return { ...verified, preservedLegacySource: rawRecoveryV1 };
}
