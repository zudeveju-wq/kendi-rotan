"use client";

import { useEffect, type MutableRefObject } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { buildStateChangeSignature, canAutoPushState, recordDriveRestoreSynced } from "./driveAutoSyncEngine";
import {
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
  remoteFileId?: string | null;
  remoteModifiedTime?: string | null;
  checksumSha256?: string | null;
  syncedContentFingerprint?: string | null;
  knownAncestors?: DriveSyncAncestorRef[];
  startedEpoch?: number;
  startedChangeSeq?: number;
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
    });
    return true;
  }
  updateDriveSyncMeta(buildManualUploadMetaPatch(savedAt, opts, currentMeta));
  return true;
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
      if (meta.dirtyAt && canAutoPushState(stateRef.current, { storageProtectionLocked: locked })) {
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
