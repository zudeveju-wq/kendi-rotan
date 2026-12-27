import type { MutableRefObject } from "react";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { BackupEnvelope } from "@/lib/backup/backupEnvelope";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { writeLastDriveBackupAt } from "./backupUiHelpers";
import { buildStateChangeSignature } from "./driveAutoSyncHelpers";
import {
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  writeDriveSyncMetaVerified,
  type DriveSyncAncestorRef,
} from "./driveAutoSyncState";
import { readRawPersistedAppState } from "./driveContinueHelpers";
import type { DriveSmartPullOutcome } from "./driveContinuePull";
import { applyGuardedDriveRestore } from "./driveRestoreGate";
import { markDriveStartupPromptOpen } from "./driveStartupGateSignal";
import type { NewerRemoteDriveBackup } from "./useDriveAutoSync";

export interface DriveRestoreOptions {
  expectedRaw?: string | null;
  requireSameTabBaseline?: boolean;
  skipEmergencySnapshot?: boolean;
  preserveAutoLoadUndo?: boolean;
}

export interface DriveContinuePrompt {
  remoteFileId: string;
  remoteModifiedTime: string;
  remoteChecksum: string;
  remoteExportedAt: string;
  remoteMode: "standard_plain" | "encrypted_v1";
  remoteHasEncryptedHistory: boolean;
  remoteAncestors: DriveSyncAncestorRef[];
  remoteEnvelope?: BackupEnvelope | null;
  localUpdatedAt: string | null;
  capturedEpoch: number;
  capturedChangeSeq: number;
  capturedAdoptionSeq: number;
  capturedExpectedRaw: string | null;
  capturedContentFingerprint?: string | null;
}

export interface AutoLoadedUndoRecord {
  previousState: StoredAppState;
  loadedRaw: string | null;
  loadedHead: {
    fileId: string;
    modifiedTime: string;
    checksum: string;
    hasEncryptedHistory: boolean;
    ancestors: DriveSyncAncestorRef[];
  };
  loadedAt: string;
}

export type AutoLoadApplyResult =
  | { status: "applied"; undoRecord: AutoLoadedUndoRecord | null; metaVerified: boolean }
  | { status: "aborted_stale"; shouldRecheck: boolean }
  | { status: "aborted_same_head" }
  | {
      status: "failed_write";
      concurrentChange: boolean;
      copyFailureReason?: "storage_error" | "limit_reached";
      errorMessage?: string;
    };

function checkAutoLoadPreconditions(
  outcome: Extract<DriveSmartPullOutcome, { status: "auto_load" }>,
  storageProtectionLocked: boolean,
  hasOpenUi: boolean,
): AutoLoadApplyResult | null {
  if (!readDriveAutoSyncEnabled() || storageProtectionLocked || isVersionWriteBlocked() || hasOpenUi) {
    return { status: "aborted_stale", shouldRecheck: hasOpenUi };
  }
  const latestMeta = readDriveSyncMeta();
  if (
    latestMeta.lastKnownRemoteFileId === outcome.remoteFileId &&
    latestMeta.lastSyncedRemoteChecksum === outcome.remoteChecksum &&
    latestMeta.lastKnownRemoteModifiedAt === outcome.remoteModifiedTime
  ) {
    return { status: "aborted_same_head" };
  }
  const baselineChanged =
    (outcome.startedBaselineFileId !== undefined &&
      latestMeta.lastKnownRemoteFileId !== outcome.startedBaselineFileId) ||
    (outcome.startedBaselineChecksum !== undefined &&
      latestMeta.lastSyncedRemoteChecksum !== outcome.startedBaselineChecksum);
  if (
    (latestMeta.syncSessionEpoch ?? 0) !== outcome.startedEpoch ||
    (latestMeta.pendingChangeSeq ?? 0) !== outcome.startedChangeSeq ||
    getExternalAdoptionSeq() !== outcome.startedAdoptionSeq ||
    baselineChanged ||
    readRawPersistedAppState() !== outcome.expectedRaw
  ) {
    return { status: "aborted_stale", shouldRecheck: true };
  }
  return null;
}

/**
 * A / H senaryosu: kosullu yazma (expectedRaw) + F/G/J/Q son dakika denetimi +
 * once veri sonra meta tek kayitta yazimi ve geri okuma dogrulamasi (U).
 */
