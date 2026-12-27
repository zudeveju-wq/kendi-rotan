import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { isPersistedStorageUnreadable } from "@/components/dashboard/portfolioStoreStorage";
import { shouldBlockDriveAutoPushForStorageLock } from "@/components/dashboard/storageCorruptionGuard";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { isSameConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import { clearPendingLogicalSubmission } from "@/lib/backup/driveUploadRecovery";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";
import {
  GoogleDriveError,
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
import {
  hasPreservableLocalContent,
  markDriveConflictCopiesResolved,
} from "./driveConflictCopy";
import {
  buildAncestorsAfterUpload,
  computeDriveSyncContentFingerprint,
  isDriveSessionStampValid,
  readRawPersistedAppState,
} from "./driveContinueHelpers";
import {
  executeDriveSmartPullCheck,
  type DriveSmartPullOutcome,
} from "./driveContinuePull";
import { isDriveAutoPushHeldAfterClear } from "./driveClearHold";
import { isLiveStateConsistentWithPersistedRaw } from "./driveStateConsistency";
import { prepareVersionedDriveUpload } from "./driveVersionedWriteHelper";

export {
  buildStateChangeSignature,
  isBrowserOnline,
  recordDriveRestoreSynced,
  type DriveSmartPullOutcome,
};

export function canAutoPushState(state: StoredAppState, options?: { storageProtectionLocked?: boolean }): boolean {
  if (isVersionWriteBlocked()) return false;
  if (shouldBlockDriveAutoPushForStorageLock({ storageProtectionLocked: options?.storageProtectionLocked, isPersistedUnreadable: isPersistedStorageUnreadable() })) {
    return false;
  }
  if (hasPersonalVaultData(state)) return true;
  if (state.holdings.length > 0 || state.cashflows.length > 0) return true;
  if (Object.keys(state.deletedRecords ?? {}).length > 0) return true;
  return hasPreservableLocalContent(state);
}

export interface DriveAutoPushResult {
  pushed: boolean;
  savedAt: string | null;
  needsFollowUpPush?: boolean;
  staleIgnored?: boolean;
  conflictBranches?: DriveVersionSummary[];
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

function pauseForMissingE2eePassphrase(markRemoteE2eeEnabled = true): DriveAutoPushResult {
  const current = readDriveSyncMeta();
  updateDriveSyncMeta({
    dirtyAt: current.dirtyAt ?? new Date().toISOString(),
    ...(markRemoteE2eeEnabled ? { e2eeEnabled: true } : {}),
    e2eeSyncPaused: true,
  });
  return { pushed: false, savedAt: null, pausedReason: "e2ee_passphrase_required" };
}

function checkAutoPushPreconditions(
  state: StoredAppState,
  isStorageLockedNow: () => boolean,
  options: { storageProtectionLocked?: boolean; isStorageProtectionLocked?: () => boolean },
): DriveAutoPushResult | null {
  if (!readDriveAutoSyncEnabled() || !isGoogleDriveConfigured() || isEmbeddedWebView() || isDriveWriteBrakeActive()) {
    return { pushed: false, savedAt: null };
  }
  if (isVersionWriteBlocked()) return { pushed: false, savedAt: null, pausedReason: "version_stale" };
  if (isStorageLockedNow()) return { pushed: false, savedAt: null, pausedReason: "storage_protection_locked" };
  if (isDriveAutoPushHeldAfterClear()) return { pushed: false, savedAt: null };
  if (!canAutoPushState(state, { storageProtectionLocked: options.isStorageProtectionLocked?.() ?? options.storageProtectionLocked })) {
    return { pushed: false, savedAt: null };
  }
  if (!isLiveStateConsistentWithPersistedRaw(state, readRawPersistedAppState())) {
    return { pushed: false, savedAt: null, needsFollowUpPush: true, staleIgnored: true };
  }
  return null;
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
  const isStorageLockedNow = (): boolean =>
    shouldBlockDriveAutoPushForStorageLock({
      storageProtectionLocked:
        options.isStorageProtectionLocked?.() ?? options.storageProtectionLocked,
      isPersistedUnreadable: isPersistedStorageUnreadable(),
    });
  const preBlock = checkAutoPushPreconditions(state, isStorageLockedNow, options);
  if (preBlock) return preBlock;
  const metaBeforePush = readDriveSyncMeta();
  const startedEpoch = metaBeforePush.syncSessionEpoch ?? 0;
  const startedChangeSeq = metaBeforePush.pendingChangeSeq ?? 0;
  const startedAdoptionSeq = getExternalAdoptionSeq();
  const startedConflictChoice = metaBeforePush.pendingConflictResolution ?? null;
  const isStaleSession = (): boolean =>
    !readDriveAutoSyncEnabled() || !isDriveSessionStampValid(startedEpoch);

  if (metaBeforePush.accountSwitchInProgress) {
    return { pushed: false, savedAt: null, pausedReason: "account_uncertain" };
  }
  const trimmedPassphrase = options.passphrase?.trim() ?? "";
  const hasValidPassphrase = trimmedPassphrase.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;
  if ((metaBeforePush.e2eeEnabled || metaBeforePush.pendingEncryptionRequest) && !hasValidPassphrase) {
    return pauseForMissingE2eePassphrase(metaBeforePush.e2eeEnabled === true);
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

    const uploadedSnapshot = JSON.parse(JSON.stringify(state)) as StoredAppState;
    const [prepared, uploadedContentFingerprint] = await Promise.all([
      prepareVersionedDriveUpload({
        accessToken: token,
        state: uploadedSnapshot,
        passphrase: trimmedPassphrase,
        localMeta: {
          ...readDriveSyncMeta(),
          pendingConflictResolution: startedConflictChoice,
        },
        hasLocalData: canAutoPushState(uploadedSnapshot, { storageProtectionLocked: options.storageProtectionLocked }),
        explicitManual: false,
      }),
      computeDriveSyncContentFingerprint(uploadedSnapshot),
    ]);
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
        ...(decision.invalidateConflictResolution ? { pendingConflictResolution: null } : {}),
      });
      return {
        pushed: false,
        savedAt: null,
        ...(prepared.remoteState.kind === "conflict_branches"
          ? { conflictBranches: prepared.remoteState.heads }
          : {}),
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
      writeGate: { startedEpoch, intent: "auto" },
      expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime,
      pregeneratedFileId: prepared.pregeneratedFileId,
      parentFileId: prepared.parentFileId,
      parentChecksumSha256: prepared.parentChecksumSha256,
      closedBranches: prepared.closedBranches,
      fileName: prepared.fileName,
      beforePostCheck: () => {
        const metaNow = readDriveSyncMeta();
        if (isStaleSession() || metaNow.accountSwitchInProgress || isDriveWriteBrakeActive()) {
          throw new Error("Google Drive oturumu değiştiği için yükleme durduruldu.");
        }
        if (isStorageLockedNow() || getExternalAdoptionSeq() !== startedAdoptionSeq) {
          throw new Error("Yerel depo durumu değiştiği için yükleme durduruldu.");
        }
        if (!isSameConflictResolutionChoice(metaNow.pendingConflictResolution ?? null, startedConflictChoice)) {
          throw new Error("Çakışma çözümü seçimi gönderim sırasında değiştiği için yükleme durduruldu.");
        }
      },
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
    const nextAncestors = buildAncestorsAfterUpload(
      prepared.parentFileId,
      prepared.parentChecksumSha256,
      latestMeta.lastKnownAncestors,
      prepared.closedBranches,
    );
    const choiceStillCurrent = isSameConflictResolutionChoice(
      latestMeta.pendingConflictResolution ?? null,
      startedConflictChoice,
    );
    if (choiceStillCurrent) {
      markDriveConflictCopiesResolved();
    }
    writeLastDriveBackupAt(savedAt);
    updateDriveSyncMeta({
      dirtyAt: hasNewerLocalMutation ? (latestMeta.dirtyAt ?? new Date().toISOString()) : null,
      lastAutoSyncAt: savedAt,
      lastKnownRemoteFileId: meta.id,
      lastKnownRemoteModifiedAt: savedAt,
      lastSyncedRemoteChecksum: syncedChecksum,
      lastSyncedContentFingerprint: uploadedContentFingerprint,
      lastKnownAncestors: nextAncestors,
      clearedLocalDataAt: null,
      lastSyncErrorAt: null,
      accountSwitchInProgress: false,
      sessionNeedsRefresh: false,
      hasRemoteConflict: false,
      ...(choiceStillCurrent ? { pendingConflictResolution: null } : {}),
      e2eeEnabled: prepared.mode === "encrypted_v1",
      e2eeSyncPaused: false,
      ...(prepared.mode === "encrypted_v1" ? { pendingEncryptionRequest: false } : {}),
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

export async function runDriveSmartPullCheck(
  currentState: StoredAppState,
  options?: { storageProtectionLocked?: boolean; hasOpenUi?: boolean; passphrase?: string },
): Promise<DriveSmartPullOutcome> {
  const canPush = canAutoPushState(currentState, {
    storageProtectionLocked: options?.storageProtectionLocked,
  });
  return executeDriveSmartPullCheck(currentState, canPush, options);
}
