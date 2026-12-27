"use client";

import { useEffect, type MutableRefObject } from "react";
import { subscribeOpenUiGuard } from "@/components/ui/openUiGuardSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPreservableLocalContent } from "./driveConflictCopy";
import {
  buildConflictResolutionChoice,
  selectDeviceConflictKeepHead,
  type DriveConflictResolutionChoice,
} from "@/lib/backup/driveConflictResolutionPolicy";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { buildStateChangeSignature, canAutoPushState, recordDriveRestoreSynced } from "./driveAutoSyncEngine";
import { isDriveAutoPushHeldAfterClear } from "./driveClearHold";
import {
  DRIVE_AUTO_SYNC_ENABLED_KEY,
  DRIVE_DISCONNECTED_FLAG_KEY,
  DRIVE_SYNC_META_EVENT,
  DRIVE_SYNC_META_STORAGE_KEY,
  enableDriveAutoSyncOnFirstConnect,
  markLocalDataUpdatedAt,
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  type DriveSyncAncestorRef,
} from "./driveAutoSyncState";

export interface ManualSyncCompleteOptions {
  clearDirty?: boolean;
  isRestore?: boolean;
  isHistoricalRollback?: boolean;
  keepConflictFlag?: boolean;
  preserveEncryptedMode?: boolean;
  pendingConflictResolution?: DriveConflictResolutionChoice | null;
  remoteFileId?: string | null;
  remoteModifiedTime?: string | null;
  checksumSha256?: string | null;
  syncedContentFingerprint?: string | null;
  knownAncestors?: DriveSyncAncestorRef[];
  startedEpoch?: number;
  startedChangeSeq?: number;
  preservePendingConflictResolution?: boolean;
}

function buildManualUploadMetaPatch(
  savedAt: string,
  opts: ManualSyncCompleteOptions | undefined,
  currentMeta: ReturnType<typeof readDriveSyncMeta>,
) {
  const hasNewerLocalMutation =
    opts?.startedChangeSeq !== undefined &&
    (currentMeta.pendingChangeSeq ?? 0) > opts.startedChangeSeq;
  const dirtyPatch =
    opts?.clearDirty !== false && !hasNewerLocalMutation
      ? { dirtyAt: null }
      : hasNewerLocalMutation
        ? { dirtyAt: currentMeta.dirtyAt ?? new Date().toISOString() }
        : {};
  return {
    ...dirtyPatch,
    lastAutoSyncAt: savedAt,
    ...(opts?.remoteFileId ? { lastKnownRemoteFileId: opts.remoteFileId } : {}),
    lastKnownRemoteModifiedAt: savedAt,
    ...(opts?.checksumSha256 ? { lastSyncedRemoteChecksum: opts.checksumSha256 } : {}),
    ...(opts?.syncedContentFingerprint !== undefined
      ? { lastSyncedContentFingerprint: opts.syncedContentFingerprint }
      : {}),
    ...(opts?.knownAncestors !== undefined ? { lastKnownAncestors: opts.knownAncestors } : {}),
    clearedLocalDataAt: null,
    lastSyncErrorAt: null,
    hasRemoteConflict: false,
    ...(opts?.preservePendingConflictResolution ? {} : { pendingConflictResolution: null }),
    sessionNeedsRefresh: false,
  };
}

/**
 * Manuel yedekleme/geri yukleme sonrasinda gecikmis veya eski oturum yanitlarini
 * ayiklayarak driveSyncMeta kaydini guvenle gunceller.
 */
export function applyManualDriveSyncComplete(
  savedAt: string,
  opts: ManualSyncCompleteOptions | undefined,
  cancelPendingPush: () => void,
): boolean {
  const currentMeta = readDriveSyncMeta();
  if (opts?.startedEpoch !== undefined && (currentMeta.syncSessionEpoch ?? 0) !== opts.startedEpoch) {
    return false;
  }
  cancelPendingPush();
  enableDriveAutoSyncOnFirstConnect();
  if (opts?.isRestore) {
    recordDriveRestoreSynced({
      exportedAt: savedAt,
      remoteFileId: opts.remoteFileId,
      remoteModifiedTime: opts.remoteModifiedTime ?? savedAt,
      checksumSha256: opts.checksumSha256,
      syncedContentFingerprint: opts.syncedContentFingerprint,
      knownAncestors: opts.knownAncestors,
      isHistoricalRollback: opts.isHistoricalRollback,
      keepConflictFlag: opts.keepConflictFlag,
      preserveEncryptedMode: opts.preserveEncryptedMode,
      pendingConflictResolution: opts.pendingConflictResolution ?? null,
    });
    return true;
  }
  updateDriveSyncMeta(buildManualUploadMetaPatch(savedAt, opts, currentMeta));
  return true;
}

export function applyDeviceConflictBranchChoice(params: {
  state: StoredAppState;
  headsSnapshot: DriveVersionSummary[];
  setConflictBranches: (v: DriveVersionSummary[]) => void;
  scheduleDebouncedPush: () => void;
}): boolean {
  if (!hasPreservableLocalContent(params.state) || params.headsSnapshot.length < 2) return false;
  const meta = readDriveSyncMeta();
  const keepHead = selectDeviceConflictKeepHead(
    params.headsSnapshot,
    meta.lastKnownRemoteFileId,
    meta.lastSyncedRemoteChecksum,
  );
  if (!keepHead) return false;
  const choice = buildConflictResolutionChoice({
    keepFileId: keepHead.id,
    heads: params.headsSnapshot,
    sessionEpoch: meta.syncSessionEpoch ?? 0,
  });
  if (!choice) return false;
  const hasEncrypted = params.headsSnapshot.some((h) => h.mode === "encrypted_v1");
  updateDriveSyncMeta({
    dirtyAt: meta.dirtyAt ?? new Date().toISOString(),
    hasRemoteConflict: false,
    pendingConflictResolution: choice,
    ...(hasEncrypted ? { e2eeEnabled: true } : {}),
  });
  params.setConflictBranches([]);
  if (readDriveAutoSyncEnabled()) params.scheduleDebouncedPush();
  return true;
}

