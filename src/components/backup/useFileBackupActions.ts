"use client";

import type { MutableRefObject } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
  getExternalAdoptionSeq,
} from "@/components/dashboard/externalAdoptionSignal";
import { isPersistedStorageUnreadable } from "@/components/dashboard/portfolioStoreStorage";
import { STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE } from "@/components/dashboard/storageCorruptionGuard";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { exportBackupToFile, readBackupFromFile } from "@/lib/backup/fileBackup";
import {
  formatBackupErrorMessage,
  resolveFileExportFeedback,
  type DrivePendingIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import type { BackupBusyAction } from "./useDriveAndFileBackup";

export interface UseFileBackupActionsParams {
  stateRef: MutableRefObject<StoredAppState>;
  isStorageProtectionLocked?: () => boolean;
  runFileGuarded: (task: () => Promise<void>) => unknown;
  setBusyAction: (action: BackupBusyAction) => void;
  setErrorMsg: (msg: string | null) => void;
  setLastFailedIntent: (intent: DrivePendingIntent | null) => void;
  setPendingRestore: (preview: PendingRestorePreview | null) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

export function createFileBackupActions({
  stateRef,
  isStorageProtectionLocked,
  runFileGuarded,
  setBusyAction,
  setErrorMsg,
  setLastFailedIntent,
  setPendingRestore,
  showToast,
}: UseFileBackupActionsParams) {
  const handleFileExport = () => {
    if (isStorageProtectionLocked?.() || isPersistedStorageUnreadable()) {
      setErrorMsg(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE);
      showToast(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE, "warning");
      return;
    }
    void runFileGuarded(async () => {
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
    void runFileGuarded(async () => {
      const startedAdoptionSeq = getExternalAdoptionSeq();
      setBusyAction("file_import");
      setErrorMsg(null);
      setLastFailedIntent(null);
      setPendingRestore(null);
      try {
        const result = await readBackupFromFile(file);
        if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
          setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
          showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
          return;
        }
        setPendingRestore({
          source: "file",
          envelope: result.envelope,
          summary: result.summary,
          fileName: file.name,
          capturedAdoptionSeq: startedAdoptionSeq,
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

  return { handleFileExport, handleFileSelected };
}
