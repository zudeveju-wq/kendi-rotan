"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { BackupError, createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { exportBackupToFile, readBackupFromFile } from "@/lib/backup/fileBackup";
import {
  GoogleDriveError,
  handleRedirectAuthCallback,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  loadGoogleIdentityScript,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import {
  STORAGE_QUOTA_RESTORE_WARNING,
  clearPendingDriveIntent,
  consumePendingDriveIntent,
  formatBackupErrorMessage,
  readLastDriveBackupAt,
  resolveFileExportFeedback,
  savePendingDriveIntent,
  writeLastDriveBackupAt,
  type DrivePendingIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import {
  DRIVE_SYNC_META_EVENT,
  enableDriveAutoSyncOnFirstConnect,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";
import {
  buildDriveBackupPayload,
  completeDriveRefresh,
  completeDriveSwitch,
  performDriveDisconnect,
  performDriveSwitchAccount,
  resolveDriveAccessToken,
  resolveDriveRestoreOutcome,
  syncDriveE2eeMetaAfterUpload,
} from "./driveBackupFlowHelpers";
import {
  useDriveAutoSync,
  type DriveAutoSyncController,
} from "./useDriveAutoSync";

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
  const [drivePassphrase, setDrivePassphrase] = useState("");
  const [passphraseOpen, setPassphraseOpen] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const passphraseRef = useRef(drivePassphrase);
  passphraseRef.current = drivePassphrase;
  const onRestoreRef = useRef(onRestoreState);
  onRestoreRef.current = onRestoreState;
  const autoSyncRef = useRef(autoSync);
  autoSyncRef.current = autoSync;
  const redirectProcessedRef = useRef(false);

  const driveConfigured = isGoogleDriveConfigured();
  const isBusy =
    busyAction !== null ||
    driveGuard.isSubmitting ||
    fileGuard.isSubmitting ||
    autoSync.remoteActionBusy;
  const driveDisabled = isBusy || !driveConfigured || isWebView;

  const executeDriveBackupWithToken = useCallback(
    async (accessToken: string) => {
      setBusyAction("drive_backup");
      setErrorMsg(null);
      try {
        const pkg = await buildDriveBackupPayload(stateRef.current, passphraseRef.current);
        const meta = await uploadBackupToDrive(accessToken, pkg);
        const savedAt = meta.modifiedTime || pkg.exportedAt;
        writeLastDriveBackupAt(savedAt);
        setLastDriveBackupAt(savedAt);
        syncDriveE2eeMetaAfterUpload(pkg);
        autoSyncRef.current.notifyManualSyncComplete(savedAt, { clearDirty: true });
        showToast("Verileriniz Google Drive'a güvenle yedeklendi.", "success");
      } catch (error) {
        const message = formatBackupErrorMessage(
          error,
          "Google Drive'a yedeklenirken bir sorun oluştu. Mevcut verileriniz korundu.",
        );
        setErrorMsg(message);
        showToast(message, "warning");
      } finally {
        setBusyAction(null);
      }
    },
    [showToast],
  );

  const executeDriveRestoreWithToken = useCallback(
    async (accessToken: string) => {
      setBusyAction("drive_restore");
      setErrorMsg(null);
      setPendingRestore(null);
      try {
        const outcome = await resolveDriveRestoreOutcome(accessToken, stateRef.current, passphraseRef.current);
        if (outcome.kind === "immediate") {
          const syncedAt = outcome.remoteModifiedTime ?? outcome.envelope.exportedAt;
          if (onRestoreRef.current(outcome.envelope.payload) === false) {
            setErrorMsg(STORAGE_QUOTA_RESTORE_WARNING);
            showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
            return;
          }
          writeLastDriveBackupAt(syncedAt);
          setLastDriveBackupAt(syncedAt);
          autoSyncRef.current.notifyManualSyncComplete(outcome.envelope.exportedAt, { clearDirty: true, isRestore: true, remoteModifiedTime: outcome.remoteModifiedTime, checksumSha256: outcome.envelope.checksumSha256 });
          showToast("Google Drive yedeği başarıyla geri yüklendi.", "success");
          return;
        }
        setPendingRestore(outcome.preview);
        showToast("Google Drive yedeği bulundu. Aşağıdaki karttan onaylayın.", "info");
      } catch (error) {
        if (error instanceof BackupError && (error.code === "PASSPHRASE_REQUIRED" || error.code === "DECRYPTION_FAILED")) {
          setPassphraseOpen(true);
        }
        const message = formatBackupErrorMessage(
          error,
          "Google Drive yedeği okunamadı. Mevcut verileriniz korundu.",
        );
        setErrorMsg(message);
        showToast(message, "warning");
      } finally {
        setBusyAction(null);
      }
    },
    [showToast],
  );

  useEffect(() => {
    setLastDriveBackupAt(readLastDriveBackupAt());
    const embedded = isEmbeddedWebView();
    setIsWebView(embedded);
    if (driveConfigured && !embedded) void loadGoogleIdentityScript().catch(() => undefined);

    const onMetaChange = () => setLastDriveBackupAt(readLastDriveBackupAt());
    if (typeof window !== "undefined") window.addEventListener(DRIVE_SYNC_META_EVENT, onMetaChange);
    return () => {
      if (typeof window !== "undefined") window.removeEventListener(DRIVE_SYNC_META_EVENT, onMetaChange);
    };
  }, [driveConfigured]);

  useEffect(() => {
    if (redirectProcessedRef.current || typeof window === "undefined") return;
    redirectProcessedRef.current = true;

    const search = window.location.search;
    if (!search) return;

    void (async () => {
      let token: string | null = null;
      try {
        token = await handleRedirectAuthCallback(search);
      } catch (error) {
        clearPendingDriveIntent();
        const message = formatBackupErrorMessage(
          error,
          "Google yetkilendirmesi tamamlanamadı. Lütfen yeniden deneyin.",
        );
        setErrorMsg(message);
        showToast(message, "warning");
        return;
      }

      if (!token) return;

      enableDriveAutoSyncOnFirstConnect();
      updateDriveSyncMeta({ sessionNeedsRefresh: false });

      const pendingIntent = consumePendingDriveIntent();
      if (pendingIntent === "backup") {
        void executeDriveBackupWithToken(token);
      } else if (pendingIntent === "restore") {
        void executeDriveRestoreWithToken(token);
      } else if (pendingIntent === "refresh") {
        void completeDriveRefresh(autoSyncRef.current.flushPendingPushNow, token, showToast).catch(
          (error) => {
            const message = formatBackupErrorMessage(
              error,
              "Google Drive oturumu yenilenemedi. Mevcut verileriniz korundu.",
            );
            setErrorMsg(message);
            showToast(message, "warning");
          },
        );
      } else if (pendingIntent === "switch") {
        completeDriveSwitch(autoSyncRef.current.triggerSmartPullCheck, showToast);
      } else {
        showToast("Google Drive bağlantısı hazır.", "info");
      }
    })();
  }, [executeDriveBackupWithToken, executeDriveRestoreWithToken, showToast]);

  const runDriveIntent = (intent: DrivePendingIntent, preferRedirect = false) => {
    void driveGuard.runGuarded(async () => {
      autoSyncRef.current.cancelPendingPush?.();
      setErrorMsg(null);
      setPendingRestore(null);
      setLastFailedIntent(null);
      savePendingDriveIntent(intent);
      setBusyAction(
        intent === "backup" ? "drive_backup" : intent === "restore" ? "drive_restore" : null,
      );
      try {
        if (intent === "switch") {
          autoSyncRef.current.cancelPendingPush?.();
          setLastDriveBackupAt(null);
          const auth = await performDriveSwitchAccount(preferRedirect);
          if (auth.status === "redirecting") return;
          clearPendingDriveIntent();
          completeDriveSwitch(autoSyncRef.current.triggerSmartPullCheck, showToast);
          return;
        }
        const accessToken = await resolveDriveAccessToken(preferRedirect);
        if (!accessToken) return;
        clearPendingDriveIntent();
        if (intent === "backup") {
          await executeDriveBackupWithToken(accessToken);
        } else if (intent === "restore") {
          await executeDriveRestoreWithToken(accessToken);
        } else {
          await completeDriveRefresh(autoSyncRef.current.flushPendingPushNow, accessToken, showToast);
        }
      } catch (error) {
        clearPendingDriveIntent();
        if (!preferRedirect && error instanceof GoogleDriveError && error.code === "AUTH_FAILED") {
          setLastFailedIntent(intent);
        }
        const message = formatBackupErrorMessage(
          error,
          "Google Drive oturumu açılamadı. Mevcut verileriniz korundu.",
        );
        setErrorMsg(message);
        showToast(message, "warning");
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleDriveDisconnect = () => {
    void driveGuard.runGuarded(async () => {
      autoSyncRef.current.cancelPendingPush?.();
      setErrorMsg(null);
      setPendingRestore(null);
      setLastFailedIntent(null);
      await performDriveDisconnect();
      setLastDriveBackupAt(null);
      showToast("Google Drive bağlantısı kesildi. Cihazdaki verileriniz korundu.", "info");
    });
  };

  const handleDriveRedirectFallback = () => {
    if (!lastFailedIntent) return;
    runDriveIntent(lastFailedIntent, true);
  };

  const handleFileExport = () => {
    void fileGuard.runGuarded(async () => {
      setBusyAction("file_export");
      setErrorMsg(null);
      setLastFailedIntent(null);
      try {
        const envelope = await createBackupEnvelope(stateRef.current);
        const feedback = resolveFileExportFeedback(await exportBackupToFile(envelope));
        if (feedback.toast) showToast(feedback.toast, "success");
        if (feedback.error) setErrorMsg(feedback.error);
      } catch (error) {
        setErrorMsg(
          formatBackupErrorMessage(
            error,
            "Yedek dosyası hazırlanamadı. Lütfen tekrar deneyin.",
          ),
        );
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleFileSelected = (file: File) => {
    void fileGuard.runGuarded(async () => {
      setBusyAction("file_import");
      setErrorMsg(null);
      setLastFailedIntent(null);
      setPendingRestore(null);
      try {
        const result = await readBackupFromFile(file);
        setPendingRestore({
          source: "file",
          envelope: result.envelope,
          summary: result.summary,
          fileName: file.name,
        });
      } catch (error) {
        setErrorMsg(
          formatBackupErrorMessage(
            error,
            "Yedek dosyası okunamadı. Mevcut verileriniz korundu.",
          ),
        );
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    const { source: restoredSource, envelope, summary, remoteModifiedTime } = pendingRestore;
    setPendingRestore(null);
    setErrorMsg(null);
    if (onRestoreState(envelope.payload) === false) {
      setErrorMsg(STORAGE_QUOTA_RESTORE_WARNING);
      showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
      return;
    }
    if (restoredSource === "drive") {
      const syncedAt = remoteModifiedTime ?? envelope.exportedAt;
      writeLastDriveBackupAt(syncedAt);
      setLastDriveBackupAt(syncedAt);
      autoSyncRef.current.notifyManualSyncComplete(envelope.exportedAt, { clearDirty: true, isRestore: true, remoteModifiedTime, checksumSha256: envelope.checksumSha256 });
    } else {
      updateDriveSyncMeta({ dirtyAt: null, localUpdatedAt: envelope.exportedAt });
    }
    showToast(
      restoredSource === "drive"
        ? `Drive yedeği geri yüklendi (${summary.assetCount} varlık, ${summary.tradeCount} işlem).`
        : `Yedek dosyasındaki veriler geri yüklendi (${summary.assetCount} varlık, ${summary.tradeCount} işlem).`,
      "success",
    );
  };

  const handleCancelRestore = () => setPendingRestore(null);

  return {
    lastDriveBackupAt,
    isWebView,
    driveConfigured,
    busyAction,
    isBusy,
    driveDisabled,
    errorMsg,
    lastFailedIntent,
    pendingRestore,
    drivePassphrase,
    setDrivePassphrase,
    passphraseOpen,
    setPassphraseOpen,
    autoSync,
    hasExternalAutoSync: Boolean(externalAutoSync),
    handleDriveBackup: () => runDriveIntent("backup"),
    handleDriveRestore: () => runDriveIntent("restore"),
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
