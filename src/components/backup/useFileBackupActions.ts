"use client";

import type { MutableRefObject } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
  getExternalAdoptionSeq,
} from "@/components/dashboard/externalAdoptionSignal";
import { isPersistedStorageUnreadable } from "@/components/dashboard/portfolioStoreStorage";
import { STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE } from "@/components/dashboard/storageCorruptionGuard";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { exportBackupToFile, readBackupFromFile } from "@/lib/backup/fileBackup";
import {
  formatBackupErrorMessage,
  resolveFileExportFeedback,
  type DrivePendingIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import { captureRestoreGuardSnapshot } from "./driveRestoreGuards";
import { writeLastFileExportAt } from "./localBackupState";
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
      beginVersionBusy();
      setErrorMsg(null);
      setLastFailedIntent(null);
      try {
        const envelope = await createBackupEnvelope(stateRef.current);
        const exportResult = await exportBackupToFile(envelope);
        if (exportResult.status === "shared" || exportResult.status === "downloaded") {
          writeLastFileExportAt(new Date().toISOString());
        }
        const feedback = resolveFileExportFeedback(exportResult);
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
        endVersionBusy();
        setBusyAction(null);
      }
    });
  };

  const handleFileSelected = (file: File) => {
    const preGate = evaluateVersionWriteGate();
    if (preGate.blocked) {
      const msg = preGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
      setErrorMsg(msg);
      showToast(msg, "info");
      return;
    }
    void runFileGuarded(async () => {
      const startedAdoptionSeq = getExternalAdoptionSeq();
      setBusyAction("file_import");
      beginVersionBusy();
      setErrorMsg(null);
      setLastFailedIntent(null);
      setPendingRestore(null);
      try {
        const result = await readBackupFromFile(file);
        const postGate = evaluateVersionWriteGate();
        if (postGate.blocked) {
          const msg = postGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
          setErrorMsg(msg);
          showToast(msg, "info");
          return;
        }
        if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
          setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
          showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
          return;
        }
        const snap = captureRestoreGuardSnapshot(stateRef.current);
        setPendingRestore({
          source: "file",
          envelope: result.envelope,
          summary: result.summary,
          fileName: file.name,
          capturedAdoptionSeq: startedAdoptionSeq,
          capturedChangeSeq: snap.startedChangeSeq,
          capturedExpectedRaw: snap.capturedExpectedRaw,
          capturedContentSignature: snap.capturedContentSignature,
        });
      } catch (error) {
        setErrorMsg(
          formatBackupErrorMessage(
            error,
            "Yedek dosyası okunamadı. Mevcut verileriniz korundu.",
          ),
        );
      } finally {
        endVersionBusy();
        setBusyAction(null);
      }
    });
  };

  return { handleFileExport, handleFileSelected };
}
