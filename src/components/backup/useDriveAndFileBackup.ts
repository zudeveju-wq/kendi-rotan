"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  beginGuardedAction,
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
  subscribeExternalAdoption,
} from "@/components/dashboard/externalAdoptionSignal";
import { isPersistedStorageUnreadable } from "@/components/dashboard/portfolioStoreStorage";
import { STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE } from "@/components/dashboard/storageCorruptionGuard";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { withVersionBusy } from "@/components/pwa/versionBusyGuard";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  GoogleDriveError,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  loadGoogleIdentityScript,
} from "@/lib/backup/googleDriveBackup";
import {
  clearPendingDriveIntent, formatBackupErrorMessage, readLastDriveBackupAt,
  savePendingDriveIntent, type DrivePendingIntent, type PendingRestorePreview,
} from "./backupUiHelpers";
import { DRIVE_SYNC_META_EVENT, readDriveSyncMeta, updateDriveSyncMeta } from "./driveAutoSyncState";
import {
  completeDriveRefresh, completeDriveSwitch, performDriveDisconnect,
  performDriveSwitchAccount, resolveDriveAccessToken, validateManualDriveBackupPreflight,
} from "./driveBackupFlowHelpers";
import {
  confirmPendingRestoreAction, runManualDriveBackupWithToken, runManualDriveRestoreWithToken,
} from "./driveManualBackupActions";
import {
  getUnlockedDriveSessionPassphrase, isDriveSessionUnlocked,
  lockDriveSessionPassphrase, subscribeDriveSessionLock,
} from "./driveSessionMemory";
import { computeSemanticStateFingerprint } from "./redirectRestoreFingerprint";
import { useDriveAutoSync, type DriveAutoSyncController } from "./useDriveAutoSync";
import { useDriveRedirectCallback } from "./useDriveRedirectCallback";
import { createFileBackupActions } from "./useFileBackupActions";

export type BackupBusyAction =
  | "drive_backup"
  | "drive_restore"
  | "file_export"
  | "file_import"
  | null;

