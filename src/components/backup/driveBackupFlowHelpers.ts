import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import {
  BackupError,
  createBackupEnvelope,
  summarizeBackupEnvelope,
  type BackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import type { DriveWriteBlockReason } from "@/lib/backup/driveBackupModePolicy";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH,
  createEncryptedDriveBackup,
  isEncryptedDriveBackup,
  type EncryptedDriveBackupPackage,
} from "@/lib/backup/encryptedDriveBackup";
import {
  authorizeGoogleDrive,
  clearGoogleDriveToken,
  disconnectGoogleDrive,
  downloadBackupFromDrive,
  inspectRemoteDriveBackupState,
  trySilentAccessToken,
  type DriveAuthResult,
} from "@/lib/backup/googleDriveBackup";
import {
  savePendingDriveIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import {
  enableDriveAutoSyncOnFirstConnect,
  isLocalDataNewerThanBackup,
  markDriveDisconnected,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";
import { lockDriveSessionPassphrase } from "./driveSessionMemory";
import { prepareVersionedDriveUpload } from "./driveVersionedWriteHelper";

export type DriveRestoreOutcome =
  | {
      kind: "immediate";
      envelope: BackupEnvelope;
      remoteFileId?: string | null;
      remoteModifiedTime?: string | null;
      remoteChecksum?: string | null;
      previousVersions?: DriveVersionSummary[];
    }
  | {
      kind: "preview";
      preview: PendingRestorePreview;
      previousVersions?: DriveVersionSummary[];
    }
  | {
      kind: "conflict_branches";
      branches: DriveVersionSummary[];
      hasEncryptedHistory: boolean;
    };

/** Cihazdaki portfoy/islem verilerine dokunmadan Drive baglantisini keser. */
export async function performDriveDisconnect(): Promise<void> {
  lockDriveSessionPassphrase();
  await disconnectGoogleDrive();
  markDriveDisconnected();
  resetDriveAccountSessionMeta();
}

/** Mevcut Drive oturumunu kesip hesap secici ile yeni oturum baslatir (user-gesture korunur). */
export function performDriveSwitchAccount(
  preferRedirect = false,
): Promise<DriveAuthResult> {
  lockDriveSessionPassphrase();
  clearGoogleDriveToken();
  resetDriveAccountSessionMeta();
  updateDriveSyncMeta({ accountSwitchInProgress: true });
  savePendingDriveIntent("switch");
  const disconnectTask = disconnectGoogleDrive().catch(() => undefined);
  return authorizeGoogleDrive({
    prompt: "select_account consent",
    beforeExchange: () => disconnectTask,
    ...(preferRedirect ? { preferRedirect: true } : {}),
  });
}

/** Sessiz token varsa onu, yoksa popup/redirect ile yeni access token dondurur (redirecting ise null). */
export async function resolveDriveAccessToken(preferRedirect: boolean): Promise<string | null> {
  const silentToken = preferRedirect ? null : await trySilentAccessToken();
  if (silentToken) return silentToken;
  const auth = await authorizeGoogleDrive(preferRedirect ? { preferRedirect: true } : undefined);
  return auth.status === "redirecting" ? null : auth.accessToken;
}

/** Oturum yenileme sonrasi bekleyen yerel degisiklikleri gonderir ve bildirim gosterir. */
export async function completeDriveRefresh(
  flushPendingPushNow: (token?: string) => Promise<boolean>,
  accessToken: string,
  showToast: (message: string, variant: "success" | "info" | "warning") => void,
): Promise<void> {
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({ sessionNeedsRefresh: false });
  const pushed = await flushPendingPushNow(accessToken);
  showToast(
    pushed ? "Bekleyen değişiklikler Google Drive'a yedeklendi." : "Google Drive oturumu yenilendi.",
    "success",
  );
}

/** Yeni hesap baglandiginda oto-senkronu acip uzak yedek kontrolunu baslatir. */
export function completeDriveSwitch(
  triggerSmartPullCheck: (force?: boolean) => Promise<void>,
  showToast: (message: string, variant: "success" | "info" | "warning") => void,
): void {
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({ sessionNeedsRefresh: false });
  showToast("Yeni Google Drive hesabı bağlandı.", "success");
  void triggerSmartPullCheck(true);
}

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

function mapBlockReasonToBackupError(reason: DriveWriteBlockReason, message: string): BackupError {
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

export interface PreparedDriveUpload {
  pkg: BackupEnvelope | EncryptedDriveBackupPackage;
  mode: "standard_plain" | "encrypted_v1";
  expectedRemoteModifiedTime: string | null;
  pregeneratedFileId: string;
  fileName: string;
  parentFileId: string | null;
  parentChecksumSha256: string | null;
}

/**
 * Manuel Drive yedeklemesi oncesi uzak hedefi gercekten inceler ve ortak surumlu yazma
 * politikasini uygular (elle ve otomatik akis birebir ayni motoru paylasir).
 */
export async function prepareManualDriveBackupUpload(input: {
  accessToken: string;
  state: StoredAppState;
  passphrase?: string;
}): Promise<PreparedDriveUpload> {
  const hasLocalData =
    !isDemoDataActive(input.state) &&
    (hasPersonalVaultData(input.state) ||
      input.state.holdings.length > 0 ||
      input.state.cashflows.length > 0);
  const localMeta = readDriveSyncMeta();
  const prepared = await prepareVersionedDriveUpload({
    accessToken: input.accessToken,
    state: input.state,
    passphrase: input.passphrase,
    localMeta,
    hasLocalData,
    explicitManual: true,
  });

  if (!prepared.ok) {
    const { decision } = prepared;
    if (decision.markE2eePaused) {
      updateDriveSyncMeta({
        e2eeEnabled: true,
        e2eeSyncPaused: true,
        lastSyncErrorAt: new Date().toISOString(),
      });
    } else if (decision.reason === "remote_conflict_branches") {
      updateDriveSyncMeta({ hasRemoteConflict: true, lastSyncErrorAt: null });
    } else {
      updateDriveSyncMeta({ lastSyncErrorAt: new Date().toISOString() });
    }
    throw mapBlockReasonToBackupError(decision.reason, decision.message);
  }

  return {
    pkg: prepared.pkg,
    mode: prepared.mode,
    expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime,
    pregeneratedFileId: prepared.pregeneratedFileId,
    fileName: prepared.fileName,
    parentFileId: prepared.parentFileId,
    parentChecksumSha256: prepared.parentChecksumSha256,
  };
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
export function syncDriveE2eeMetaAfterUpload(pkg: BackupEnvelope | EncryptedDriveBackupPackage): void {
  if (isEncryptedDriveBackup(pkg)) {
    updateDriveSyncMeta({
      e2eeEnabled: true,
      e2eeSyncPaused: false,
      lastSyncErrorAt: null,
      accountSwitchInProgress: false,
    });
  } else {
    updateDriveSyncMeta({
      e2eeEnabled: false,
      e2eeSyncPaused: false,
      lastSyncErrorAt: null,
      accountSwitchInProgress: false,
    });
  }
}

/** Drive yedegini (veya secili onceki/cakisan surumu) indirir; yeni cihazda yerel veri varsa onay onizlemesi dondurur. */
export async function resolveDriveRestoreOutcome(
  accessToken: string,
  currentState: StoredAppState,
  passphrase?: string,
  options: { fileId?: string; isHistoricalRollback?: boolean; headFileId?: string; fromConflict?: boolean; forcePreview?: boolean } = {},
): Promise<DriveRestoreOutcome> {
  const startedEpoch = readDriveSyncMeta().syncSessionEpoch ?? 0;
  let previousVersions: DriveVersionSummary[] = [];
  let preinspected: Awaited<ReturnType<typeof inspectRemoteDriveBackupState>> | undefined;
  let writeBaseline: PendingRestorePreview["writeBaseline"] = null;

  if (!options.fileId || options.isHistoricalRollback) {
    const remote = await inspectRemoteDriveBackupState(accessToken);
    if (!options.fileId) preinspected = remote;
    if (remote.kind === "conflict_branches") {
      updateDriveSyncMeta({ hasRemoteConflict: true });
      if (!options.fileId) {
        return {
          kind: "conflict_branches",
          branches: remote.heads,
          hasEncryptedHistory: remote.hasEncryptedHistory,
        };
      }
      throw new BackupError(
        "CHECKSUM_MISMATCH",
        "Google Drive'da çakışan sürümler tespit edildi; önceki sürüme dönüş için önce sürümleri yeniden inceleyin.",
      );
    }
    if (remote.kind === "standard_plain" || remote.kind === "encrypted_v1") {
      previousVersions = remote.previousVersions ?? [];
      writeBaseline = {
        fileId: remote.metadata.id,
        modifiedTime: remote.metadata.modifiedTime,
        checksum: remote.kind === "encrypted_v1" ? remote.integritySha256 : remote.checksumSha256,
        hasEncryptedHistory: remote.kind === "encrypted_v1" || remote.hasEncryptedHistory === true,
      };
    } else if (options.isHistoricalRollback) {
      throw new BackupError(
        "CHECKSUM_MISMATCH",
        "Google Drive yedek geçmişi doğrulanamadı; önceki sürüme dönüş durduruldu.",
      );
    }
  }

  let envelope: BackupEnvelope;
  let capturedFileId: string | null = options.fileId ?? null;
  let capturedModifiedTime: string | null = null;
  let capturedChecksum: string | null = null;
  let capturedMode: "standard_plain" | "encrypted_v1" | undefined;
  try {
    envelope = await downloadBackupFromDrive(accessToken, {
      passphrase,
      ...(options.fileId ? { fileId: options.fileId } : { preinspected }),
      onMetadata: (meta) => {
        capturedFileId = meta.id;
        capturedModifiedTime = meta.modifiedTime;
        capturedChecksum = meta.remoteChecksum ?? null;
        capturedMode = meta.mode;
      },
    });
  } catch (error) {
    if (error instanceof BackupError && (error.code === "PASSPHRASE_REQUIRED" || error.code === "DECRYPTION_FAILED")) {
      updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: true });
    }
    throw error;
  }
  const remoteModifiedTime = capturedModifiedTime ?? envelope.exportedAt;
  const remoteChecksum = capturedChecksum ?? envelope.checksumSha256;
  const summary = summarizeBackupEnvelope(envelope);
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({
    sessionNeedsRefresh: false,
    ...(capturedMode === "encrypted_v1" || writeBaseline?.hasEncryptedHistory || passphrase?.trim()
      ? { e2eeEnabled: true, e2eeSyncPaused: false }
      : {}),
  });

  const requireExplicitPreview = Boolean(options.fileId || options.isHistoricalRollback || options.fromConflict || options.forcePreview);
  if (!requireExplicitPreview && (isDemoDataActive(currentState) || !hasPersonalVaultData(currentState))) {
    return {
      kind: "immediate",
      envelope,
      remoteFileId: capturedFileId,
      remoteModifiedTime,
      remoteChecksum,
      previousVersions,
    };
  }

  const freshnessCheck = isLocalDataNewerThanBackup({
    backupExportedAt: envelope.exportedAt,
    state: currentState,
    meta: readDriveSyncMeta(),
  });
  return {
    kind: "preview",
    previousVersions,
    preview: {
      source: "drive",
      envelope,
      summary,
      remoteFileId: capturedFileId,
      remoteModifiedTime,
      remoteChecksum,
      writeBaseline,
      startedEpoch,
      isHistoricalRollback: options.isHistoricalRollback === true,
      keepConflictFlag: options.fromConflict === true,
      localNewerWarning: freshnessCheck.isLocalNewer,
      localUpdatedAt: freshnessCheck.localTimestamp,
    },
  };
}
