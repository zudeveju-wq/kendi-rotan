"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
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
  markLocalDataUpdatedAt,
  readDriveAutoSyncEnabled,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
  type DriveSyncMeta,
} from "./driveAutoSyncState";

export interface NewerRemoteDriveBackup {
  modifiedTime: string;
  isDeviceDemoOrEmpty: boolean;
}

export interface UseDriveAutoSyncOptions {
  state: StoredAppState;
  hydrated: boolean;
  userMutationSeq?: number;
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
    options?: { clearDirty?: boolean; isRestore?: boolean; remoteModifiedTime?: string | null; checksumSha256?: string | null },
  ) => void;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
  flushPendingPushNow: (accessTokenOverride?: string) => Promise<boolean>;
  cancelPendingPush?: () => void;
}

export function useDriveAutoSync(options: UseDriveAutoSyncOptions): DriveAutoSyncController {
  const {
    state, hydrated, userMutationSeq, onRestoreState,
    debounceMs = DRIVE_AUTO_PUSH_DEBOUNCE_MS,
    pullThrottleMs = DRIVE_PULL_THROTTLE_MS,
    active = true,
  } = options;
  const { showToast } = useActionToast();

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(false);
  const [syncMeta, setSyncMeta] = useState<DriveSyncMeta>(() => ({ ...DEFAULT_DRIVE_SYNC_META }));
  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const [newerRemoteBackup, setNewerRemoteBackup] = useState<NewerRemoteDriveBackup | null>(null);
  const [pendingRemotePreview, setPendingRemotePreview] = useState<PendingRestorePreview | null>(null);
  const [remoteActionBusy, setRemoteActionBusy] = useState(false);
  const [remoteActionError, setRemoteActionError] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const onRestoreRef = useRef(onRestoreState);
  onRestoreRef.current = onRestoreState;
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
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
    if (!active || inFlightRef.current || (!accessTokenOverride && isDriveWriteBrakeActive())) return false;
    inFlightRef.current = true;
    setIsAutoSyncing(true);
    try {
      const result = await runDriveAutoPush(stateRef.current, accessTokenOverride);
      if (result.pushed) setNewerRemoteBackup(null);
      return result.pushed;
    } finally {
      inFlightRef.current = false;
      setIsAutoSyncing(false);
    }
  }, [active]);

  const scheduleDebouncedPush = useCallback(() => {
    if (!active || !readDriveAutoSyncEnabled() || !canAutoPushState(stateRef.current)) return;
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
      const outcome = await runDriveSmartPullCheck(stateRef.current);
      if (outcome.status === "remote_newer") {
        if (dismissedRemoteTimeRef.current !== outcome.modifiedTime) {
          setNewerRemoteBackup({
            modifiedTime: outcome.modifiedTime,
            isDeviceDemoOrEmpty: outcome.isDeviceDemoOrEmpty,
          });
        }
      } else if (outcome.status === "should_push_local") {
        setNewerRemoteBackup(null);
        shouldPushToken = outcome.accessToken;
      } else if (outcome.status === "in_sync") {
        setNewerRemoteBackup(null);
      }
    } finally {
      inFlightRef.current = false;
    }
    if (shouldPushToken) {
      await flushPendingPushNow(shouldPushToken);
    }
  }, [active, flushPendingPushNow, hydrated, pullThrottleMs]);

  useEffect(() => {
    if (!active || !hydrated) return;
    if (userMutationSeq !== undefined) {
      if (lastHandledMutationSeqRef.current === undefined) {
        lastHandledMutationSeqRef.current = userMutationSeq;
        return;
      }
      if (userMutationSeq <= lastHandledMutationSeqRef.current) return;
      lastHandledMutationSeqRef.current = userMutationSeq;
      if (canAutoPushState(state) && readDriveAutoSyncEnabled()) {
        scheduleDebouncedPush();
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
    if (canAutoPushState(state)) {
      markLocalDataUpdatedAt(new Date().toISOString(), {
        markDriveDirty: readDriveAutoSyncEnabled(),
      });
      if (readDriveAutoSyncEnabled()) scheduleDebouncedPush();
    }
  }, [active, hydrated, scheduleDebouncedPush, state, userMutationSeq]);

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
      if (meta.dirtyAt && canAutoPushState(stateRef.current)) {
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
  }, [active, flushPendingPushNow, hydrated, triggerSmartPullCheck]);

  const toggleAutoSync = useCallback((enabled: boolean) => {
    if (!enabled) clearDriveDisconnectedFlag();
    writeDriveAutoSyncEnabled(enabled);
    if (!enabled) {
      cancelPendingPush();
      setNewerRemoteBackup(null);
      return;
    }
    const meta = readDriveSyncMeta();
    if (meta.dirtyAt && canAutoPushState(stateRef.current)) {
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
      if (meta.dirtyAt && canAutoPushState(stateRef.current)) {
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
      const envelope = await downloadBackupFromDrive(token);
      const summary = summarizeBackupEnvelope(envelope);
      const currentState = stateRef.current;
      const isDemoOrEmpty = isDemoDataActive(currentState) || !hasPersonalVaultData(currentState);
      if (isDemoOrEmpty) {
        lastSignatureRef.current = buildStateChangeSignature({ ...currentState, ...envelope.payload });
        onRestoreRef.current(envelope.payload);
        recordDriveRestoreSynced({ exportedAt: envelope.exportedAt, remoteModifiedTime: newerRemoteBackup?.modifiedTime ?? envelope.exportedAt, checksumSha256: envelope.checksumSha256 });
        setNewerRemoteBackup(null);
        showToast("Google Drive'daki güncel yedek tek tıkla geri yüklendi.", "success");
        return;
      }
      const check = isLocalDataNewerThanBackup({
        backupExportedAt: envelope.exportedAt,
        state: currentState,
        meta: readDriveSyncMeta(),
      });
      setPendingRemotePreview({
        source: "drive",
        envelope,
        summary,
        localNewerWarning: check.isLocalNewer,
        localUpdatedAt: check.localTimestamp,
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
    const { envelope, remoteModifiedTime } = pendingRemotePreview;
    setPendingRemotePreview(null);
    setNewerRemoteBackup(null);
    setRemoteActionError(null);
    lastSignatureRef.current = buildStateChangeSignature({ ...stateRef.current, ...envelope.payload });
    onRestoreRef.current(envelope.payload);
    recordDriveRestoreSynced({ exportedAt: envelope.exportedAt, remoteModifiedTime: remoteModifiedTime ?? newerRemoteBackup?.modifiedTime ?? envelope.exportedAt, checksumSha256: envelope.checksumSha256 });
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
    (savedAt: string, opts?: { clearDirty?: boolean; isRestore?: boolean; remoteModifiedTime?: string | null; checksumSha256?: string | null }) => {
      cancelPendingPush();
      enableDriveAutoSyncOnFirstConnect();
      if (opts?.isRestore) {
        recordDriveRestoreSynced({ exportedAt: savedAt, remoteModifiedTime: opts.remoteModifiedTime ?? savedAt, checksumSha256: opts.checksumSha256 });
      } else {
        updateDriveSyncMeta({ ...(opts?.clearDirty !== false ? { dirtyAt: null } : {}), lastAutoSyncAt: savedAt, lastKnownRemoteModifiedAt: savedAt, ...(opts?.checksumSha256 ? { lastSyncedRemoteChecksum: opts.checksumSha256 } : {}), sessionNeedsRefresh: false });
      }
      setNewerRemoteBackup(null);
    },
    [cancelPendingPush],
  );

  return {
    autoSyncEnabled, syncMeta, isAutoSyncing, newerRemoteBackup, pendingRemotePreview,
    remoteActionBusy, remoteActionError, toggleAutoSync, refreshDriveSession,
    dismissNewerRemoteBackup, loadNewerRemoteBackup, confirmRemotePreview,
    cancelRemotePreview, notifyManualSyncComplete, triggerSmartPullCheck, flushPendingPushNow, cancelPendingPush,
  };
}
