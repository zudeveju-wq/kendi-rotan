"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { getExternalAdoptionSeq, subscribeExternalAdoption } from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { STORAGE_QUOTA_RESTORE_WARNING } from "./backupUiHelpers";
import { buildStateChangeSignature, recordDriveRestoreSynced } from "./driveAutoSyncHelpers";
import {
  executeConflictLoadRemote,
  executeConflictUseDevice,
  type AutoLoadedUndoRecord,
  type DriveContinuePrompt,
  type DriveRestoreOptions,
} from "./driveContinueExecution";
import { applyGuardedDriveRestore } from "./driveRestoreGate";
import { isDriveSessionUnlocked, subscribeDriveSessionLock } from "./driveSessionMemory";
import { markDriveStartupCheckPending, markDriveStartupGateReady } from "./driveStartupGateSignal";
import { tryAcquireDriveSyncLock } from "./driveSyncLock";
import { subscribeLocalDataReplaced } from "./driveUndoInvalidationSignal";

export interface UseDriveContinueActionsParams {
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<
    (nextState: Partial<StoredAppState>, options?: DriveRestoreOptions) => boolean | void
  >;
  lastSignatureRef: MutableRefObject<string | null>;
  storageProtectionLockedRef?: MutableRefObject<boolean>;
  userMutationSeq?: number;
  autoInstallmentMutationSeq?: number;
  setConflictBranches: (branches: DriveVersionSummary[]) => void;
  setPreviousVersions: (versions: DriveVersionSummary[]) => void;
  setRemoteActionBusy: (busy: boolean) => void;
  setRemoteActionError: (error: string | null) => void;
  scheduleDebouncedPush: () => void;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

export function useDriveContinueActions(params: UseDriveContinueActionsParams) {
  const {
    stateRef,
    onRestoreRef,
    lastSignatureRef,
    storageProtectionLockedRef,
    userMutationSeq,
    autoInstallmentMutationSeq,
    setConflictBranches,
    setPreviousVersions,
    setRemoteActionBusy,
    setRemoteActionError,
    scheduleDebouncedPush,
    triggerSmartPullCheck,
    showToast,
  } = params;

  const [pendingContinuePrompt, setPendingContinuePromptState] = useState<DriveContinuePrompt | null>(null);
  const pendingContinuePromptRef = useRef<DriveContinuePrompt | null>(null);
  const promptBaselineUserSeqRef = useRef<number>(userMutationSeq ?? 0);
  const setPendingContinuePrompt = useCallback((next: DriveContinuePrompt | null) => {
    pendingContinuePromptRef.current = next;
    if (next) {
      promptBaselineUserSeqRef.current = userMutationSeq ?? 0;
    }
    setPendingContinuePromptState(next);
  }, [userMutationSeq]);
  const hasOpenPrompt = useCallback(() => pendingContinuePromptRef.current !== null, []);
  const [autoLoadedUndo, setAutoLoadedUndo] = useState<AutoLoadedUndoRecord | null>(null);
  const undoBaselineUserSeqRef = useRef<number>(userMutationSeq ?? 0);
  const undoBaselineAutoPaySeqRef = useRef<number>(autoInstallmentMutationSeq ?? 0);

  const registerAutoLoadedUndo = useCallback(
    (record: AutoLoadedUndoRecord | null) => {
      undoBaselineUserSeqRef.current = userMutationSeq ?? 0;
      undoBaselineAutoPaySeqRef.current = autoInstallmentMutationSeq ?? 0;
      setAutoLoadedUndo(record);
    },
    [autoInstallmentMutationSeq, userMutationSeq],
  );

  // L: kullanici kayit ekler, duzenler, siler veya baska sekme benimsenirse Geri al kalkar.
  // Tek istisna: otomatik taksit (autoInstallmentMutationSeq artisi) Geri al hakkini kaldirmaz.
  useEffect(() => {
    if (!autoLoadedUndo) {
      return;
    }
    const curUserSeq = userMutationSeq ?? 0;
    const curAutoPaySeq = autoInstallmentMutationSeq ?? 0;
    const userDelta = curUserSeq - undoBaselineUserSeqRef.current;
    const autoPayDelta = curAutoPaySeq - undoBaselineAutoPaySeqRef.current;
    if (userDelta > autoPayDelta) {
      setAutoLoadedUndo(null);
    }
  }, [autoInstallmentMutationSeq, autoLoadedUndo, userMutationSeq]);

  // D5 / L15: Soru karti acikken cihaz verisi degisirse kart kapanir ve taze farkla yeniden sorar.
  useEffect(() => {
    if (!pendingContinuePrompt) return;
    const curUserSeq = userMutationSeq ?? 0;
    if (curUserSeq === promptBaselineUserSeqRef.current) return;
    setPendingContinuePrompt(null);
    markDriveStartupCheckPending();
    void triggerSmartPullCheck(true);
  }, [pendingContinuePrompt, setPendingContinuePrompt, triggerSmartPullCheck, userMutationSeq]);

  // L6: Sifreli soru karti acikken oturum kilitlenirse cozulmus icerik ekrandan ve bellekten kalkar.
  useEffect(() => {
    return subscribeDriveSessionLock(() => {
      if (isDriveSessionUnlocked()) return;
      const cur = pendingContinuePromptRef.current;
      if (cur && (cur.remoteMode === "encrypted_v1" || cur.remoteHasEncryptedHistory)) {
        setPendingContinuePrompt(null);
        markDriveStartupGateReady();
      }
    });
  }, [setPendingContinuePrompt]);

  useEffect(() => {
    const unsubAdopt = subscribeExternalAdoption(() => {
      setAutoLoadedUndo(null);
    });
    const unsubReplace = subscribeLocalDataReplaced(() => {
      setAutoLoadedUndo(null);
    });
    return () => {
      unsubAdopt();
      unsubReplace();
    };
  }, []);

  const dismissContinuePrompt = useCallback(() => {
    setPendingContinuePrompt(null);
    markDriveStartupGateReady();
  }, [setPendingContinuePrompt]);

  const dismissAutoLoadedUndo = useCallback(() => {
    setAutoLoadedUndo(null);
  }, []);

  const acceptConflictRemote = useCallback(async () => {
    if (!pendingContinuePrompt) return;
    const release = tryAcquireDriveSyncLock("conflict_load_remote");
    if (!release) {
      showToast("Başka bir Google Drive işlemi sürüyor; lütfen bekleyin.", "info");
      return;
    }
    setRemoteActionBusy(true);
    setRemoteActionError(null);
    try {
      const result = await executeConflictLoadRemote({
        prompt: pendingContinuePrompt,
        stateRef,
        onRestoreRef,
        lastSignatureRef,
        isStorageProtectionLocked: () => storageProtectionLockedRef?.current === true,
      });
      if (result.status === "done") {
        setPendingContinuePrompt(null);
        setConflictBranches([]);
        if (result.previousVersions) setPreviousVersions(result.previousVersions);
        markDriveStartupGateReady(true);
        showToast(result.message, "success");
      } else if (result.status === "conflict_branches") {
        setPendingContinuePrompt(null);
        setConflictBranches(result.branches);
        markDriveStartupGateReady();
        showToast(result.message, "warning");
      } else if (result.status === "stale_refresh") {
        setPendingContinuePrompt(null);
        markDriveStartupCheckPending();
        showToast(result.message, "info");
        release();
        await triggerSmartPullCheck(true);
        return;
      } else {
        setRemoteActionError(result.message);
        showToast(result.message, "warning");
      }
    } finally {
      setRemoteActionBusy(false);
      release();
    }
  }, [
    lastSignatureRef,
    onRestoreRef,
    pendingContinuePrompt,
    setConflictBranches,
    setPendingContinuePrompt,
    setPreviousVersions,
    setRemoteActionBusy,
    setRemoteActionError,
    showToast,
    stateRef,
    storageProtectionLockedRef,
    triggerSmartPullCheck,
  ]);

  const acceptConflictDevice = useCallback(async () => {
    if (!pendingContinuePrompt) return;
    const release = tryAcquireDriveSyncLock("conflict_use_device");
    if (!release) {
      showToast("Başka bir Google Drive işlemi sürüyor; lütfen bekleyin.", "info");
      return;
    }
    setRemoteActionBusy(true);
    setRemoteActionError(null);
    try {
      const result = await executeConflictUseDevice({
        prompt: pendingContinuePrompt,
        stateRef,
        isStorageProtectionLocked: () => storageProtectionLockedRef?.current === true,
      });
      if (result.status === "done") {
        setPendingContinuePrompt(null);
        setConflictBranches([]);
        if (result.previousVersions) setPreviousVersions(result.previousVersions);
        markDriveStartupGateReady(true);
        showToast(result.message, "success");
      } else if (result.status === "conflict_branches") {
        setPendingContinuePrompt(null);
        setConflictBranches(result.branches);
        markDriveStartupGateReady();
        showToast(result.message, "warning");
      } else if (result.status === "stale_refresh") {
        setPendingContinuePrompt(null);
        markDriveStartupCheckPending();
        showToast(result.message, "info");
        release();
        await triggerSmartPullCheck(true);
        return;
      } else {
        setRemoteActionError(result.message);
        showToast(result.message, "warning");
      }
    } finally {
      setRemoteActionBusy(false);
      release();
    }
  }, [
    pendingContinuePrompt,
    setConflictBranches,
    setPendingContinuePrompt,
    setPreviousVersions,
    setRemoteActionBusy,
    setRemoteActionError,
    showToast,
    stateRef,
    storageProtectionLockedRef,
    triggerSmartPullCheck,
  ]);

  const undoAutoLoadedBackup = useCallback(() => {
    if (!autoLoadedUndo) return;
    const release = tryAcquireDriveSyncLock("undo_auto_load");
    if (!release) {
      showToast("Başka bir Google Drive işlemi sürüyor; lütfen bekleyin.", "info");
      return;
    }
    try {
      const { previousState, loadedHead } = autoLoadedUndo;
      const beforeAdoptSeq = getExternalAdoptionSeq();
      const nextSignature = buildStateChangeSignature({ ...stateRef.current, ...previousState });
      const restoreRes = applyGuardedDriveRestore({
        currentState: stateRef.current,
        nextState: previousState,
        onRestoreRef,
        restoreOptions: {
          requireSameTabBaseline: true,
          skipEmergencySnapshot: true,
        },
        loadedStateKind: "local",
      });
      if (!restoreRes.ok) {
        if (restoreRes.reason !== "restore_failed") {
          setRemoteActionError(restoreRes.message);
          showToast(restoreRes.message, "warning");
        } else if (getExternalAdoptionSeq() !== beforeAdoptSeq) {
          setAutoLoadedUndo(null);
          setRemoteActionError("Veriler başka bir sekmede değiştiği için Geri al iptal edildi.");
          showToast("Veriler başka bir sekmede değiştiği için Geri al iptal edildi.", "info");
        } else {
          setRemoteActionError(STORAGE_QUOTA_RESTORE_WARNING);
          showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
        }
        return;
      }
      lastSignatureRef.current = nextSignature;
      recordDriveRestoreSynced({
        exportedAt: loadedHead.modifiedTime,
        remoteFileId: loadedHead.fileId,
        remoteModifiedTime: loadedHead.modifiedTime,
        checksumSha256: loadedHead.checksum,
        knownAncestors: loadedHead.ancestors,
        isHistoricalRollback: true,
        preserveEncryptedMode: loadedHead.hasEncryptedHistory,
      });
      setAutoLoadedUndo(null);
      scheduleDebouncedPush();
      // L: Geri al sonrasi M (otomatik taksitler) gelen veri uzerinde yeniden calisir.
      markDriveStartupGateReady(true);
      showToast("Bu cihazdaki önceki kayıtlarınız geri getirildi.", "info");
    } finally {
      release();
    }
  }, [
    autoLoadedUndo,
    lastSignatureRef,
    onRestoreRef,
    scheduleDebouncedPush,
    setRemoteActionError,
    showToast,
    stateRef,
  ]);

  return {
    pendingContinuePrompt,
    setPendingContinuePrompt,
    hasOpenPrompt,
    autoLoadedUndo,
    registerAutoLoadedUndo,
    acceptConflictRemote,
    acceptConflictDevice,
    dismissContinuePrompt,
    undoAutoLoadedBackup,
    dismissAutoLoadedUndo,
  };
}
