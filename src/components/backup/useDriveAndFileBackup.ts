"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import {
  createBackupEnvelope,
  summarizeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import { exportBackupToFile, readBackupFromFile } from "@/lib/backup/fileBackup";
import {
  authorizeGoogleDrive,
  downloadBackupFromDrive,
  GoogleDriveError,
  handleRedirectAuthCallback,
  isEmbeddedWebView,
  isGoogleDriveConfigured,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import {
  clearPendingDriveIntent,
  consumePendingDriveIntent,
  formatBackupErrorMessage,
  readLastDriveBackupAt,
  savePendingDriveIntent,
  writeLastDriveBackupAt,
  type DrivePendingIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import {
  DRIVE_SYNC_META_EVENT,
  enableDriveAutoSyncOnFirstConnect,
  isLocalDataNewerThanBackup,
  readDriveSyncMeta,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";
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
  onRestoreState: (nextState: Partial<StoredAppState>) => void,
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

  const stateRef = useRef(state);
  stateRef.current = state;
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
        const envelope = await createBackupEnvelope(stateRef.current);
        const meta = await uploadBackupToDrive(accessToken, envelope);
        const savedAt = meta.modifiedTime || envelope.exportedAt;
        writeLastDriveBackupAt(savedAt);
        setLastDriveBackupAt(savedAt);
        autoSyncRef.current.notifyManualSyncComplete(savedAt, { clearDirty: true });
        showToast("Verileriniz Google Drive'a güvenle yedeklendi.", "success");
      } catch (error) {
        setErrorMsg(
          formatBackupErrorMessage(
            error,
            "Google Drive'a yedeklenirken bir sorun oluştu. Mevcut verileriniz korundu.",
          ),
        );
      } finally {
        setBusyAction(null);
      }
    },
    [showToast],
  );

  const executeDriveRestoreWithToken = useCallback(async (accessToken: string) => {
    setBusyAction("drive_restore");
    setErrorMsg(null);
    setPendingRestore(null);
    try {
      const envelope = await downloadBackupFromDrive(accessToken);
      const summary = summarizeBackupEnvelope(envelope);
      enableDriveAutoSyncOnFirstConnect();
      updateDriveSyncMeta({ sessionNeedsRefresh: false });
      const freshnessCheck = isLocalDataNewerThanBackup({
        backupExportedAt: envelope.exportedAt,
        state: stateRef.current,
        meta: readDriveSyncMeta(),
      });
      writeLastDriveBackupAt(envelope.exportedAt);
      setLastDriveBackupAt(envelope.exportedAt);
      setPendingRestore({
        source: "drive",
        envelope,
        summary,
        localNewerWarning: freshnessCheck.isLocalNewer,
        localUpdatedAt: freshnessCheck.localTimestamp,
      });
    } catch (error) {
      setErrorMsg(
        formatBackupErrorMessage(
          error,
          "Google Drive yedeği okunamadı. Mevcut verileriniz korundu.",
        ),
      );
    } finally {
      setBusyAction(null);
    }
  }, []);

  useEffect(() => {
    setLastDriveBackupAt(readLastDriveBackupAt());
    setIsWebView(isEmbeddedWebView());

    const onMetaChange = () => setLastDriveBackupAt(readLastDriveBackupAt());
    if (typeof window !== "undefined") {
      window.addEventListener(DRIVE_SYNC_META_EVENT, onMetaChange);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener(DRIVE_SYNC_META_EVENT, onMetaChange);
      }
    };
  }, []);

  useEffect(() => {
    if (redirectProcessedRef.current || typeof window === "undefined") {
      return;
    }
    redirectProcessedRef.current = true;

    const hash = window.location.hash;
    if (!hash) {
      return;
    }

    let token: string | null = null;
    try {
      token = handleRedirectAuthCallback(hash);
    } catch (error) {
      clearPendingDriveIntent();
      setErrorMsg(
        formatBackupErrorMessage(
          error,
          "Google yetkilendirmesi tamamlanamadı. Lütfen yeniden deneyin.",
        ),
      );
      return;
    }

    if (!token) {
      return;
    }

    enableDriveAutoSyncOnFirstConnect();
    updateDriveSyncMeta({ sessionNeedsRefresh: false });

    const pendingIntent = consumePendingDriveIntent();
    if (pendingIntent === "backup") {
      void executeDriveBackupWithToken(token);
    } else if (pendingIntent === "restore") {
      void executeDriveRestoreWithToken(token);
    } else if (pendingIntent === "refresh") {
      void autoSyncRef.current.flushPendingPushNow(token).then((pushed) => {
        showToast(
          pushed
            ? "Bekleyen değişiklikler Google Drive'a yedeklendi."
            : "Google Drive oturumu yenilendi.",
          "success",
        );
      });
    } else {
      showToast("Google Drive bağlantısı hazır.", "info");
    }
  }, [executeDriveBackupWithToken, executeDriveRestoreWithToken, showToast]);

  const runDriveIntent = (intent: DrivePendingIntent, preferRedirect = false) => {
    void driveGuard.runGuarded(async () => {
      setErrorMsg(null);
      setPendingRestore(null);
      setLastFailedIntent(null);
      savePendingDriveIntent(intent);
      try {
        const auth = await authorizeGoogleDrive(preferRedirect ? { preferRedirect: true } : undefined);
        if (auth.status === "redirecting") {
          return;
        }
        clearPendingDriveIntent();
        if (intent === "backup") {
          await executeDriveBackupWithToken(auth.accessToken);
        } else if (intent === "restore") {
          await executeDriveRestoreWithToken(auth.accessToken);
        } else {
          enableDriveAutoSyncOnFirstConnect();
          updateDriveSyncMeta({ sessionNeedsRefresh: false });
          const pushed = await autoSyncRef.current.flushPendingPushNow(auth.accessToken);
          showToast(
            pushed
              ? "Bekleyen değişiklikler Google Drive'a yedeklendi."
              : "Google Drive oturumu yenilendi.",
            "success",
          );
        }
      } catch (error) {
        clearPendingDriveIntent();
        if (!preferRedirect && error instanceof GoogleDriveError && error.code === "AUTH_FAILED") {
          setLastFailedIntent(intent);
        }
        setErrorMsg(
          formatBackupErrorMessage(
            error,
            "Google Drive oturumu açılamadı. Mevcut verileriniz korundu.",
          ),
        );
      }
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
        const fileName = await exportBackupToFile(envelope);
        showToast(`Yedek dosyası indirildi (${fileName}).`, "success");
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
    const restoredSource = pendingRestore.source;
    const restoredExportedAt = pendingRestore.envelope.exportedAt;
    const payload = pendingRestore.envelope.payload;
    setPendingRestore(null);
    setErrorMsg(null);
    onRestoreState(payload);
    if (restoredSource === "drive") {
      writeLastDriveBackupAt(restoredExportedAt);
      setLastDriveBackupAt(restoredExportedAt);
      autoSyncRef.current.notifyManualSyncComplete(restoredExportedAt, {
        clearDirty: true,
        isRestore: true,
      });
    } else {
      updateDriveSyncMeta({ dirtyAt: null, localUpdatedAt: restoredExportedAt });
    }
    showToast(
      restoredSource === "drive"
        ? "Google Drive yedeği başarıyla geri yüklendi."
        : "Yedek dosyasındaki veriler başarıyla geri yüklendi.",
      "success",
    );
  };

  const handleCancelRestore = () => {
    setPendingRestore(null);
  };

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
    autoSync,
    hasExternalAutoSync: Boolean(externalAutoSync),
    handleDriveBackup: () => runDriveIntent("backup"),
    handleDriveRestore: () => runDriveIntent("restore"),
    handleDriveRefreshSession: () => runDriveIntent("refresh"),
    handleDriveRedirectFallback,
    handleFileExport,
    handleFileSelected,
    handleConfirmRestore,
    handleCancelRestore,
  };
}
