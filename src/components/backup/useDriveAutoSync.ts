"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
  subscribeExternalAdoption,
} from "@/components/dashboard/externalAdoptionSignal";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { hasActiveOpenUi } from "@/components/ui/openUiGuardSignal";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import type { PendingRestorePreview } from "./backupUiHelpers";
import { canAutoPushState, runDriveAutoPush, runDriveSmartPullCheck } from "./driveAutoSyncEngine";
import { runConfirmRemotePreview, runLoadNewerRemoteBackup } from "./driveAutoSyncRemoteActions";
import {
  DEFAULT_DRIVE_SYNC_META, DRIVE_AUTO_PUSH_DEBOUNCE_MS, DRIVE_PULL_THROTTLE_MS,
  clearDriveDisconnectedFlag, getDriveWriteBrakeRemainingMs, isDriveWriteBrakeActive,
  readDriveAutoSyncEnabled, readDriveSyncMeta, updateDriveSyncMeta,
  writeDriveAutoSyncEnabled, type DriveSyncMeta,
} from "./driveAutoSyncState";
import {
  handleAutoLoadCopyFailureNotice,
  releaseStartupGateIfOtherLockBusy,
  resolveNextRecheckDecision,
  runDriveSessionRefreshAction,
  triggerAutoSyncEnableFollowUp,
} from "./driveSessionRefreshAction";
import {
  createEmptyPullDispatchResult,
  dispatchSmartPullOutcome,
  type AutoLoadedUndoRecord,
  type DriveContinuePrompt,
  type PullDispatchResult,
} from "./driveContinueAutoLoad";
import type {
  DriveAutoSyncController,
  NewerRemoteDriveBackup,
  UseDriveAutoSyncOptions,
} from "./driveAutoSyncTypes";
import {
  getDriveStartupGateSnapshot,
  markDriveStartupCheckPending,
  markDriveStartupGateReady,
} from "./driveStartupGateSignal";
import { tryAcquireDriveSyncLock } from "./driveSyncLock";
import { getUnlockedDriveSessionPassphrase, lockDriveSessionPassphrase } from "./driveSessionMemory";
import {
  applyDeviceConflictBranchChoice,
  applyManualDriveSyncComplete,
  subscribeAutoSyncStorageEvents,
  useDeferredPullResume,
  useDriveAutoSyncLifecycle,
  type ManualSyncCompleteOptions,
} from "./useDriveAutoSyncLifecycle";
import { useDriveContinueActions } from "./useDriveContinueActions";
import { useRemotePreviewGuards } from "./useDrivePreviewGuards";

export type { DriveAutoSyncController, NewerRemoteDriveBackup, UseDriveAutoSyncOptions };