export function subscribeAutoSyncStorageEvents(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onCrossTabStorage = (event: StorageEvent) => {
    const k = event.key;
    if (
      k === null ||
      k === DRIVE_AUTO_SYNC_ENABLED_KEY ||
      k === DRIVE_DISCONNECTED_FLAG_KEY ||
      k === DRIVE_SYNC_META_STORAGE_KEY
    ) {
      onChange();
    }
  };
  window.addEventListener(DRIVE_SYNC_META_EVENT, onChange);
  window.addEventListener("storage", onCrossTabStorage);
  return () => {
    window.removeEventListener(DRIVE_SYNC_META_EVENT, onChange);
    window.removeEventListener("storage", onCrossTabStorage);
  };
}

export function useDeferredPullResume(params: {
  isAnyOpenUiNow: () => boolean;
  deferredPullPendingRef: MutableRefObject<boolean>;
  hasOpenUi: boolean;
  hasPendingRemotePreview: boolean;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
}): void {
  const { isAnyOpenUiNow, deferredPullPendingRef, hasOpenUi, hasPendingRemotePreview, triggerSmartPullCheck } = params;
  useEffect(() => {
    const maybeResumeDeferred = () => {
      if (!isAnyOpenUiNow() && deferredPullPendingRef.current) {
        deferredPullPendingRef.current = false;
        void triggerSmartPullCheck(true);
      }
    };
    maybeResumeDeferred();
    return subscribeOpenUiGuard((open) => {
      if (!open) maybeResumeDeferred();
    });
  }, [deferredPullPendingRef, hasOpenUi, hasPendingRemotePreview, isAnyOpenUiNow, triggerSmartPullCheck]);
}

export interface UseDriveAutoSyncLifecycleParams {
  active: boolean;
  hydrated: boolean;
  state: StoredAppState;
  stateRef: MutableRefObject<StoredAppState>;
  userMutationSeq?: number;
  storageProtectionLocked?: boolean;
  storageProtectionLockedRef?: MutableRefObject<boolean>;
  lastHandledMutationSeqRef: MutableRefObject<number | undefined>;
  lastSignatureRef: MutableRefObject<string | null>;
  initialPullDoneRef: MutableRefObject<boolean>;
  scheduleDebouncedPush: () => void;
  flushPendingPushNow: (accessTokenOverride?: string) => Promise<boolean>;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
}

export function useDriveAutoSyncLifecycle({
  active,
  hydrated,
  state,
  stateRef,
  userMutationSeq,
  storageProtectionLocked,
  storageProtectionLockedRef,
  lastHandledMutationSeqRef,
  lastSignatureRef,
  initialPullDoneRef,
  scheduleDebouncedPush,
  flushPendingPushNow,
  triggerSmartPullCheck,
}: UseDriveAutoSyncLifecycleParams): void {
  useEffect(() => {
    if (!active || !hydrated) return;
    if (userMutationSeq !== undefined) {
      if (lastHandledMutationSeqRef.current === undefined) {
        lastHandledMutationSeqRef.current = userMutationSeq;
        return;
      }
      if (userMutationSeq <= lastHandledMutationSeqRef.current) return;
      lastHandledMutationSeqRef.current = userMutationSeq;
      if (canAutoPushState(state, { storageProtectionLocked })) {
        markLocalDataUpdatedAt(new Date().toISOString(), {
          markDriveDirty: readDriveAutoSyncEnabled(),
        });
        if (readDriveAutoSyncEnabled()) {
          scheduleDebouncedPush();
        }
      }
      return;
    }

    const sig = buildStateChangeSignature(state);
    if (lastSignatureRef.current === null) {
      lastSignatureRef.current = sig;
      return;
    }
    if (sig === lastSignatureRef.current) return;
    lastSignatureRef.current = sig;
    if (canAutoPushState(state, { storageProtectionLocked })) {
      markLocalDataUpdatedAt(new Date().toISOString(), {
        markDriveDirty: readDriveAutoSyncEnabled(),
      });
      if (readDriveAutoSyncEnabled()) scheduleDebouncedPush();
    }
  }, [active, hydrated, lastHandledMutationSeqRef, lastSignatureRef, scheduleDebouncedPush, state, storageProtectionLocked, userMutationSeq]);

  useEffect(() => {
    if (!active || !hydrated || typeof window === "undefined") return;
    if (!initialPullDoneRef.current) {
      initialPullDoneRef.current = true;
      if (readDriveAutoSyncEnabled()) void triggerSmartPullCheck(true);
    }
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        if (readDriveAutoSyncEnabled()) void triggerSmartPullCheck(false);
      }
    };
    const onOnline = () => {
      if (!readDriveAutoSyncEnabled()) return;
      const meta = readDriveSyncMeta();
      const locked = storageProtectionLockedRef?.current ?? storageProtectionLocked;
      if (isDriveAutoPushHeldAfterClear(meta)) {
        void triggerSmartPullCheck(true);
      } else if (meta.dirtyAt && canAutoPushState(stateRef.current, { storageProtectionLocked: locked })) {
        void flushPendingPushNow();
      } else {
        void triggerSmartPullCheck(false);
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    window.addEventListener("online", onOnline);
    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      window.removeEventListener("online", onOnline);
    };
  }, [active, flushPendingPushNow, hydrated, initialPullDoneRef, stateRef, storageProtectionLocked, storageProtectionLockedRef, triggerSmartPullCheck]);
}
