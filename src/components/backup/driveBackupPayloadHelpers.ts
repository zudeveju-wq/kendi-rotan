import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { BackupError, createBackupEnvelope, type BackupEnvelope } from "@/lib/backup/backupEnvelope";
import type { DriveWriteBlockReason } from "@/lib/backup/driveBackupModePolicy";
import {
  MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH,
  createEncryptedDriveBackup,
  isEncryptedDriveBackup,
  type EncryptedDriveBackupPackage,
} from "@/lib/backup/encryptedDriveBackup";
import { readDriveSyncMeta, updateDriveSyncMeta } from "./driveAutoSyncState";

/**
 * B secenegi (iki mod): parola verilirse veya requireEncrypted ise AES-256-GCM + Argon2id E2EE paketi,
 * aksi halde Standart (Google saglayici korumali) SHA-256 yedek zarfi uretir.
 */
export async function buildDriveBackupPayload(
  state: StoredAppState,
  passphrase?: string,
  options: { requireEncrypted?: boolean } = {},
): Promise<BackupEnvelope | EncryptedDriveBackupPackage> {
  const trimmed = passphrase?.trim() ?? "";
  if (trimmed.length > 0) {
    if (trimmed.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) {
      throw new BackupError(
        "INVALID_PASSPHRASE",
        `Yedek parolası en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.`,
      );
    }
    return createEncryptedDriveBackup(state, trimmed);
  }
  if (options.requireEncrypted) {
    throw new BackupError(
      "PASSPHRASE_REQUIRED",
      `Gelişmiş Gizlilik (şifreli) yedekleme için en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakterlik kasa parolası gereklidir.`,
    );
  }
  return createBackupEnvelope(state);
}

export function mapBlockReasonToBackupError(reason: DriveWriteBlockReason, message: string): BackupError {
  switch (reason) {
    case "e2ee_passphrase_required":
      return new BackupError("PASSPHRASE_REQUIRED", message);
    case "invalid_passphrase":
      return new BackupError("INVALID_PASSPHRASE", message);
    case "remote_passphrase_unverified":
      return new BackupError("DECRYPTION_FAILED", message);
    case "remote_overwrite_blocked":
      return new BackupError("REMOTE_OVERWRITE_BLOCKED", message);
    case "remote_unsupported_format":
      return new BackupError("UNSUPPORTED_VERSION", message);
    case "remote_conflict_newer":
    case "remote_unverified_account_or_conflict":
    case "remote_conflict_branches":
    case "mode_conflict":
      return new BackupError("CHECKSUM_MISMATCH", message);
    default:
      return new BackupError("INVALID_STRUCTURE", message);
  }
}

/** Manuel yedekleme oncesi yerel on-denetim (kisa parola veya aktif E2EE parolasiz). */
export function validateManualDriveBackupPreflight(
  effectivePassphrase: string,
  localE2eeActive: boolean,
): BackupError | null {
  if (effectivePassphrase.length > 0 && effectivePassphrase.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) {
    return new BackupError(
      "INVALID_PASSPHRASE",
      `Yedek parolası en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.`,
    );
  }
  if (localE2eeActive && effectivePassphrase.length === 0) {
    return new BackupError(
      "PASSPHRASE_REQUIRED",
      `Gelişmiş Gizlilik (şifreli) yedekleme aktif. Devam etmek için en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakterlik kasa parolanızı girin.`,
    );
  }
  return null;
}

/** Manuel yedekleme sonrasinda E2EE ve basari meta bayraklarini gunceller. */
export function syncDriveE2eeMetaAfterUpload(
  pkg: BackupEnvelope | EncryptedDriveBackupPackage,
  startedEncryptionRequestSeq?: number,
): void {
  if (isEncryptedDriveBackup(pkg)) {
    updateDriveSyncMeta({
      e2eeEnabled: true,
      e2eeSyncPaused: false,
      pendingEncryptionRequest: false,
      lastSyncErrorAt: null,
      accountSwitchInProgress: false,
    });
    return;
  }
  const currentSeq = readDriveSyncMeta().encryptionRequestSeq ?? 0;
  if (startedEncryptionRequestSeq === undefined || currentSeq !== startedEncryptionRequestSeq) {
    updateDriveSyncMeta({
      lastSyncErrorAt: null,
      accountSwitchInProgress: false,
    });
    return;
  }
  updateDriveSyncMeta({
    e2eeEnabled: false,
    e2eeSyncPaused: false,
    pendingEncryptionRequest: false,
    lastSyncErrorAt: null,
    accountSwitchInProgress: false,
  });
}