export function useDriveAutoSync(options: UseDriveAutoSyncOptions): DriveAutoSyncController {
  const {
    state, hydrated, userMutationSeq, autoInstallmentMutationSeq,
    storageProtectionLocked = false, hasOpenUi = false, onRestoreState,
    debounceMs = DRIVE_AUTO_PUSH_DEBOUNCE_MS, pullThrottleMs = DRIVE_PULL_THROTTLE_MS, active = true,
  } = options;
  const { showToast } = useActionToast();

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(false);
  const [syncMeta, setSyncMeta] = useState<DriveSyncMeta>(() => ({ ...DEFAULT_DRIVE_SYNC_META }));
  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const [newerRemoteBackup, setNewerRemoteBackup] = useState<NewerRemoteDriveBackup | null>(null);
  const [conflictBranches, setConflictBranches] = useState<DriveVersionSummary[]>([]);
  const [previousVersions, setPreviousVersions] = useState<DriveVersionSummary[]>([]);
  const [pendingRemotePreview, setPendingRemotePreview] = useState<PendingRestorePreview | null>(null);
  const pendingRemotePreviewRef = useRef<PendingRestorePreview | null>(null);
  pendingRemotePreviewRef.current = pendingRemotePreview;
  const [remoteActionBusy, setRemoteActionBusy] = useState(false);
  const [remoteActionError, setRemoteActionError] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const storageProtectionLockedRef = useRef(storageProtectionLocked);
  storageProtectionLockedRef.current = storageProtectionLocked;
  const hasOpenUiRef = useRef(hasOpenUi);
  hasOpenUiRef.current = hasOpenUi;
  const deferredPullPendingRef = useRef(false);
  const onRestoreRef = useRef(onRestoreState);
  onRestoreRef.current = onRestoreState;
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consecutiveRecheckCountRef = useRef(0);
  const pendingFollowUpPushRef = useRef(false);
  const consecutiveFollowUpCountRef = useRef(0);
  const lastPullAtRef = useRef(0);
  const initialPullDoneRef = useRef(false);
  const dismissedRemoteTimeRef = useRef<string | null>(null);
  const lastAutoLoadCopyErrorRef = useRef<string | null>(null);
  const lastHandledMutationSeqRef = useRef<number | undefined>(userMutationSeq);
  const lastSignatureRef = useRef<string | null>(null);
  const lastKnownEpochRef = useRef<number>(readDriveSyncMeta().syncSessionEpoch ?? 0);
  const continueActionsRef = useRef<{
    setPendingContinuePrompt: (v: DriveContinuePrompt | null) => void;
    registerAutoLoadedUndo: (v: AutoLoadedUndoRecord | null) => void;
    hasOpenPrompt: () => boolean;
  }>({ setPendingContinuePrompt: () => {}, registerAutoLoadedUndo: () => {}, hasOpenPrompt: () => false });

  const cancelPendingPush = useCallback(() => {
    if (pushTimerRef.current !== null) {
      clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    if (recheckTimerRef.current !== null) {
      clearTimeout(recheckTimerRef.current);
      recheckTimerRef.current = null;
      consecutiveRecheckCountRef.current = 0;
      if (!continueActionsRef.current.hasOpenPrompt() && getDriveStartupGateSnapshot().phase === "waiting") {
        markDriveStartupGateReady(false);
      }
    }
  }, []);

  const syncFromStorage = useCallback(() => {
    const enabled = readDriveAutoSyncEnabled();
    let meta = readDriveSyncMeta();
    const nextEpoch = meta.syncSessionEpoch ?? 0;
    const epochChanged = nextEpoch !== lastKnownEpochRef.current;
    if (epochChanged) {
      lastKnownEpochRef.current = nextEpoch;
      lockDriveSessionPassphrase();
      cancelPendingPush();
      setNewerRemoteBackup(null);
      setPendingRemotePreview(null);
      continueActionsRef.current.setPendingContinuePrompt(null);
      continueActionsRef.current.registerAutoLoadedUndo(null);
      if (enabled && getDriveStartupGateSnapshot().phase === "prompt_open") markDriveStartupCheckPending();
    }
    if (epochChanged || !enabled) {
      lastAutoLoadCopyErrorRef.current = null;
    }
    if (meta.accountSwitchInProgress && !meta.sessionNeedsRefresh) {
      meta = updateDriveSyncMeta({ sessionNeedsRefresh: true });
    }
    setAutoSyncEnabled(enabled);
    if (!enabled) {
      cancelPendingPush();
      setNewerRemoteBackup(null);
      setPendingRemotePreview(null);
      continueActionsRef.current.setPendingContinuePrompt(null);
      markDriveStartupGateReady();
    }
    setSyncMeta(meta);
  }, [cancelPendingPush]);

  useEffect(() => {
    syncFromStorage();
    const unsubscribeAdopt = subscribeExternalAdoption(() => {
      if (!pendingRemotePreviewRef.current) return;
      setPendingRemotePreview(null);
      setRemoteActionError(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      showToastRef.current(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    });
    const unsubscribeStorage = subscribeAutoSyncStorageEvents(syncFromStorage);
    return () => {
      unsubscribeAdopt();
      unsubscribeStorage();
      cancelPendingPush();
    };
  }, [cancelPendingPush, syncFromStorage]);

  const flushPendingPushNow = useCallback(async (accessTokenOverride?: string): Promise<boolean> => {
    if (!active || (!accessTokenOverride && isDriveWriteBrakeActive())) return false;
    const releaseLock = tryAcquireDriveSyncLock("auto_push");
    if (!releaseLock) { pendingFollowUpPushRef.current = true; return false; }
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
      } else if (result.conflictBranches && result.conflictBranches.length > 0) {
        setConflictBranches(result.conflictBranches);
      }
      if (result.needsFollowUpPush && !result.pausedReason) shouldScheduleFollowUp = true;
      if (result.pausedReason || !result.pushed) pendingFollowUpPushRef.current = false;
      return result.pushed;
    } finally {
      releaseLock();
      setIsAutoSyncing(false);
      const followUpRequested = pendingFollowUpPushRef.current || shouldScheduleFollowUp;
      pendingFollowUpPushRef.current = false;
      if (
        followUpRequested && consecutiveFollowUpCountRef.current < 5 &&
        readDriveAutoSyncEnabled() && !isDriveWriteBrakeActive() && readDriveSyncMeta().dirtyAt !== null &&
        canAutoPushState(stateRef.current, { storageProtectionLocked: storageProtectionLockedRef.current })
      ) {
        consecutiveFollowUpCountRef.current += 1;
        cancelPendingPush();
        pushTimerRef.current = setTimeout(() => { pushTimerRef.current = null; void flushPendingPushNow(); }, Math.max(debounceMs, getDriveWriteBrakeRemainingMs()));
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

  const isAnyOpenUiNow = () =>
    hasOpenUiRef.current || pendingRemotePreviewRef.current !== null || hasActiveOpenUi();

  const isPromptGateActive = () =>
    continueActionsRef.current.hasOpenPrompt() || getDriveStartupGateSnapshot().phase === "prompt_open";

  const runSmartPullAttempt = useCallback(async (force = false, isRecheckRetry = false) => {
    if (!active || !hydrated) return;
    if (!isRecheckRetry) consecutiveRecheckCountRef.current = 0;
    const now = Date.now();
    if (!force && lastPullAtRef.current > 0 && now - lastPullAtRef.current < pullThrottleMs) return;
    const releaseLock = tryAcquireDriveSyncLock("smart_pull");
    if (!releaseLock) {
      releaseStartupGateIfOtherLockBusy(isPromptGateActive());
      return;
    }
    lastPullAtRef.current = now;
    if (!isPromptGateActive()) markDriveStartupCheckPending();
    let dispatchResult: PullDispatchResult = createEmptyPullDispatchResult();
    let scheduleDeferredRecheck = false;
    try {
      const outcome = await runDriveSmartPullCheck(stateRef.current, {
        storageProtectionLocked: storageProtectionLockedRef.current,
        hasOpenUi: isAnyOpenUiNow(),
      });
      dispatchResult = dispatchSmartPullOutcome({
        outcome, stateRef, onRestoreRef, lastSignatureRef, dismissedRemoteTimeRef, deferredPullPendingRef,
        storageProtectionLocked: storageProtectionLockedRef.current, hasOpenUi: isAnyOpenUiNow(),
        setNewerRemoteBackup, setConflictBranches, setPreviousVersions,
        setPendingContinuePrompt: continueActionsRef.current.setPendingContinuePrompt,
        registerAutoLoadedUndo: continueActionsRef.current.registerAutoLoadedUndo,
      });
      handleAutoLoadCopyFailureNotice({
        reason: dispatchResult.copyFailureReason, message: dispatchResult.copyFailureMessage, autoLoaded: dispatchResult.autoLoaded,
        lastReasonRef: lastAutoLoadCopyErrorRef, setRemoteActionError, showToast: showToastRef.current,
      });
      scheduleDeferredRecheck = resolveNextRecheckDecision(dispatchResult.shouldRecheck, consecutiveRecheckCountRef);
    } finally {
      releaseLock();
      const promptStillOpen =
        dispatchResult.keepPromptOpen || (!dispatchResult.promptClosed && continueActionsRef.current.hasOpenPrompt());
      if (!promptStillOpen && !dispatchResult.keepDeferred && !scheduleDeferredRecheck) {
        markDriveStartupGateReady(dispatchResult.autoLoaded);
      }
    }
    if (scheduleDeferredRecheck) {
      if (recheckTimerRef.current !== null) clearTimeout(recheckTimerRef.current);
      recheckTimerRef.current = setTimeout(() => { recheckTimerRef.current = null; void runSmartPullAttempt(true, true); }, 0);
    } else if (dispatchResult.shouldPushToken) {
      await flushPendingPushNow(dispatchResult.shouldPushToken);
    }
  }, [active, flushPendingPushNow, hydrated, pullThrottleMs]);

  const triggerSmartPullCheck = useCallback(
    async (force = false) => runSmartPullAttempt(force, false),
    [runSmartPullAttempt],
  );

  const continueActions = useDriveContinueActions({
    stateRef, onRestoreRef, lastSignatureRef, storageProtectionLockedRef,
    userMutationSeq, autoInstallmentMutationSeq,
    setConflictBranches, setPreviousVersions, setRemoteActionBusy, setRemoteActionError,
    scheduleDebouncedPush, triggerSmartPullCheck, showToast,
  });
  continueActionsRef.current = {
    setPendingContinuePrompt: continueActions.setPendingContinuePrompt,
    registerAutoLoadedUndo: continueActions.registerAutoLoadedUndo,
    hasOpenPrompt: continueActions.hasOpenPrompt,
  };

  useRemotePreviewGuards(state, pendingRemotePreview, pendingRemotePreviewRef, setPendingRemotePreview);
  useDeferredPullResume({
    isAnyOpenUiNow, deferredPullPendingRef, hasOpenUi,
    hasPendingRemotePreview: pendingRemotePreview !== null, triggerSmartPullCheck,
  });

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
      continueActionsRef.current.setPendingContinuePrompt(null);
      markDriveStartupGateReady();
      return;
    }
    triggerAutoSyncEnableFollowUp({
      state: stateRef.current,
      storageProtectionLocked: storageProtectionLockedRef.current,
      flushPendingPushNow,
      triggerSmartPullCheck,
    });
  }, [cancelPendingPush, flushPendingPushNow, triggerSmartPullCheck]);

  const refreshDriveSession = useCallback(
    () => runDriveSessionRefreshAction({
      stateRef, storageProtectionLockedRef, setRemoteActionBusy, setRemoteActionError,
      flushPendingPushNow, triggerSmartPullCheck, showToast,
    }),
    [flushPendingPushNow, showToast, triggerSmartPullCheck],
  );

  const loadNewerRemoteBackup = useCallback(
    () => runLoadNewerRemoteBackup({
      stateRef, onRestoreRef, lastSignatureRef, newerRemoteBackup, setNewerRemoteBackup,
      setPendingRemotePreview, setRemoteActionBusy, setRemoteActionError, showToast,
    }),
    [newerRemoteBackup, showToast],
  );

  const confirmRemotePreview = useCallback(() => {
    if (!pendingRemotePreview) return;
    runConfirmRemotePreview(pendingRemotePreview, {
      stateRef, onRestoreRef, lastSignatureRef, newerRemoteBackup, setNewerRemoteBackup,
      setPendingRemotePreview, setRemoteActionError, showToast,
    });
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
        if (opts?.pendingConflictResolution) {
          setConflictBranches([]);
          if (readDriveAutoSyncEnabled()) scheduleDebouncedPush();
        } else if (opts?.isRestore && opts?.isHistoricalRollback && !opts?.keepConflictFlag) {
          scheduleDebouncedPush();
        }
      }
    },
    [cancelPendingPush, scheduleDebouncedPush],
  );

  const selectDeviceConflictBranches = useCallback(
    (headsSnapshot: DriveVersionSummary[]): boolean =>
      applyDeviceConflictBranchChoice({
        state: stateRef.current, headsSnapshot, setConflictBranches, scheduleDebouncedPush,
      }),
    [scheduleDebouncedPush],
  );

  return {
    autoSyncEnabled, syncMeta, isAutoSyncing, newerRemoteBackup,
    pendingContinuePrompt: continueActions.pendingContinuePrompt,
    autoLoadedUndo: continueActions.autoLoadedUndo,
    conflictBranches, previousVersions, pendingRemotePreview,
    remoteActionBusy, remoteActionError, toggleAutoSync, refreshDriveSession,
    dismissNewerRemoteBackup, loadNewerRemoteBackup, confirmRemotePreview,
    cancelRemotePreview,
    acceptConflictRemote: continueActions.acceptConflictRemote,
    acceptConflictDevice: continueActions.acceptConflictDevice,
    dismissContinuePrompt: continueActions.dismissContinuePrompt,
    undoAutoLoadedBackup: continueActions.undoAutoLoadedBackup,
    dismissAutoLoadedUndo: continueActions.dismissAutoLoadedUndo,
    notifyManualSyncComplete, selectDeviceConflictBranches,
    triggerSmartPullCheck, flushPendingPushNow, cancelPendingPush,
  };
}
