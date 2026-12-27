import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import {
  BackupError,
  summarizeBackupEnvelope,
  type BackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import type { DriveClosedBranchRef } from "@/lib/backup/driveBranchClosure";
import type { DriveConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import type { EncryptedDriveBackupPackage } from "@/lib/backup/encryptedDriveBackup";
import {
  captureDriveAuthSessionStamp,
  DRIVE_AUTH_SESSION_CHANGED_MESSAGE,
  isDriveAuthSessionStampMatch,
  type DriveAuthSessionStamp,
} from "@/lib/backup/driveAuthSessionStamp";
import {
  authorizeGoogleDrive, clearGoogleDriveToken, disconnectGoogleDrive,
  downloadBackupFromDrive, GoogleDriveError, inspectRemoteDriveBackupState, trySilentAccessToken,
  type DriveAuthResult,
} from "@/lib/backup/googleDriveBackup";
import { savePendingDriveIntent, type PendingRestorePreview } from "./backupUiHelpers";
import {
  enableDriveAutoSyncOnFirstConnect, isLocalDataNewerThanBackup, markDriveDisconnected,
  readDriveSyncMeta, resetDriveAccountSessionMeta, updateDriveSyncMeta,
} from "./driveAutoSyncState";
import {
  buildDriveBackupPayload,
  mapBlockReasonToBackupError,
  syncDriveE2eeMetaAfterUpload,
  validateManualDriveBackupPreflight,
} from "./driveBackupPayloadHelpers";
import {
  DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE,
  hasManualBackupableRecords,
  isDriveAutoPushHeldAfterClear,
} from "./driveClearHold";
import { computeDriveSyncContentFingerprint, isDriveSessionStampValid, toVersionRefs } from "./driveContinueHelpers";
import { getDriveSessionLockSeq, lockDriveSessionPassphrase } from "./driveSessionMemory";
import { prepareVersionedDriveUpload } from "./driveVersionedWriteHelper";

export {
  buildDriveBackupPayload,
  syncDriveE2eeMetaAfterUpload,
  validateManualDriveBackupPreflight,
};

export type DriveRestoreOutcome =
  | {
      kind: "immediate";
      mode: "standard_plain" | "encrypted_v1";
      envelope: BackupEnvelope;
      remoteFileId?: string | null;
      remoteModifiedTime?: string | null;
      remoteChecksum?: string | null;
      previousVersions?: DriveVersionSummary[];
    }
  | {
      kind: "preview";
      mode: "standard_plain" | "encrypted_v1";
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
  const startStamp = captureDriveAuthSessionStamp();
  savePendingDriveIntent("switch", Date.now(), { sessionStamp: startStamp });
  const disconnectTask = disconnectGoogleDrive().catch(() => undefined);
  return authorizeGoogleDrive({
    prompt: "select_account consent",
    beforeExchange: () => disconnectTask,
    expectedStamp: startStamp,
    ...(preferRedirect ? { preferRedirect: true } : {}),
  });
}

/** Sessiz token varsa onu, yoksa popup/redirect ile yeni access token dondurur (redirecting ise null). */
export async function resolveDriveAccessToken(
  preferRedirect: boolean,
  expectedStamp?: DriveAuthSessionStamp,
): Promise<string | null> {
  const startStamp = expectedStamp ?? captureDriveAuthSessionStamp();
  const silentToken = preferRedirect || startStamp.switchInProgress ? null : await trySilentAccessToken();
  if (silentToken) {
    if (!isDriveAuthSessionStampMatch(startStamp)) {
      throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
    }
    return silentToken;
  }
  const auth = await authorizeGoogleDrive({
    ...(preferRedirect ? { preferRedirect: true } : {}),
    expectedStamp: startStamp,
  });
  if (auth.status === "redirecting") return null;
  if (!isDriveAuthSessionStampMatch(startStamp)) {
    clearGoogleDriveToken();
    throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
  }
  updateDriveSyncMeta({ accountSwitchInProgress: false, sessionNeedsRefresh: false });
  return auth.accessToken;
}

/** Oturum yenileme sonrasi bekleyen yerel degisiklikleri gonderir veya temizleme beklemesinde Drive'i kontrol eder. */
export async function completeDriveRefresh(
  flushPendingPushNow: (token?: string) => Promise<boolean>,
  accessToken: string,
  showToast: (message: string, variant: "success" | "info" | "warning") => void,
  triggerSmartPullCheck?: (force?: boolean) => Promise<void>,
): Promise<void> {
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({ sessionNeedsRefresh: false, accountSwitchInProgress: false });
  if (isDriveAutoPushHeldAfterClear()) {
    showToast(DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE, "info");
    await triggerSmartPullCheck?.(true);
    return;
  }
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
  updateDriveSyncMeta({ sessionNeedsRefresh: false, accountSwitchInProgress: false });
  showToast("Yeni Google Drive hesabı bağlandı.", "success");
  void triggerSmartPullCheck(true);
}

export interface PreparedDriveUpload {
  pkg: BackupEnvelope | EncryptedDriveBackupPackage;
  mode: "standard_plain" | "encrypted_v1";
  expectedRemoteModifiedTime: string | null;
  pregeneratedFileId: string;
  fileName: string;
  parentFileId: string | null;
  parentChecksumSha256: string | null;
  closedBranches?: DriveClosedBranchRef[];
}

/**
 * Manuel Drive yedeklemesi oncesi uzak hedefi gercekten inceler ve ortak surumlu yazma
 * politikasini uygular (elle ve otomatik akis birebir ayni motoru paylasir).
 */
export async function prepareManualDriveBackupUpload(input: {
  accessToken: string;
  state: StoredAppState;
  passphrase?: string;
  startedConflictChoice?: DriveConflictResolutionChoice | null;
  onConflictBranches?: (branches: DriveVersionSummary[]) => void;
}): Promise<PreparedDriveUpload> {
  const hasLocalData = hasManualBackupableRecords(input.state);
  const currentMeta = readDriveSyncMeta();
  const localMeta =
    input.startedConflictChoice !== undefined
      ? { ...currentMeta, pendingConflictResolution: input.startedConflictChoice }
      : currentMeta;
  const startedEpoch = localMeta.syncSessionEpoch ?? 0;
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
    if (isDriveSessionStampValid(startedEpoch)) {
      if (decision.markE2eePaused) {
        updateDriveSyncMeta({
          e2eeEnabled: true,
          e2eeSyncPaused: true,
          lastSyncErrorAt: new Date().toISOString(),
        });
      } else if (decision.reason === "remote_conflict_branches") {
        updateDriveSyncMeta({
          hasRemoteConflict: true,
          lastSyncErrorAt: null,
          ...(decision.invalidateConflictResolution ? { pendingConflictResolution: null } : {}),
        });
        if (prepared.remoteState.kind === "conflict_branches") {
          input.onConflictBranches?.(prepared.remoteState.heads);
        }
      } else if (decision.reason === "empty_or_demo_state") {
        // Bos kasa uyarisi gecici senkron hatasi degildir; temizleme bekleme bildirimini gizlemez.
      } else {
        updateDriveSyncMeta({ lastSyncErrorAt: new Date().toISOString() });
      }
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
    ...(prepared.closedBranches ? { closedBranches: prepared.closedBranches } : {}),
  };
}

function updateDriveMetaIfSessionValid(startedEpoch: number, patch: Parameters<typeof updateDriveSyncMeta>[0]): void {
  if (isDriveSessionStampValid(startedEpoch)) {
    updateDriveSyncMeta(patch);
  }
}

function finalizeRestoreSessionMeta(
  startedEpoch: number,
  enableE2ee: boolean,
): void {
  if (!isDriveSessionStampValid(startedEpoch)) return;
  enableDriveAutoSyncOnFirstConnect();
  updateDriveSyncMeta({
    sessionNeedsRefresh: false,
    ...(enableE2ee ? { e2eeEnabled: true, e2eeSyncPaused: false } : {}),
  });
}

/** Drive yedegini (veya secili onceki/cakisan surumu) indirir; yeni cihazda yerel veri varsa onay onizlemesi dondurur. */
export async function resolveDriveRestoreOutcome(
  accessToken: string,
  currentState: StoredAppState,
  passphrase?: string,
  options: {
    fileId?: string;
    isHistoricalRollback?: boolean;
    headFileId?: string;
    fromConflict?: boolean;
    conflictHeadsSnapshot?: DriveVersionSummary[];
    forcePreview?: boolean;
    startedLockSeq?: number;
  } = {},
): Promise<DriveRestoreOutcome> {
  const startedEpoch = readDriveSyncMeta().syncSessionEpoch ?? 0;
  let previousVersions: DriveVersionSummary[] = [];
  let preinspected: Awaited<ReturnType<typeof inspectRemoteDriveBackupState>> | undefined;
  let writeBaseline: PendingRestorePreview["writeBaseline"] = null;

  if (!options.fileId || options.isHistoricalRollback) {
    const remote = await inspectRemoteDriveBackupState(accessToken);
    if (!options.fileId) preinspected = remote;
    if (remote.kind === "conflict_branches") {
      updateDriveMetaIfSessionValid(startedEpoch, { hasRemoteConflict: true });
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
      updateDriveMetaIfSessionValid(startedEpoch, { e2eeEnabled: true, e2eeSyncPaused: true });
    }
    throw error;
  }
  const resolvedMode: "standard_plain" | "encrypted_v1" = capturedMode ?? "standard_plain";
  const remoteModifiedTime = capturedModifiedTime ?? envelope.exportedAt;
  const remoteChecksum = capturedChecksum ?? envelope.checksumSha256;
  const summary = summarizeBackupEnvelope(envelope);
  const lockedDuringEncryptedRestore =
    resolvedMode === "encrypted_v1" &&
    options.startedLockSeq !== undefined &&
    getDriveSessionLockSeq() !== options.startedLockSeq;
  if (!lockedDuringEncryptedRestore) {
    finalizeRestoreSessionMeta(
      startedEpoch,
      Boolean(resolvedMode === "encrypted_v1" || writeBaseline?.hasEncryptedHistory),
    );
  }

  const requireExplicitPreview = Boolean(options.fileId || options.isHistoricalRollback || options.fromConflict || options.forcePreview);
  if (!requireExplicitPreview && !hasPersonalVaultData(currentState)) {
    return {
      kind: "immediate",
      mode: resolvedMode,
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
  const syncedContentFingerprint = await computeDriveSyncContentFingerprint(envelope.payload);
  return {
    kind: "preview",
    mode: resolvedMode,
    previousVersions,
    preview: {
      source: "drive",
      envelope,
      summary,
      remoteFileId: capturedFileId,
      remoteModifiedTime,
      remoteChecksum,
      syncedContentFingerprint,
      knownAncestors: toVersionRefs(previousVersions),
      writeBaseline,
      startedEpoch,
      isHistoricalRollback: options.isHistoricalRollback === true,
      keepConflictFlag: options.fromConflict === true,
      ...(options.fromConflict && options.conflictHeadsSnapshot
        ? { conflictHeadsSnapshot: [...options.conflictHeadsSnapshot] }
        : {}),
      localNewerWarning: freshnessCheck.isLocalNewer,
      localUpdatedAt: freshnessCheck.localTimestamp,
    },
  };
}
