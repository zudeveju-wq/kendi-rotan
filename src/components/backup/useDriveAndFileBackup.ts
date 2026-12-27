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
import { captureDriveAuthSessionStamp } from "@/lib/backup/driveAuthSessionStamp";
import {
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  loadGoogleIdentityScript,
} from "@/lib/backup/googleDriveBackup";
import {
  clearPendingDriveIntent, formatBackupErrorMessage, readLastDriveBackupAt,
  savePendingDriveIntent, type DrivePendingIntent, type PendingRestorePreview,
} from "./backupUiHelpers";
import { readDriveAutoSyncEnabled, readDriveSyncMeta, updateDriveSyncMeta } from "./driveAutoSyncState";
import { subscribeDriveMetaAndCrossTabStorage } from "./driveAutoSyncHelpers";
import { buildConflictCopyPreview, readDriveConflictCopies, type DriveConflictCopyRecord } from "./driveConflictCopy";
import { performDriveDisconnect, resolveDriveAccessToken } from "./driveBackupFlowHelpers";
import { executeDriveIntentAction } from "./driveBackupIntentRunner";
import {
  confirmPendingRestoreAction, runManualDriveBackupWithToken, runManualDriveRestoreWithToken,
} from "./driveManualBackupActions";
import { runUnlockDrivePassphraseAction } from "./drivePassphraseUnlock";
import {
  getUnlockedDriveSessionPassphrase, isDriveSessionUnlocked,
  lockDriveSessionPassphrase, subscribeDriveSessionLock,
} from "./driveSessionMemory";
import { useDriveAutoSync, type DriveAutoSyncController } from "./useDriveAutoSync";
import { useLivePreviewRefresh } from "./useDrivePreviewGuards";
import { useDriveRedirectCallback } from "./useDriveRedirectCallback";
import { createFileBackupActions } from "./useFileBackupActions";

