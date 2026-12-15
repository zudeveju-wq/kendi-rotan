"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { handleRedirectAuthCallback } from "@/lib/backup/googleDriveBackup";
import {
  clearPendingDriveIntent,
  consumePendingDriveIntent,
  formatBackupErrorMessage,
} from "./backupUiHelpers";
import { enableDriveAutoSyncOnFirstConnect, updateDriveSyncMeta } from "./driveAutoSyncState";
import { completeDriveRefresh, completeDriveSwitch } from "./driveBackupFlowHelpers";
import type { DriveAutoSyncController } from "./useDriveAutoSync";

export interface UseDriveRedirectCallbackParams {
  autoSyncRef: MutableRefObject<DriveAutoSyncController>;
  executeDriveBackupWithToken: (token: string) => Promise<void>;
  executeDriveRestoreWithToken: (token: string) => Promise<void>;
  setErrorMsg: (message: string | null) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

export function useDriveRedirectCallback({
  autoSyncRef,
  executeDriveBackupWithToken,
  executeDriveRestoreWithToken,
  setErrorMsg,
  showToast,
}: UseDriveRedirectCallbackParams): void {
  const redirectProcessedRef = useRef(false);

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
  }, [autoSyncRef, executeDriveBackupWithToken, executeDriveRestoreWithToken, setErrorMsg, showToast]);
}
