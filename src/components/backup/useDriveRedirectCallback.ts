"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { beginGuardedAction } from "@/components/dashboard/externalAdoptionSignal";
import {
  VERSION_STALE_BLOCK_MESSAGE,
  evaluateVersionWriteGate,
  waitForInitialVersionCheck,
} from "@/components/pwa/versionStaleSignal";
import { withVersionBusy } from "@/components/pwa/versionBusyGuard";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { handleRedirectAuthCallback } from "@/lib/backup/googleDriveBackup";
import {
  clearPendingDriveIntent,
  consumePendingDriveIntentRecord,
  formatBackupErrorMessage,
} from "./backupUiHelpers";
import { enableDriveAutoSyncOnFirstConnect, updateDriveSyncMeta } from "./driveAutoSyncState";
import { completeDriveRefresh, completeDriveSwitch } from "./driveBackupFlowHelpers";
import {
  EXTERNAL_ADOPT_REDIRECT_RESTORE_CANCEL_MESSAGE,
  readCurrentPersistedSemanticFingerprint,
} from "./redirectRestoreFingerprint";
import type { DriveAutoSyncController } from "./useDriveAutoSync";

export interface UseDriveRedirectCallbackParams {
  stateRef: MutableRefObject<StoredAppState>;
  autoSyncRef: MutableRefObject<DriveAutoSyncController>;
  executeDriveBackupWithToken: (token: string) => Promise<void>;
  executeDriveRestoreWithToken: (
    token: string,
    options?: { startedAdoptionSeq?: number; forcePreview?: boolean },
  ) => Promise<void>;
  setErrorMsg: (message: string | null) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

export function useDriveRedirectCallback({
  stateRef,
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
      if (!search) return;

      await waitForInitialVersionCheck();
      const versionGate = evaluateVersionWriteGate();
      if (versionGate.blocked) {
        const msg = versionGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
        setErrorMsg(msg);
        showToast(msg, "info");
        return;
      }

      await withVersionBusy(async () => {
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

        const pending = consumePendingDriveIntentRecord();
        const pendingIntent = pending?.intent ?? null;
        if (pendingIntent === "backup") {
          await executeDriveBackupWithToken(token);
        } else if (pendingIntent === "restore") {
          const action = beginGuardedAction(stateRef.current);
          if (pending?.stateFingerprint) {
            const currentFingerprint = await readCurrentPersistedSemanticFingerprint(action.startState);
            if (
              !action.assertNotAdopted(() => {
                setErrorMsg(EXTERNAL_ADOPT_REDIRECT_RESTORE_CANCEL_MESSAGE);
                showToast(EXTERNAL_ADOPT_REDIRECT_RESTORE_CANCEL_MESSAGE, "info");
              })
            ) {
              return;
            }
            if (!currentFingerprint || currentFingerprint !== pending.stateFingerprint) {
              setErrorMsg(EXTERNAL_ADOPT_REDIRECT_RESTORE_CANCEL_MESSAGE);
              showToast(EXTERNAL_ADOPT_REDIRECT_RESTORE_CANCEL_MESSAGE, "info");
              return;
            }
            await executeDriveRestoreWithToken(token, { startedAdoptionSeq: action.startSeq });
          } else {
            await executeDriveRestoreWithToken(token, {
              forcePreview: true,
              startedAdoptionSeq: action.startSeq,
            });
          }
        } else if (pendingIntent === "refresh") {
          await completeDriveRefresh(autoSyncRef.current.flushPendingPushNow, token, showToast).catch(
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
      });
    })();
  }, [autoSyncRef, executeDriveBackupWithToken, executeDriveRestoreWithToken, setErrorMsg, showToast, stateRef]);
}