export function applyAutoLoadOutcome(params: {
  outcome: Extract<DriveSmartPullOutcome, { status: "auto_load" }>;
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<
    (nextState: Partial<StoredAppState>, options?: DriveRestoreOptions) => boolean | void
  >;
  lastSignatureRef: MutableRefObject<string | null>;
  storageProtectionLocked: boolean;
  hasOpenUi: boolean;
}): AutoLoadApplyResult {
  const { outcome, stateRef, onRestoreRef, lastSignatureRef, storageProtectionLocked, hasOpenUi } = params;
  const blocked = checkAutoLoadPreconditions(outcome, storageProtectionLocked, hasOpenUi);
  if (blocked) return blocked;

  const previousStateSnapshot = JSON.parse(JSON.stringify(stateRef.current)) as StoredAppState;
  const nextSignature = buildStateChangeSignature({
    ...stateRef.current,
    ...outcome.envelope.payload,
  });
  const restoreRes = applyGuardedDriveRestore({
    currentState: stateRef.current,
    nextState: outcome.envelope.payload,
    onRestoreRef,
    restoreOptions: {
      expectedRaw: outcome.expectedRaw,
      skipEmergencySnapshot: true,
      preserveAutoLoadUndo: true,
    },
    loadedStateKind: "drive",
  });
  if (!restoreRes.ok) {
    const concurrentChange =
      restoreRes.reason === "restore_failed" &&
      readRawPersistedAppState() !== outcome.expectedRaw;
    return {
      status: "failed_write",
      concurrentChange,
      ...(restoreRes.reason === "copy_failed"
        ? {
            copyFailureReason: restoreRes.copyFailureReason,
            errorMessage: restoreRes.message,
          }
        : {}),
    };
  }

  lastSignatureRef.current = nextSignature;
  writeLastDriveBackupAt(outcome.remoteModifiedTime);
  const { verified } = writeDriveSyncMetaVerified({
    dirtyAt: null,
    localUpdatedAt: outcome.remoteModifiedTime,
    lastAutoSyncAt: outcome.remoteModifiedTime,
    lastKnownRemoteFileId: outcome.remoteFileId,
    lastKnownRemoteModifiedAt: outcome.remoteModifiedTime,
    lastSyncedRemoteChecksum: outcome.remoteChecksum,
    lastSyncedContentFingerprint: outcome.remoteContentFingerprint,
    lastKnownAncestors: outcome.remoteAncestors,
    clearedLocalDataAt: null,
    lastSyncErrorAt: null,
    accountSwitchInProgress: false,
    hasRemoteConflict: false,
    pendingConflictResolution: null,
    sessionNeedsRefresh: false,
    ...(outcome.hasEncryptedHistory ? { e2eeEnabled: true, e2eeSyncPaused: false } : {}),
  });

  const undoRecord: AutoLoadedUndoRecord | null = outcome.isNewDeviceEmpty
    ? null
    : {
        previousState: previousStateSnapshot,
        loadedRaw: readRawPersistedAppState(),
        loadedHead: {
          fileId: outcome.remoteFileId,
          modifiedTime: outcome.remoteModifiedTime,
          checksum: outcome.remoteChecksum,
          hasEncryptedHistory: outcome.hasEncryptedHistory,
          ancestors: outcome.remoteAncestors,
        },
        loadedAt: new Date().toISOString(),
      };
  return { status: "applied", undoRecord, metaVerified: verified };
}

export interface PullDispatchResult {
  shouldPushToken: string | null;
  shouldRecheck: boolean;
  keepPromptOpen: boolean;
  promptClosed: boolean;
  keepDeferred: boolean;
  autoLoaded: boolean;
  copyFailureReason?: "storage_error" | "limit_reached";
  copyFailureMessage?: string;
}

export function createEmptyPullDispatchResult(): PullDispatchResult {
  return {
    shouldPushToken: null,
    shouldRecheck: false,
    keepPromptOpen: false,
    promptClosed: false,
    keepDeferred: false,
    autoLoaded: false,
  };
}

