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

export type BackupBusyAction =
  | "drive_backup"
  | "drive_restore"
  | "file_export"
  | "file_import"
  | null;

export function useDriveAndFileBackup(
  state: StoredAppState,
  onRestoreState: (nextState: Partial<StoredAppState>) => void,
) {
  const { showToast } = useActionToast();
  const driveGuard = useSubmitGuard(450);
  const fileGuard = useSubmitGuard(300);

  const [lastDriveBackupAt, setLastDriveBackupAt] = useState<string | null>(null);
  const [isWebView, setIsWebView] = useState(false);
  const [busyAction, setBusyAction] = useState<BackupBusyAction>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedIntent, setLastFailedIntent] = useState<DrivePendingIntent | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestorePreview | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const redirectProcessedRef = useRef(false);

  const driveConfigured = isGoogleDriveConfigured();
  const isBusy = busyAction !== null || driveGuard.isSubmitting || fileGuard.isSubmitting;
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
      writeLastDriveBackupAt(envelope.exportedAt);
      setLastDriveBackupAt(envelope.exportedAt);
      setPendingRestore({ source: "drive", envelope, summary });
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

    const pendingIntent = consumePendingDriveIntent();
    if (pendingIntent === "backup") {
      void executeDriveBackupWithToken(token);
    } else if (pendingIntent === "restore") {
      void executeDriveRestoreWithToken(token);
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
        } else {
          await executeDriveRestoreWithToken(auth.accessToken);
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
    const payload = pendingRestore.envelope.payload;
    setPendingRestore(null);
    setErrorMsg(null);
    onRestoreState(payload);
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
    handleDriveBackup: () => runDriveIntent("backup"),
    handleDriveRestore: () => runDriveIntent("restore"),
    handleDriveRedirectFallback,
    handleFileExport,
    handleFileSelected,
    handleConfirmRestore,
    handleCancelRestore,
  };
}
