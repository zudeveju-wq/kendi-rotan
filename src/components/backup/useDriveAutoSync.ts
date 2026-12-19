"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  authorizeGoogleDrive,
  downloadBackupFromDrive,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveBackup";
import {
  formatBackupErrorMessage,
  savePendingDriveIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import {
  buildStateChangeSignature,
  canAutoPushState,
  recordDriveRestoreSynced,
  runDriveAutoPush,
  runDriveSmartPullCheck,
} from "./driveAutoSyncEngine";
import {
  DEFAULT_DRIVE_SYNC_META,
  DRIVE_AUTO_PUSH_DEBOUNCE_MS,
  DRIVE_PULL_THROTTLE_MS,
  DRIVE_SYNC_META_EVENT,
  clearDriveDisconnectedFlag,
  enableDriveAutoSyncOnFirstConnect,
  getDriveWriteBrakeRemainingMs,
  isDriveWriteBrakeActive,
  isLocalDataNewerThanBackup,
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
  type DriveSyncMeta,
} from "./driveAutoSyncState";
import { getUnlockedDriveSessionPassphrase } from "./driveSessionMemory";
import {
  applyManualDriveSyncComplete,
  useDriveAutoSyncLifecycle,
  type ManualSyncCompleteOptions,
} from "./useDriveAutoSyncLifecycle";

export interface NewerRemoteDriveBackup {
  modifiedTime: string;
  isDeviceDemoOrEmpty: boolean;
}

export interface UseDriveAutoSyncOptions {
  state: StoredAppState;
  hydrated: boolean;
  userMutationSeq?: number;
  storageProtectionLocked?: boolean;
  onRestoreState: (nextState: Partial<StoredAppState>) => boolean | void;
  debounceMs?: number;
  pullThrottleMs?: number;
  active?: boolean;
}

export interface DriveAutoSyncController {
  autoSyncEnabled: boolean;
  syncMeta: DriveSyncMeta;
  isAutoSyncing: boolean;
  newerRemoteBackup: NewerRemoteDriveBackup | null;
  conflictBranches?: DriveVersionSummary[];
  previousVersions?: DriveVersionSummary[];
  pendingRemotePreview: PendingRestorePreview | null;
  remoteActionBusy: boolean;
  remoteActionError: string | null;
  toggleAutoSync: (enabled: boolean) => void;
  refreshDriveSession: () => Promise<void>;
  dismissNewerRemoteBackup: () => void;
  loadNewerRemoteBackup: () => Promise<void>;
  confirmRemotePreview: () => void;
  cancelRemotePreview: () => void;
  notifyManualSyncComplete: (
    savedAt: string,
    options?: ManualSyncCompleteOptions,
  ) => void;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
  flushPendingPushNow: (accessTokenOverride?: string) => Promise<boolean>;
  cancelPendingPush?: () => void;
}

export function useDriveAutoSync(options: UseDriveAutoSyncOptions): DriveAutoSyncController {
  const {
    state, hydrated, userMutationSeq, storageProtectionLocked = false, onRestoreState,
    debounceMs = DRIVE_AUTO_PUSH_DEBOUNCE_MS,
    pullThrottleMs = DRIVE_PULL_THROTTLE_MS,
    active = true,
  } = options;
  const { showToast } = useActionToast();

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(false);
  const [syncMeta, setSyncMeta] = useState<DriveSyncMeta>(() => ({ ...DEFAULT_DRIVE_SYNC_META }));
  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const [newerRemoteBackup, setNewerRemoteBackup] = useState<NewerRemoteDriveBackup | null>(null);
  const [conflictBranches, setConflictBranches] = useState<DriveVersionSummary[]>([]);
  const [previousVersions, setPreviousVersions] = useState<DriveVersionSummary[]>([]);
  const [pendingRemotePreview, setPendingRemotePreview] = useState<PendingRestorePreview | null>(null);
  const [remoteActionBusy, setRemoteActionBusy] = useState(false);
  const [remoteActionError, setRemoteActionError] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const storageProtectionLockedRef = useRef(storageProtectionLocked);
  storageProtectionLockedRef.current = storageProtectionLocked;
  const onRestoreRef = useRef(onRestoreState);
  onRestoreRef.current = onRestoreState;
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const pendingFollowUpPushRef = useRef(false);
  const consecutiveFollowUpCountRef = useRef(0);
  const lastPullAtRef = useRef(0);
  const initialPullDoneRef = useRef(false);
  const dismissedRemoteTimeRef = useRef<string | null>(null);
  const lastHandledMutationSeqRef = useRef<number | undefined>(userMutationSeq);
  const lastSignatureRef = useRef<string | null>(null);

  const cancelPendingPush = useCallback(() => {
    if (pushTimerRef.current !== null) {
      clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
  }, []);

  const syncFromStorage = useCallback(() => {
    const enabled = readDriveAutoSyncEnabled();
    setAutoSyncEnabled(enabled);
    if (!enabled) { cancelPendingPush(); setNewerRemoteBackup(null); }
    setSyncMeta(readDriveSyncMeta());
  }, [cancelPendingPush]);

  useEffect(() => {
    syncFromStorage();
    if (typeof window === "undefined") return;
    window.addEventListener(DRIVE_SYNC_META_EVENT, syncFromStorage);
    return () => {
      window.removeEventListener(DRIVE_SYNC_META_EVENT, syncFromStorage);
      cancelPendingPush();
    };
  }, [cancelPendingPush, syncFromStorage]);

  const flushPendingPushNow = useCallback(async (accessTokenOverride?: string): Promise<boolean> => {
    if (!active || (!accessTokenOverride && isDriveWriteBrakeActive())) return false;
    if (inFlightRef.current) {
      pendingFollowUpPushRef.current = true;
      return false;
    }
    inFlightRef.current = true;
    setIsAutoSyncing(true);
    let shouldScheduleFollowUp = false;
    try {
      const sessionPassphrase = getUnlockedDriveSessionPassphrase() ?? undefined;
      const result = await runDriveAutoPush(stateRef.current, accessTokenOverride, {
        passphrase: sessionPassphrase, storageProtectionLocked: storageProtectionLockedRef.current,
        isStorageProtectionLocked: () => storageProtectionLockedRef.current,
      });
      if (result.pushed) {
        setNewerRemoteBackup(null);
        setConflictBranches([]);
        if (!result.needsFollowUpPush) consecutiveFollowUpCountRef.current = 0;
      }
      if (result.needsFollowUpPush && !result.pausedReason) {
        shouldScheduleFollowUp = true;
      }
      if (result.pausedReason || !result.pushed) {
        pendingFollowUpPushRef.current = false;
      }
      return result.pushed;
    } finally {
      inFlightRef.current = false;
      setIsAutoSyncing(false);
      const followUpRequested = pendingFollowUpPushRef.current || shouldScheduleFollowUp;
      pendingFollowUpPushRef.current = false;
      if (
        followUpRequested &&
        consecutiveFollowUpCountRef.current < 5 &&
        readDriveAutoSyncEnabled() &&
        !isDriveWriteBrakeActive() &&
        readDriveSyncMeta().dirtyAt !== null &&
        canAutoPushState(stateRef.current, { storageProtectionLocked: storageProtectionLockedRef.current })
      ) {
        consecutiveFollowUpCountRef.current += 1;
        cancelPendingPush();
        const delayMs = Math.max(debounceMs, getDriveWriteBrakeRemainingMs());
        pushTimerRef.current = setTimeout(() => {
          pushTimerRef.current = null;
          void flushPendingPushNow();
        }, delayMs);
      }
    }
  }, [active, cancelPendingPush, debounceMs]);

  const scheduleDebouncedPush = useCallback(() => {
    if (!active || !readDriveAutoSyncEnabled() || !canAutoPushState(stateRef.current, { storageProtectionLocked: storageProtectionLockedRef.current })) return;
    consecutiveFollowUpCountRef.current = 0;
    const current = readDriveSyncMeta();
    if (!current.dirtyAt) {
      updateDriveSyncMeta({ dirtyAt: new Date().toISOString() });
    }
    cancelPendingPush();
    const delayMs = Math.max(debounceMs, getDriveWriteBrakeRemainingMs());
    pushTimerRef.current = setTimeout(() => {
      pushTimerRef.current = null;
      void flushPendingPushNow();
    }, delayMs);
  }, [active, cancelPendingPush, debounceMs, flushPendingPushNow]);

  const triggerSmartPullCheck = useCallback(async (force = false) => {
    if (!active || !hydrated || inFlightRef.current) return;
    const now = Date.now();
    if (!force && lastPullAtRef.current > 0 && now - lastPullAtRef.current < pullThrottleMs) {
      return;
    }
    lastPullAtRef.current = now;
    inFlightRef.current = true;
    let shouldPushToken: string | null = null;
    try {
      const outcome = await runDriveSmartPullCheck(stateRef.current, {
        storageProtectionLocked: storageProtectionLockedRef.current,
      });
      if (outcome.status === "conflict_branches") {
        setNewerRemoteBackup(null);
        setConflictBranches(outcome.branches);
      } else if (outcome.status === "remote_newer") {
        setConflictBranches([]);
        setPreviousVersions(outcome.previousVersions);
        if (dismissedRemoteTimeRef.current !== outcome.modifiedTime) {
          setNewerRemoteBackup({
            modifiedTime: outcome.modifiedTime,
            isDeviceDemoOrEmpty: outcome.isDeviceDemoOrEmpty,
          });
        }
      } else if (outcome.status === "should_push_local") {
        setNewerRemoteBackup(null);
        setConflictBranches([]);
        shouldPushToken = outcome.accessToken;
      } else if (outcome.status === "in_sync") {
        setNewerRemoteBackup(null);
        setConflictBranches([]);
        if (outcome.previousVersions) setPreviousVersions(outcome.previousVersions);
      }
    } finally {
      inFlightRef.current = false;
    }
    if (shouldPushToken) {
      await flushPendingPushNow(shouldPushToken);
    }
  }, [active, flushPendingPushNow, hydrated, pullThrottleMs]);

  useDriveAutoSyncLifecycle({
    active, hydrated, state, stateRef, userMutationSeq, storageProtectionLocked, storageProtectionLockedRef,
    lastHandledMutationSeqRef, lastSignatureRef, initialPullDoneRef,
    scheduleDebouncedPush, flushPendingPushNow, triggerSmartPullCheck,
  });

  const toggleAutoSync = useCallback((enabled: boolean) => {
    if (!enabled) clearDriveDisconnectedFlag();
    writeDriveAutoSyncEnabled(enabled);
    if (!enabled) {
      cancelPendingPush();
      setNewerRemoteBackup(null);
      return;
    }
    const meta = readDriveSyncMeta();
    if (meta.dirtyAt && canAutoPushState(stateRef.current, { storageProtectionLocked: storageProtectionLockedRef.current })) {
      void flushPendingPushNow();
    } else {
      void triggerSmartPullCheck(true);
    }
  }, [cancelPendingPush, flushPendingPushNow, triggerSmartPullCheck]);

  const refreshDriveSession = useCallback(async () => {
    setRemoteActionBusy(true);
    setRemoteActionError(null);
    savePendingDriveIntent("refresh");
    try {
      const auth = await authorizeGoogleDrive();
      if (auth.status === "redirecting") return;
      enableDriveAutoSyncOnFirstConnect();
      updateDriveSyncMeta({ sessionNeedsRefresh: false });
      const meta = readDriveSyncMeta();
      if (meta.dirtyAt && canAutoPushState(stateRef.current, { storageProtectionLocked: storageProtectionLockedRef.current })) {
        const pushed = await flushPendingPushNow(auth.accessToken);
        if (pushed) showToast("Bekleyen değişiklikler Google Drive'a yedeklendi.", "success");
      } else {
        showToast("Google Drive oturumu yenilendi.", "success");
        await triggerSmartPullCheck(true);
      }
    } catch (error) {
      setRemoteActionError(
        formatBackupErrorMessage(error, "Google Drive oturumu yenilenemedi. Mevcut verileriniz korundu."),
      );
    } finally {
      setRemoteActionBusy(false);
    }
  }, [flushPendingPushNow, showToast, triggerSmartPullCheck]);

  const loadNewerRemoteBackup = useCallback(async () => {
    setRemoteActionBusy(true);
    setRemoteActionError(null);
    try {
      let token = await trySilentAccessToken();
      if (!token) {
        savePendingDriveIntent("restore");
        const auth = await authorizeGoogleDrive();
        if (auth.status === "redirecting") return;
        token = auth.accessToken;
      }
      let capturedFileId: string | null = null;
      let capturedModifiedTime: string | null = null;
      let capturedChecksum: string | null = null;
      const envelope = await downloadBackupFromDrive(token, {
        passphrase: getUnlockedDriveSessionPassphrase() ?? undefined,
        onMetadata: (meta) => {
          capturedFileId = meta.id;
          capturedModifiedTime = meta.modifiedTime;
          capturedChecksum = meta.remoteChecksum ?? null;
        },
      });
      const summary = summarizeBackupEnvelope(envelope);
      const currentState = stateRef.current;
      const resolvedModifiedTime = capturedModifiedTime ?? newerRemoteBackup?.modifiedTime ?? envelope.exportedAt;
      const resolvedChecksum = capturedChecksum ?? envelope.checksumSha256;
      if (isDemoDataActive(currentState) || !hasPersonalVaultData(currentState)) {
        lastSignatureRef.current = buildStateChangeSignature({ ...currentState, ...envelope.payload });
        onRestoreRef.current(envelope.payload);
        recordDriveRestoreSynced({ exportedAt: envelope.exportedAt, remoteFileId: capturedFileId, remoteModifiedTime: resolvedModifiedTime, checksumSha256: resolvedChecksum });
        setNewerRemoteBackup(null);
        showToast("Google Drive'daki güncel yedek tek tıkla geri yüklendi.", "success");
        return;
      }
      const check = isLocalDataNewerThanBackup({ backupExportedAt: envelope.exportedAt, state: currentState, meta: readDriveSyncMeta() });
      setPendingRemotePreview({
        source: "drive", envelope, summary, remoteFileId: capturedFileId,
        remoteModifiedTime: resolvedModifiedTime, remoteChecksum: resolvedChecksum,
        localNewerWarning: check.isLocalNewer, localUpdatedAt: check.localTimestamp,
      });
    } catch (error) {
      setRemoteActionError(
        formatBackupErrorMessage(error, "Google Drive yedeği yüklenemedi. Mevcut verileriniz korundu."),
      );
    } finally {
      setRemoteActionBusy(false);
    }
  }, [newerRemoteBackup, showToast]);

  const confirmRemotePreview = useCallback(() => {
    if (!pendingRemotePreview) return;
    const { envelope, remoteFileId, remoteModifiedTime, remoteChecksum } = pendingRemotePreview;
    setPendingRemotePreview(null);
    setNewerRemoteBackup(null);
    setRemoteActionError(null);
    lastSignatureRef.current = buildStateChangeSignature({ ...stateRef.current, ...envelope.payload });
    onRestoreRef.current(envelope.payload);
    recordDriveRestoreSynced({ exportedAt: envelope.exportedAt, remoteFileId, remoteModifiedTime: remoteModifiedTime ?? newerRemoteBackup?.modifiedTime ?? envelope.exportedAt, checksumSha256: remoteChecksum ?? envelope.checksumSha256 });
    showToast("Google Drive yedeği başarıyla geri yüklendi.", "success");
  }, [newerRemoteBackup, pendingRemotePreview, showToast]);

  const cancelRemotePreview = useCallback(() => {
    setPendingRemotePreview(null);
  }, []);

  const dismissNewerRemoteBackup = useCallback(() => {
    if (newerRemoteBackup) dismissedRemoteTimeRef.current = newerRemoteBackup.modifiedTime;
    setNewerRemoteBackup(null);
  }, [newerRemoteBackup]);

  const notifyManualSyncComplete = useCallback(
    (savedAt: string, opts?: ManualSyncCompleteOptions) => {
      if (applyManualDriveSyncComplete(savedAt, opts, cancelPendingPush)) {
        setNewerRemoteBackup(null);
        if (opts?.isRestore && opts?.isHistoricalRollback && !opts?.keepConflictFlag) {
          scheduleDebouncedPush();
        }
      }
    },
    [cancelPendingPush, scheduleDebouncedPush],
  );

  return {
    autoSyncEnabled, syncMeta, isAutoSyncing, newerRemoteBackup, conflictBranches, previousVersions, pendingRemotePreview,
    remoteActionBusy, remoteActionError, toggleAutoSync, refreshDriveSession,
    dismissNewerRemoteBackup, loadNewerRemoteBackup, confirmRemotePreview,
    cancelRemotePreview, notifyManualSyncComplete, triggerSmartPullCheck, flushPendingPushNow, cancelPendingPush,
  };
}
