import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { isPersistedStorageUnreadable } from "@/components/dashboard/portfolioStoreStorage";
import { shouldBlockDriveAutoPushForStorageLock } from "@/components/dashboard/storageCorruptionGuard";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { clearPendingLogicalSubmission } from "@/lib/backup/driveUploadRecovery";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";
import {
  GoogleDriveError,
  inspectRemoteDriveBackupState,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  trySilentAccessToken,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import { writeLastDriveBackupAt } from "./backupUiHelpers";
import {
  buildStateChangeSignature,
  isBrowserOnline,
  recordDriveRestoreSynced,
} from "./driveAutoSyncHelpers";
import {
  isDriveWriteBrakeActive,
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";
import { prepareVersionedDriveUpload } from "./driveVersionedWriteHelper";

export { buildStateChangeSignature, isBrowserOnline, recordDriveRestoreSynced };

export function canAutoPushState(state: StoredAppState, options?: { storageProtectionLocked?: boolean }): boolean {
  if (isVersionWriteBlocked()) return false;
  if (shouldBlockDriveAutoPushForStorageLock({ storageProtectionLocked: options?.storageProtectionLocked, isPersistedUnreadable: isPersistedStorageUnreadable() })) {
    return false;
  }
  if (isDemoDataActive(state)) return false;
  if (hasPersonalVaultData(state)) return true;
  if (state.holdings.length > 0 || state.cashflows.length > 0) return true;
  return Object.keys(state.deletedRecords ?? {}).length > 0;
}

export interface DriveAutoPushResult {
  pushed: boolean;
  savedAt: string | null;
  needsFollowUpPush?: boolean;
  staleIgnored?: boolean;
  pausedReason?:
    | "version_stale"
    | "storage_protection_locked"
    | "e2ee_passphrase_required"
    | "account_uncertain"
    | "mode_conflict"
    | "remote_overwrite_blocked"
    | "remote_conflict_branches"
    | "quota_or_rate_limited"
    | "remote_protected_or_conflict";
}

function pauseForMissingE2eePassphrase(): DriveAutoPushResult {
  const current = readDriveSyncMeta();
  updateDriveSyncMeta({
    dirtyAt: current.dirtyAt ?? new Date().toISOString(),
    e2eeEnabled: true,
    e2eeSyncPaused: true,
  });
  return { pushed: false, savedAt: null, pausedReason: "e2ee_passphrase_required" };
}

export async function runDriveAutoPush(
  state: StoredAppState,
  accessTokenOverride?: string,
  options: {
    passphrase?: string;
    storageProtectionLocked?: boolean;
    isStorageProtectionLocked?: () => boolean;
  } = {},
): Promise<DriveAutoPushResult> {
  if (!readDriveAutoSyncEnabled() || !isGoogleDriveConfigured() || isEmbeddedWebView()) {
    return { pushed: false, savedAt: null };
  }
  if (isDriveWriteBrakeActive()) {
    return { pushed: false, savedAt: null };
  }
  const isStorageLockedNow = (): boolean =>
    shouldBlockDriveAutoPushForStorageLock({
      storageProtectionLocked:
        options.isStorageProtectionLocked?.() ?? options.storageProtectionLocked,
      isPersistedUnreadable: isPersistedStorageUnreadable(),
    });
  if (isVersionWriteBlocked()) return { pushed: false, savedAt: null, pausedReason: "version_stale" };
  if (isStorageLockedNow()) return { pushed: false, savedAt: null, pausedReason: "storage_protection_locked" };
  if (!canAutoPushState(state, { storageProtectionLocked: options.isStorageProtectionLocked?.() ?? options.storageProtectionLocked })) {
    return { pushed: false, savedAt: null };
  }
  const metaBeforePush = readDriveSyncMeta();
  const startedEpoch = metaBeforePush.syncSessionEpoch ?? 0;
  const startedChangeSeq = metaBeforePush.pendingChangeSeq ?? 0;
  const startedAdoptionSeq = getExternalAdoptionSeq();
  const isStaleSession = (): boolean =>
    !readDriveAutoSyncEnabled() ||
    (readDriveSyncMeta().syncSessionEpoch ?? 0) !== startedEpoch;

  if (metaBeforePush.accountSwitchInProgress) {
    return { pushed: false, savedAt: null, pausedReason: "account_uncertain" };
  }
  const trimmedPassphrase = options.passphrase?.trim() ?? "";
  const hasValidPassphrase = trimmedPassphrase.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;
  if (metaBeforePush.e2eeEnabled && !hasValidPassphrase) {
    return pauseForMissingE2eePassphrase();
  }
  if (!isBrowserOnline()) {
    const current = readDriveSyncMeta();
    if (!current.dirtyAt) updateDriveSyncMeta({ dirtyAt: new Date().toISOString() });
    return { pushed: false, savedAt: null };
  }
  beginVersionBusy();
  try {
    const token = accessTokenOverride ?? (await trySilentAccessToken());
    if (isVersionWriteBlocked()) return { pushed: false, savedAt: null, pausedReason: "version_stale" };
    if (isStorageLockedNow()) return { pushed: false, savedAt: null, pausedReason: "storage_protection_locked" };
    if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
      return { pushed: false, savedAt: null, needsFollowUpPush: true, staleIgnored: true };
    }
    if (isStaleSession() || isDriveWriteBrakeActive() || readDriveSyncMeta().accountSwitchInProgress) {
      return { pushed: false, savedAt: null, staleIgnored: true };
    }
    if (!token) {
      const current = readDriveSyncMeta();
      updateDriveSyncMeta({
        dirtyAt: current.dirtyAt ?? new Date().toISOString(),
        sessionNeedsRefresh: true,
      });
      return { pushed: false, savedAt: null };
    }

    const prepared = await prepareVersionedDriveUpload({
      accessToken: token,
      state,
      passphrase: trimmedPassphrase,
      localMeta: readDriveSyncMeta(),
      hasLocalData: canAutoPushState(state, { storageProtectionLocked: options.storageProtectionLocked }),
      explicitManual: false,
    });
    const currentMeta = readDriveSyncMeta();
    if (isVersionWriteBlocked()) return { pushed: false, savedAt: null, pausedReason: "version_stale" };
    if (isStorageLockedNow()) return { pushed: false, savedAt: null, pausedReason: "storage_protection_locked" };
    if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
      return { pushed: false, savedAt: null, needsFollowUpPush: true, staleIgnored: true };
    }
    if (isStaleSession() || isDriveWriteBrakeActive() || currentMeta.accountSwitchInProgress) {
      return { pushed: false, savedAt: null, staleIgnored: true };
    }

    if (!prepared.ok) {
      const { decision } = prepared;
      if (decision.markE2eePaused || decision.reason === "e2ee_passphrase_required") {
        return pauseForMissingE2eePassphrase();
      }
      const isConflictBranches = decision.reason === "remote_conflict_branches";
      updateDriveSyncMeta({
        dirtyAt: currentMeta.dirtyAt ?? new Date().toISOString(),
        lastSyncErrorAt: isConflictBranches ? null : new Date().toISOString(),
        ...(isConflictBranches ? { hasRemoteConflict: true } : {}),
      });
      return {
        pushed: false,
        savedAt: null,
        pausedReason:
          decision.reason === "mode_conflict"
            ? "mode_conflict"
            : decision.reason === "account_uncertain"
              ? "account_uncertain"
              : decision.reason === "remote_overwrite_blocked"
                ? "remote_overwrite_blocked"
                : isConflictBranches
                  ? "remote_conflict_branches"
                  : "remote_protected_or_conflict",
      };
    }

    if (isVersionWriteBlocked()) return { pushed: false, savedAt: null, pausedReason: "version_stale" };
    if (isStorageLockedNow()) return { pushed: false, savedAt: null, pausedReason: "storage_protection_locked" };
    if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
      return { pushed: false, savedAt: null, needsFollowUpPush: true, staleIgnored: true };
    }
    const meta = await uploadBackupToDrive(token, prepared.pkg, {
      expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime,
      pregeneratedFileId: prepared.pregeneratedFileId,
      parentFileId: prepared.parentFileId,
      parentChecksumSha256: prepared.parentChecksumSha256,
      fileName: prepared.fileName,
    });
    clearPendingLogicalSubmission(prepared.pregeneratedFileId);
    if (isStaleSession()) {
      return { pushed: false, savedAt: null, staleIgnored: true };
    }
    const latestMeta = readDriveSyncMeta();
    const hasNewerLocalMutation = (latestMeta.pendingChangeSeq ?? 0) > startedChangeSeq;
    const savedAt = meta.modifiedTime || prepared.pkg.exportedAt;
    const syncedChecksum =
      "checksumSha256" in prepared.pkg && typeof prepared.pkg.checksumSha256 === "string"
        ? prepared.pkg.checksumSha256
        : prepared.pkg.integritySha256;
    writeLastDriveBackupAt(savedAt);
    updateDriveSyncMeta({
      dirtyAt: hasNewerLocalMutation ? (latestMeta.dirtyAt ?? new Date().toISOString()) : null,
      lastAutoSyncAt: savedAt,
      lastKnownRemoteFileId: meta.id,
      lastKnownRemoteModifiedAt: savedAt,
      lastSyncedRemoteChecksum: syncedChecksum,
      lastSyncErrorAt: null,
      accountSwitchInProgress: false,
      sessionNeedsRefresh: false,
      hasRemoteConflict: false,
      e2eeEnabled: prepared.mode === "encrypted_v1",
      e2eeSyncPaused: false,
    });
    return { pushed: true, savedAt, needsFollowUpPush: hasNewerLocalMutation && !isVersionWriteBlocked() };
  } catch (error) {
    if (error instanceof GoogleDriveError && error.code === "VERSION_STALE") {
      return { pushed: false, savedAt: null, pausedReason: "version_stale" };
    }
    if (isStaleSession()) {
      return { pushed: false, savedAt: null, staleIgnored: true };
    }
    const current = readDriveSyncMeta();
    const isAuthErr =
      error instanceof GoogleDriveError &&
      (error.code === "UNAUTHORIZED" || error.code === "AUTH_FAILED");
    const isQuotaOrRate =
      error instanceof GoogleDriveError &&
      (error.code === "FORBIDDEN" || error.code === "RATE_LIMITED");
    recordBlackBoxEvent({
      code: isAuthErr ? "KR-DRV-01" : "KR-DRV-02",
      module: "drive",
      severity: isAuthErr ? "warn" : "error",
    });
    updateDriveSyncMeta({
      dirtyAt: current.dirtyAt ?? new Date().toISOString(),
      lastSyncErrorAt: new Date().toISOString(),
      ...(isAuthErr ? { sessionNeedsRefresh: true } : {}),
    });
    return {
      pushed: false,
      savedAt: null,
      ...(isQuotaOrRate ? { pausedReason: "quota_or_rate_limited" as const } : {}),
    };
  } finally {
    endVersionBusy();
  }
}