export function dispatchSmartPullOutcome(params: {
  outcome: DriveSmartPullOutcome;
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<
    (nextState: Partial<StoredAppState>, options?: DriveRestoreOptions) => boolean | void
  >;
  lastSignatureRef: MutableRefObject<string | null>;
  dismissedRemoteTimeRef: MutableRefObject<string | null>;
  deferredPullPendingRef: MutableRefObject<boolean>;
  storageProtectionLocked: boolean;
  hasOpenUi: boolean;
  setNewerRemoteBackup: (v: NewerRemoteDriveBackup | null) => void;
  setConflictBranches: (v: DriveVersionSummary[]) => void;
  setPreviousVersions: (v: DriveVersionSummary[]) => void;
  setPendingContinuePrompt: (v: DriveContinuePrompt | null) => void;
  registerAutoLoadedUndo: (v: AutoLoadedUndoRecord | null) => void;
}): PullDispatchResult {
  const res: PullDispatchResult = {
    shouldPushToken: null,
    shouldRecheck: false,
    keepPromptOpen: false,
    promptClosed: false,
    keepDeferred: false,
    autoLoaded: false,
  };
  const { outcome } = params;
  if (outcome.status === "recheck") {
    res.shouldRecheck = true;
    return res;
  }
  if (outcome.status === "conflict_branches") {
    params.setNewerRemoteBackup(null);
    params.setPendingContinuePrompt(null);
    params.setConflictBranches(outcome.branches);
    res.promptClosed = true;
    return res;
  }
  if (outcome.status === "deferred") {
    params.deferredPullPendingRef.current = true;
    res.keepDeferred = true;
    return res;
  }
  if (outcome.status === "auto_load") {
    params.setConflictBranches([]);
    params.setPreviousVersions(outcome.previousVersions);
    const applied = applyAutoLoadOutcome({
      outcome,
      stateRef: params.stateRef,
      onRestoreRef: params.onRestoreRef,
      lastSignatureRef: params.lastSignatureRef,
      storageProtectionLocked: params.storageProtectionLocked,
      hasOpenUi: params.hasOpenUi,
    });
    if (applied.status === "applied") {
      params.setNewerRemoteBackup(null);
      params.setPendingContinuePrompt(null);
      params.registerAutoLoadedUndo(applied.undoRecord);
      res.promptClosed = true;
      res.autoLoaded = true;
    } else if (applied.status === "aborted_stale" && applied.shouldRecheck) {
      if (params.hasOpenUi) {
        params.deferredPullPendingRef.current = true;
        res.keepDeferred = true;
      } else {
        res.shouldRecheck = true;
      }
    } else if (applied.status === "failed_write") {
      if (applied.concurrentChange) {
        res.shouldRecheck = true;
      } else if (applied.copyFailureReason && applied.errorMessage) {
        res.copyFailureReason = applied.copyFailureReason;
        res.copyFailureMessage = applied.errorMessage;
      }
    }
    return res;
  }
  if (outcome.status === "ask_conflict") {
    params.setConflictBranches([]);
    params.setNewerRemoteBackup(null);
    params.setPreviousVersions(outcome.previousVersions);
    params.setPendingContinuePrompt({
      remoteFileId: outcome.remoteFileId,
      remoteModifiedTime: outcome.remoteModifiedTime,
      remoteChecksum: outcome.remoteChecksum,
      remoteExportedAt: outcome.remoteExportedAt,
      remoteMode: outcome.remoteMode,
      remoteHasEncryptedHistory: outcome.remoteHasEncryptedHistory,
      remoteAncestors: outcome.remoteAncestors,
      remoteEnvelope: outcome.remoteEnvelope ?? null,
      localUpdatedAt: outcome.localUpdatedAt,
      capturedEpoch: outcome.startedEpoch,
      capturedChangeSeq: outcome.startedChangeSeq,
      capturedAdoptionSeq: outcome.startedAdoptionSeq,
      capturedExpectedRaw: outcome.expectedRaw,
      capturedContentFingerprint: outcome.localContentFingerprint,
    });
    res.keepPromptOpen = true;
    markDriveStartupPromptOpen();
    return res;
  }
  if (outcome.status === "remote_newer") {
    params.setConflictBranches([]);
    params.setPendingContinuePrompt(null);
    params.setPreviousVersions(outcome.previousVersions);
    res.promptClosed = true;
    if (params.dismissedRemoteTimeRef.current !== outcome.modifiedTime) {
      params.setNewerRemoteBackup({
        modifiedTime: outcome.modifiedTime,
        isDeviceDemoOrEmpty: outcome.isDeviceDemoOrEmpty,
        hasPendingLocalChanges: outcome.hasPendingLocalChanges,
        previousVersions: outcome.previousVersions,
      });
    }
    return res;
  }
  if (outcome.status === "should_push_local") {
    params.setNewerRemoteBackup(null);
    params.setPendingContinuePrompt(null);
    params.setConflictBranches([]);
    res.promptClosed = true;
    res.shouldPushToken = outcome.accessToken;
    return res;
  }
  if (outcome.status === "in_sync") {
    params.setNewerRemoteBackup(null);
    params.setPendingContinuePrompt(null);
    params.setConflictBranches([]);
    res.promptClosed = true;
    if (outcome.previousVersions) params.setPreviousVersions(outcome.previousVersions);
  }
  return res;
}