export type BackupBusyAction =
  | "drive_backup"
  | "drive_restore"
  | "drive_unlock"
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
  const [conflictCopies, setConflictCopies] = useState<DriveConflictCopyRecord[]>([]);
  const conflictCopy = conflictCopies.length > 0 ? conflictCopies[conflictCopies.length - 1] : null;

  const stateRef = useRef(state);
  stateRef.current = state;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const passphraseRef = useRef(drivePassphrase);
  passphraseRef.current = drivePassphrase;
  const unlockSeqRef = useRef(0);
  const lastMetaEpochRef = useRef(readDriveSyncMeta().syncSessionEpoch ?? 0);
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
    async (
      accessToken: string,
      opts?: { encryptionRequested?: boolean; startedEpoch?: number; startedEncryptionRequestSeq?: number },
    ) => runManualDriveBackupWithToken(accessToken, manualDeps, opts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolveEffectivePassphrase, showToast],
  );

  const executeDriveRestoreWithToken = useCallback(
    async (
      accessToken: string,
      opts?: { startedAdoptionSeq?: number; forcePreview?: boolean; startedEpoch?: number },
    ) => runManualDriveRestoreWithToken(accessToken, manualDeps, opts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolveEffectivePassphrase, showToast],
  );

  useEffect(() => {
    setLastDriveBackupAt(readLastDriveBackupAt());
    setConflictCopies(readDriveConflictCopies());
    setSessionUnlocked(isDriveSessionUnlocked());
    const embedded = isEmbeddedWebView();
    setIsWebView(embedded);
    if (driveConfigured && !embedded) void loadGoogleIdentityScript().catch(() => undefined);

    const onMetaChange = () => {
      setLastDriveBackupAt(readLastDriveBackupAt());
      setConflictCopies(readDriveConflictCopies());
      const nextEpoch = readDriveSyncMeta().syncSessionEpoch ?? 0;
      if (nextEpoch !== lastMetaEpochRef.current) {
        lastMetaEpochRef.current = nextEpoch;
        unlockSeqRef.current += 1;
        lockDriveSessionPassphrase();
        setSessionUnlocked(false);
        setDrivePassphrase("");
        if (pendingRestoreRef.current?.source === "drive") setPendingRestore(null);
      }
    };
    const unsubscribeMeta = subscribeDriveMetaAndCrossTabStorage(onMetaChange);
    const unsubscribeSession = subscribeDriveSessionLock(() => {
      const unlocked = isDriveSessionUnlocked();
      setSessionUnlocked(unlocked);
      if (!unlocked && pendingRestoreRef.current?.source === "drive") {
        setPendingRestore(null);
      }
    });
    const unsubscribeAdopt = subscribeExternalAdoption(() => {
      if (!pendingRestoreRef.current) return;
      setPendingRestore(null);
      setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      showToastRef.current(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    });
    return () => {
      unsubscribeMeta();
      unsubscribeSession();
      unsubscribeAdopt();
    };
  }, [driveConfigured]);

  useLivePreviewRefresh(state, pendingRestore, setPendingRestore);

  useDriveRedirectCallback({
    stateRef, autoSyncRef, executeDriveBackupWithToken, executeDriveRestoreWithToken, setErrorMsg, showToast,
  });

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
      await withVersionBusy(() =>
        executeDriveIntentAction(intent, preferRedirect, {
          stateRef, autoSyncRef, unlockSeqRef, resolveEffectivePassphrase,
          setBusyAction, setErrorMsg, setPendingRestore, setLastFailedIntent,
          setPassphraseOpen, setDrivePassphrase, setLastDriveBackupAt,
          setLocalConflictBranches, setLocalPreviousVersions,
          executeDriveBackupWithToken, executeDriveRestoreWithToken, showToast,
        }),
      );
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
    const frozenConflictHeads = opts.fromConflict
      ? [...(localConflictBranches.length > 0 ? localConflictBranches : (autoSyncRef.current.conflictBranches ?? []))]
      : undefined;
    void driveGuard.runGuarded(async () => {
      const action = beginGuardedAction(stateRef.current);
      autoSyncRef.current.cancelPendingPush?.();
      setErrorMsg(null);
      setPendingRestore(null);
      setBusyAction("drive_restore");
      await withVersionBusy(async () => {
        try {
          const previewStamp = captureDriveAuthSessionStamp();
          savePendingDriveIntent("connect", Date.now(), { sessionStamp: previewStamp });
          const accessToken = await resolveDriveAccessToken(false, previewStamp);
          if (!accessToken) return;
          clearPendingDriveIntent();
          const headFileId = readDriveSyncMeta().lastKnownRemoteFileId ?? undefined;
          await runManualDriveRestoreWithToken(accessToken, manualDeps, {
            fileId, isHistoricalRollback: opts.isHistoricalRollback,
            headFileId, fromConflict: opts.fromConflict,
            ...(frozenConflictHeads && frozenConflictHeads.length > 0
              ? { conflictHeadsSnapshot: frozenConflictHeads }
              : {}),
            startedAdoptionSeq: action.startSeq,
            startedEpoch: previewStamp.epoch,
          });
        } catch (error) {
          clearPendingDriveIntent();
          const message = formatBackupErrorMessage(error, "Seçilen Drive sürümü okunamadı. Mevcut verileriniz korundu.");
          setErrorMsg(message); showToast(message, "warning");
        } finally {
          setBusyAction(null);
        }
      });
    });
  };

  const handleDriveDisconnect = () => {
    unlockSeqRef.current += 1;
    setDrivePassphrase("");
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
    stateRef, isStorageProtectionLocked: isStorageBackupBlocked, runFileGuarded: fileGuard.runGuarded,
    setBusyAction, setErrorMsg, setLastFailedIntent, setPendingRestore, showToast,
  });

  const handleLockDriveSession = () => {
    unlockSeqRef.current += 1;
    lockDriveSessionPassphrase();
    setDrivePassphrase("");
    setSessionUnlocked(false);
    showToast("Yedekleme oturumu kilitlendi. Yeni yedek için tekrar parola gerekecek.", "info");
  };

  const handleUnlockDrivePassphrase = () => {
    unlockSeqRef.current += 1;
    const seq = unlockSeqRef.current;
    void runUnlockDrivePassphraseAction({
      passphrase: passphraseRef.current,
      isCancelled: () => unlockSeqRef.current !== seq,
      setBusy: (busy) => setBusyAction(busy ? "drive_unlock" : null),
      setErrorMsg, setDrivePassphrase, setSessionUnlocked, showToast,
      triggerSmartPullCheck: autoSyncRef.current.triggerSmartPullCheck,
    });
  };

  const handlePreviewConflictCopy = (copyId?: string) => {
    void buildConflictCopyPreview(stateRef.current, copyId)
      .then((preview) => {
        if (preview) setPendingRestore(preview);
      })
      .catch(() => setErrorMsg("Yükleme öncesi cihaz kopyası okunamadı."));
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    confirmPendingRestoreAction(pendingRestore, {
      stateRef, onRestoreRef, autoSyncRef, isStorageProtectionLocked: isStorageBackupBlocked,
      setPendingRestore, setErrorMsg, setLastDriveBackupAt,
      setConflictBranches: setLocalConflictBranches, showToast,
      updateLocalMeta: (iso) =>
        updateDriveSyncMeta({
          dirtyAt: null, localUpdatedAt: iso, clearedLocalDataAt: null, pendingConflictResolution: null,
        }),
    });
  };

  const handleConfirmUseDeviceInConflict = () => {
    const heads = localConflictBranches.length > 0 ? localConflictBranches : (autoSyncRef.current.conflictBranches ?? []);
    const applied = autoSyncRef.current.selectDeviceConflictBranches?.([...heads]) === true;
    if (!applied) return;
    setLocalConflictBranches([]);
    setPendingRestore(null);
    setErrorMsg(null);
    showToast(
      readDriveAutoSyncEnabled()
        ? "Seçiminiz kaydedildi; Google Drive'a yedekleniyor."
        : "Seçiminiz kaydedildi; tamamlamak için Şimdi Yedekle'ye basın.",
      readDriveAutoSyncEnabled() ? "success" : "info",
    );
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
    conflictCopy,
    conflictCopies,
    handlePreviewConflictCopy,
    drivePassphrase,
    setDrivePassphrase,
    passphraseOpen,
    setPassphraseOpen,
    sessionUnlocked,
    handleLockDriveSession,
    handleUnlockDrivePassphrase,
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
    handleConfirmUseDeviceInConflict,
    handleCancelRestore,
  };
}