export function useDriveAndFileBackup(
  state: StoredAppState,
  onRestoreState: (nextState: Partial<StoredAppState>) => boolean | void,
  externalAutoSync?: DriveAutoSyncController,
  storageProtectionLocked = false,
) {
  const { showToast } = useActionToast();
  const driveGuard = useSubmitGuard(450);
  const fileGuard = useSubmitGuard(300);

  const internalAutoSync = useDriveAutoSync({
    state,
    hydrated: true,
    onRestoreState,
    active: !externalAutoSync,
  });
  const autoSync = externalAutoSync ?? internalAutoSync;

  const [lastDriveBackupAt, setLastDriveBackupAt] = useState<string | null>(null);
  const [isWebView, setIsWebView] = useState(false);
  const [busyAction, setBusyAction] = useState<BackupBusyAction>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedIntent, setLastFailedIntent] = useState<DrivePendingIntent | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestorePreview | null>(null);
  const pendingRestoreRef = useRef<PendingRestorePreview | null>(null);
  pendingRestoreRef.current = pendingRestore;
  const [drivePassphrase, setDrivePassphrase] = useState("");
  const [passphraseOpen, setPassphraseOpen] = useState(false);
  const [sessionUnlocked, setSessionUnlocked] = useState<boolean>(() => isDriveSessionUnlocked());
  const [localConflictBranches, setLocalConflictBranches] = useState<DriveVersionSummary[]>([]);
  const [localPreviousVersions, setLocalPreviousVersions] = useState<DriveVersionSummary[]>([]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const passphraseRef = useRef(drivePassphrase);
  passphraseRef.current = drivePassphrase;
  const resolveEffectivePassphrase = useCallback((): string => {
    const typed = passphraseRef.current.trim();
    if (typed.length > 0) return typed;
    return getUnlockedDriveSessionPassphrase() ?? "";
  }, []);
  const onRestoreRef = useRef(onRestoreState);
  onRestoreRef.current = onRestoreState;
  const autoSyncRef = useRef(autoSync);
  autoSyncRef.current = autoSync;
  const storageLockRef = useRef(storageProtectionLocked);
  storageLockRef.current = storageProtectionLocked;
  const isStorageBackupBlocked = () => storageLockRef.current || isPersistedStorageUnreadable();
  const storageBackupBlocked = storageProtectionLocked || isPersistedStorageUnreadable();

  const driveConfigured = isGoogleDriveConfigured();
  const isBusy =
    busyAction !== null ||
    driveGuard.isSubmitting ||
    fileGuard.isSubmitting ||
    autoSync.remoteActionBusy;
  const driveDisabled = isBusy || !driveConfigured || isWebView;

  const manualDeps = {
    stateRef, onRestoreRef, autoSyncRef, isStorageProtectionLocked: isStorageBackupBlocked,
    resolveEffectivePassphrase, setBusyAction, setErrorMsg, setPendingRestore,
    setLastDriveBackupAt, setPassphraseOpen, setConflictBranches: setLocalConflictBranches,
    setPreviousVersions: setLocalPreviousVersions, showToast,
  };

  const executeDriveBackupWithToken = useCallback(
    async (accessToken: string) => runManualDriveBackupWithToken(accessToken, manualDeps),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolveEffectivePassphrase, showToast],
  );

  const executeDriveRestoreWithToken = useCallback(
    async (accessToken: string, opts?: { startedAdoptionSeq?: number; forcePreview?: boolean }) =>
      runManualDriveRestoreWithToken(accessToken, manualDeps, opts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolveEffectivePassphrase, showToast],
  );

  useEffect(() => {
    setLastDriveBackupAt(readLastDriveBackupAt());
    setSessionUnlocked(isDriveSessionUnlocked());
    const embedded = isEmbeddedWebView();
    setIsWebView(embedded);
    if (driveConfigured && !embedded) void loadGoogleIdentityScript().catch(() => undefined);

    const onMetaChange = () => setLastDriveBackupAt(readLastDriveBackupAt());
    const unsubscribeSession = subscribeDriveSessionLock(() => {
      setSessionUnlocked(isDriveSessionUnlocked());
    });
    const unsubscribeAdopt = subscribeExternalAdoption(() => {
      if (!pendingRestoreRef.current) return;
      setPendingRestore(null);
      setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      showToastRef.current(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    });
    if (typeof window !== "undefined") window.addEventListener(DRIVE_SYNC_META_EVENT, onMetaChange);
    return () => {
      unsubscribeSession();
      unsubscribeAdopt();
      if (typeof window !== "undefined") window.removeEventListener(DRIVE_SYNC_META_EVENT, onMetaChange);
    };
  }, [driveConfigured]);

  useDriveRedirectCallback({
    stateRef, autoSyncRef, executeDriveBackupWithToken, executeDriveRestoreWithToken, setErrorMsg, showToast,
  });

  const notifyAdopted = (msg: string) => {
    setErrorMsg(msg);
    showToast(msg, "info");
  };

  const runDriveIntent = (intent: DrivePendingIntent, preferRedirect = false) => {
    const versionGate = evaluateVersionWriteGate();
    if (versionGate.blocked) {
      const msg = versionGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
      setErrorMsg(msg);
      showToast(msg, "info");
      return;
    }
    if (intent === "backup" && isStorageBackupBlocked()) {
      setErrorMsg(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE);
      showToast(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE, "warning");
      return;
    }
    void driveGuard.runGuarded(async () => {
      await withVersionBusy(async () => {
        const action = beginGuardedAction(stateRef.current);
        autoSyncRef.current.cancelPendingPush?.();
        setErrorMsg(null);
        setPendingRestore(null);
        setLastFailedIntent(null);
        if (intent === "backup") {
          const preflightErr = validateManualDriveBackupPreflight(
            resolveEffectivePassphrase(),
            readDriveSyncMeta().e2eeEnabled === true,
          );
          if (preflightErr) {
            setPassphraseOpen(true);
            const message = formatBackupErrorMessage(preflightErr, preflightErr.message);
            setErrorMsg(message);
            showToast(message, "warning");
            return;
          }
        }
        const stateFingerprint =
          intent === "restore" ? await computeSemanticStateFingerprint(action.startState) : undefined;
        if (intent === "restore" && !action.assertNotAdopted(() => notifyAdopted(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE))) {
          return;
        }
        savePendingDriveIntent(intent, Date.now(), stateFingerprint ? { stateFingerprint } : undefined);
        setBusyAction(intent === "backup" ? "drive_backup" : intent === "restore" ? "drive_restore" : null);
        try {
          if (intent === "switch") {
            autoSyncRef.current.cancelPendingPush?.();
            setLastDriveBackupAt(null); setLocalConflictBranches([]); setLocalPreviousVersions([]);
            const auth = await performDriveSwitchAccount(preferRedirect);
            if (auth.status === "redirecting") return;
            clearPendingDriveIntent();
            completeDriveSwitch(autoSyncRef.current.triggerSmartPullCheck, showToast);
            return;
          }
          const accessToken = await resolveDriveAccessToken(preferRedirect);
          if (!accessToken) return;
          clearPendingDriveIntent();
          if (intent === "backup") await executeDriveBackupWithToken(accessToken);
          else if (intent === "restore") await executeDriveRestoreWithToken(accessToken, { startedAdoptionSeq: action.startSeq });
          else await completeDriveRefresh(autoSyncRef.current.flushPendingPushNow, accessToken, showToast);
        } catch (error) {
          clearPendingDriveIntent();
          if (!preferRedirect && error instanceof GoogleDriveError && error.code === "AUTH_FAILED") setLastFailedIntent(intent);
          const message = formatBackupErrorMessage(error, "Google Drive oturumu açılamadı. Mevcut verileriniz korundu.");
          setErrorMsg(message); showToast(message, "warning");
        } finally {
          setBusyAction(null);
        }
      });
    });
  };

  const handlePreviewDriveVersion = (
    fileId: string,
    opts: { isHistoricalRollback?: boolean; fromConflict?: boolean } = {},
  ) => {
    const versionGate = evaluateVersionWriteGate();
    if (versionGate.blocked) {
      const msg = versionGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
      setErrorMsg(msg);
      showToast(msg, "info");
      return;
    }
    void driveGuard.runGuarded(async () => {
      const action = beginGuardedAction(stateRef.current);
      autoSyncRef.current.cancelPendingPush?.();
      setErrorMsg(null);
      setPendingRestore(null);
      setBusyAction("drive_restore");
      await withVersionBusy(async () => {
        try {
          const accessToken = await resolveDriveAccessToken(false);
          if (!accessToken) return;
          const headFileId = readDriveSyncMeta().lastKnownRemoteFileId ?? undefined;
          await runManualDriveRestoreWithToken(accessToken, manualDeps, {
            fileId, isHistoricalRollback: opts.isHistoricalRollback,
            headFileId, fromConflict: opts.fromConflict, startedAdoptionSeq: action.startSeq,
          });
        } catch (error) {
          const message = formatBackupErrorMessage(error, "Seçilen Drive sürümü okunamadı. Mevcut verileriniz korundu.");
          setErrorMsg(message); showToast(message, "warning");
        } finally {
          setBusyAction(null);
        }
      });
    });
  };

  const handleDriveDisconnect = () => {
    void driveGuard.runGuarded(async () => {
      autoSyncRef.current.cancelPendingPush?.();
      setErrorMsg(null);
      setPendingRestore(null);
      setLastFailedIntent(null);
      setLocalConflictBranches([]);
      setLocalPreviousVersions([]);
      await performDriveDisconnect();
      setLastDriveBackupAt(null);
      showToast("Google Drive bağlantısı kesildi. Cihazdaki verileriniz korundu.", "info");
    });
  };

  const handleDriveRedirectFallback = () => {
    if (!lastFailedIntent) return;
    runDriveIntent(lastFailedIntent, true);
  };

  const { handleFileExport, handleFileSelected } = createFileBackupActions({
    stateRef,
    isStorageProtectionLocked: isStorageBackupBlocked,
    runFileGuarded: fileGuard.runGuarded,
    setBusyAction,
    setErrorMsg,
    setLastFailedIntent,
    setPendingRestore,
    showToast,
  });

  const handleLockDriveSession = () => {
    lockDriveSessionPassphrase();
    setDrivePassphrase("");
    setSessionUnlocked(false);
    showToast("Yedekleme oturumu kilitlendi. Yeni yedek için tekrar parola gerekecek.", "info");
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    confirmPendingRestoreAction(pendingRestore, {
      onRestoreRef,
      autoSyncRef,
      setPendingRestore,
      setErrorMsg,
      setLastDriveBackupAt,
      showToast,
      updateLocalMeta: (iso) => updateDriveSyncMeta({ dirtyAt: null, localUpdatedAt: iso }),
    });
  };

  const handleCancelRestore = () => setPendingRestore(null);

  const conflictBranches =
    localConflictBranches.length > 0 ? localConflictBranches : (autoSync.conflictBranches ?? []);
  const previousVersions =
    localPreviousVersions.length > 0 ? localPreviousVersions : (autoSync.previousVersions ?? []);

  return {
    lastDriveBackupAt,
    isWebView,
    driveConfigured,
    busyAction,
    isBusy,
    driveDisabled,
    storageBackupBlocked,
    errorMsg,
    lastFailedIntent,
    pendingRestore,
    conflictBranches,
    previousVersions,
    drivePassphrase,
    setDrivePassphrase,
    passphraseOpen,
    setPassphraseOpen,
    sessionUnlocked,
    handleLockDriveSession,
    autoSync,
    hasExternalAutoSync: Boolean(externalAutoSync),
    handleDriveBackup: () => runDriveIntent("backup"),
    handleDriveRestore: () => runDriveIntent("restore"),
    handlePreviewDriveVersion,
    handleDriveRefreshSession: () => runDriveIntent("refresh"),
    handleDriveSwitchAccount: () => runDriveIntent("switch"),
    handleDriveDisconnect,
    handleDriveRedirectFallback,
    handleFileExport,
    handleFileSelected,
    handleConfirmRestore,
    handleCancelRestore,
  };
}