export type DriveSmartPullOutcome =
  | { status: "skipped" }
  | { status: "session_refresh_required" }
  | {
      status: "conflict_branches";
      branches: DriveVersionSummary[];
      hasEncryptedHistory: boolean;
    }
  | {
      status: "remote_newer";
      modifiedTime: string;
      fileId: string;
      isDeviceDemoOrEmpty: boolean;
      previousVersions: DriveVersionSummary[];
    }
  | { status: "should_push_local"; accessToken: string }
  | { status: "in_sync"; previousVersions?: DriveVersionSummary[] };

export async function runDriveSmartPullCheck(
  currentState: StoredAppState,
  options?: { storageProtectionLocked?: boolean },
): Promise<DriveSmartPullOutcome> {
  if (!readDriveAutoSyncEnabled() || !isGoogleDriveConfigured() || isEmbeddedWebView() || !isBrowserOnline()) {
    return { status: "skipped" };
  }
  try {
    const token = await trySilentAccessToken();
    if (!readDriveAutoSyncEnabled()) return { status: "skipped" };
    if (!token) {
      updateDriveSyncMeta({ sessionNeedsRefresh: true });
      return { status: "session_refresh_required" };
    }
    const remote = await inspectRemoteDriveBackupState(token);
    if (!readDriveAutoSyncEnabled()) return { status: "skipped" };

    updateDriveSyncMeta({
      sessionNeedsRefresh: false,
      accountSwitchInProgress: false,
      lastSyncErrorAt: null,
      hasRemoteConflict: remote.kind === "conflict_branches",
    });

    if (remote.kind === "conflict_branches") {
      return {
        status: "conflict_branches",
        branches: remote.heads,
        hasEncryptedHistory: remote.hasEncryptedHistory,
      };
    }
    if (
      remote.kind === "ambiguous_remote" ||
      remote.kind === "corrupted_or_unknown" ||
      remote.kind === "unsupported_v2"
    ) {
      return { status: "skipped" };
    }

    const currentMeta = readDriveSyncMeta();
    const canPush = canAutoPushState(currentState, {
      storageProtectionLocked: options?.storageProtectionLocked,
    });
    if (remote.kind === "empty") {
      return currentMeta.dirtyAt && canPush && !isDriveWriteBrakeActive()
        ? { status: "should_push_local", accessToken: token }
        : { status: "in_sync" };
    }

    const headChecksum =
      remote.kind === "encrypted_v1" ? remote.integritySha256 : remote.checksumSha256;
    const sameHead =
      Boolean(currentMeta.lastKnownRemoteFileId) &&
      currentMeta.lastKnownRemoteFileId === remote.metadata.id &&
      currentMeta.lastSyncedRemoteChecksum === headChecksum &&
      currentMeta.lastKnownRemoteModifiedAt === remote.metadata.modifiedTime;

    if (sameHead) {
      if (currentMeta.dirtyAt && canPush && !isDriveWriteBrakeActive()) {
        return { status: "should_push_local", accessToken: token };
      }
      return (remote.previousVersions?.length ?? 0) > 0
        ? { status: "in_sync", previousVersions: remote.previousVersions }
        : { status: "in_sync" };
    }

    const isDemoOrEmpty = isDemoDataActive(currentState) || !hasPersonalVaultData(currentState);
    return {
      status: "remote_newer",
      modifiedTime: remote.metadata.modifiedTime,
      fileId: remote.metadata.id,
      isDeviceDemoOrEmpty: isDemoOrEmpty,
      previousVersions: remote.previousVersions ?? [],
    };
  } catch (error) {
    if (!readDriveAutoSyncEnabled()) return { status: "skipped" };
    if (error instanceof GoogleDriveError && error.code === "UNAUTHORIZED") {
      recordBlackBoxEvent({ code: "KR-DRV-01", module: "drive", severity: "warn" });
      updateDriveSyncMeta({ sessionNeedsRefresh: true });
      return { status: "session_refresh_required" };
    }
    recordBlackBoxEvent({ code: "KR-DRV-02", module: "drive", severity: "warn" });
    return { status: "skipped" };
  }
}
