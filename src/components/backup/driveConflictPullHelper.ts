import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import type { RemoteDriveInspection } from "@/lib/backup/driveBackupModePolicy";
import { doesConflictChoiceMatchHeads } from "@/lib/backup/driveConflictResolutionPolicy";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";
import {
  GoogleDriveError,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
} from "@/lib/backup/googleDriveBackup";
import { isBrowserOnline } from "./driveAutoSyncHelpers";
import {
  isDriveWriteBrakeActive,
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";
import type { DriveContinueDecision } from "./driveContinueDecision";
import { isDriveSessionStampValid } from "./driveContinueHelpers";
import type { DriveSmartPullOutcome } from "./driveContinuePull";

export function handlePullError(error: unknown, startedEpoch: number): DriveSmartPullOutcome {
  if (!readDriveAutoSyncEnabled() || !isDriveSessionStampValid(startedEpoch)) {
    return { status: "skipped" };
  }
  if (error instanceof GoogleDriveError && error.code === "UNAUTHORIZED") {
    recordBlackBoxEvent({ code: "KR-DRV-01", module: "drive", severity: "warn" });
    updateDriveSyncMeta({ sessionNeedsRefresh: true });
    return { status: "session_refresh_required" };
  }
  recordBlackBoxEvent({ code: "KR-DRV-02", module: "drive", severity: "warn" });
  return { status: "skipped" };
}

export function isRetryableDecision(reason: DriveContinueDecision["reason"]): boolean {
  return reason === "stale_remote_list" || reason === "unrelated_remote";
}

export function canRunPullPreconditions(): boolean {
  return (
    readDriveAutoSyncEnabled() &&
    isGoogleDriveConfigured() &&
    !isEmbeddedWebView() &&
    isBrowserOnline()
  );
}

export function resolveConflictBranchesPullOutcome(params: {
  remote: Extract<RemoteDriveInspection, { kind: "conflict_branches" }>;
  token: string;
  canPushNow: boolean;
  storageProtectionLocked: boolean;
  passphrase: string;
  startedEpoch: number;
}): DriveSmartPullOutcome {
  const { remote, token, canPushNow, storageProtectionLocked, passphrase, startedEpoch } = params;
  const meta = readDriveSyncMeta();
  const choice = meta.pendingConflictResolution;
  if (choice) {
    const match = doesConflictChoiceMatchHeads(choice, remote.heads, startedEpoch);
    if (match.matched && meta.dirtyAt !== null) {
      const hasEncrypted =
        remote.hasEncryptedHistory ||
        remote.heads.some((h) => h.mode === "encrypted_v1") ||
        meta.e2eeEnabled === true;
      if (hasEncrypted && passphrase.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) {
        updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: true, hasRemoteConflict: false });
        return { status: "passphrase_required" };
      }
      if (
        canPushNow &&
        !isDriveWriteBrakeActive() &&
        !storageProtectionLocked &&
        !isVersionWriteBlocked()
      ) {
        updateDriveSyncMeta({
          sessionNeedsRefresh: false,
          accountSwitchInProgress: false,
          lastSyncErrorAt: null,
          hasRemoteConflict: false,
        });
        return { status: "should_push_local", accessToken: token };
      }
      return { status: "skipped" };
    }
    if (!match.matched) {
      updateDriveSyncMeta({ pendingConflictResolution: null, hasRemoteConflict: true });
      return {
        status: "conflict_branches",
        branches: remote.heads,
        hasEncryptedHistory: remote.hasEncryptedHistory,
      };
    }
  }
  updateDriveSyncMeta({ hasRemoteConflict: true });
  return {
    status: "conflict_branches",
    branches: remote.heads,
    hasEncryptedHistory: remote.hasEncryptedHistory,
  };
}
