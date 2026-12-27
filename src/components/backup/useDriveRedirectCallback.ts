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
import {
  DRIVE_AUTH_SESSION_CHANGED_MESSAGE,
  isDriveAuthSessionStampMatch,
} from "@/lib/backup/driveAuthSessionStamp";
import {
  clearGoogleDriveToken,
  GoogleDriveError,
  handleRedirectAuthCallback,
} from "@/lib/backup/googleDriveBackup";
import {
  clearPendingDriveIntent,
  consumePendingDriveIntentRecord,
  formatBackupErrorMessage,
  type PendingDriveIntentRecord,
} from "./backupUiHelpers";
import { enableDriveAutoSyncOnFirstConnect, updateDriveSyncMeta } from "./driveAutoSyncState";
import { completeDriveRefresh, completeDriveSwitch } from "./driveBackupFlowHelpers";
import { isDriveSessionStampValid } from "./driveContinueHelpers";
import { getUnlockedDriveSessionPassphrase } from "./driveSessionMemory";
import {
  EXTERNAL_ADOPT_REDIRECT_RESTORE_CANCEL_MESSAGE,
  readCurrentPersistedSemanticFingerprint,
} from "./redirectRestoreFingerprint";
import type { DriveAutoSyncController } from "./useDriveAutoSync";

export interface UseDriveRedirectCallbackParams {
  stateRef: MutableRefObject<StoredAppState>;
  autoSyncRef: MutableRefObject<DriveAutoSyncController>;
  executeDriveBackupWithToken: (
    token: string,
    options?: { encryptionRequested?: boolean; startedEpoch?: number; startedEncryptionRequestSeq?: number },
  ) => Promise<void>;
  executeDriveRestoreWithToken: (
    token: string,
    options?: { startedAdoptionSeq?: number; forcePreview?: boolean; startedEpoch?: number },
  ) => Promise<void>;
  setErrorMsg: (message: string | null) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

function shouldDeferAutoSyncEnable(pending: PendingDriveIntentRecord): boolean {
  return (
    pending.intent === "backup" &&
    pending.encryptionRequested === true &&
    !getUnlockedDriveSessionPassphrase()
  );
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
        let pending: PendingDriveIntentRecord | null = null;
        let pendingConsumed = false;
        const validatePendingBeforeExchange = () => {
          pendingConsumed = true;
          pending = consumePendingDriveIntentRecord();
          if (!pending?.sessionStamp || !isDriveAuthSessionStampMatch(pending.sessionStamp)) {
            throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
          }
          return pending.sessionStamp;
        };
        let token: string | null = null;
        try {
          token = await handleRedirectAuthCallback(search, Date.now(), {
            beforeExchange: validatePendingBeforeExchange,
          });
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
        if (!pendingConsumed) {
          pending = consumePendingDriveIntentRecord();
        }
        if (!pending?.sessionStamp || !isDriveAuthSessionStampMatch(pending.sessionStamp)) {
          clearGoogleDriveToken();
          setErrorMsg(DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
          showToast(DRIVE_AUTH_SESSION_CHANGED_MESSAGE, "warning");
          return;
        }

        if (!shouldDeferAutoSyncEnable(pending)) {
          enableDriveAutoSyncOnFirstConnect();
        }
        updateDriveSyncMeta({ sessionNeedsRefresh: false, accountSwitchInProgress: false });

        const tokenEpoch = pending.sessionStamp.epoch;
        const pendingIntent = pending.intent;
        if (pendingIntent === "backup") {
          await executeDriveBackupWithToken(token, {
            encryptionRequested: pending.encryptionRequested === true,
            startedEpoch: tokenEpoch,
            startedEncryptionRequestSeq: pending.encryptionRequestSeq,
          });
        } else if (pendingIntent === "restore") {
          const action = beginGuardedAction(stateRef.current);
          if (pending?.stateFingerprint) {
            const currentFingerprint = await readCurrentPersistedSemanticFingerprint(action.startState);
            if (!isDriveSessionStampValid(tokenEpoch)) {
              setErrorMsg(DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
              showToast(DRIVE_AUTH_SESSION_CHANGED_MESSAGE, "warning");
              return;
            }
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
            await executeDriveRestoreWithToken(token, {
              startedAdoptionSeq: action.startSeq,
              startedEpoch: tokenEpoch,
            });
          } else {
            await executeDriveRestoreWithToken(token, {
              forcePreview: true,
              startedAdoptionSeq: action.startSeq,
              startedEpoch: tokenEpoch,
            });
          }
        } else if (pendingIntent === "refresh") {
          await completeDriveRefresh(
            autoSyncRef.current.flushPendingPushNow,
            token,
            showToast,
            autoSyncRef.current.triggerSmartPullCheck,
          ).catch(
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
        } else if (pendingIntent === "connect") {
          showToast("Google Drive oturumu açıldı. İşleminizi şimdi yeniden başlatabilirsiniz.", "info");
        } else {
          showToast("Google Drive bağlantısı hazır.", "info");
        }
      });
    })();
  }, [autoSyncRef, executeDriveBackupWithToken, executeDriveRestoreWithToken, setErrorMsg, showToast, stateRef]);
}
