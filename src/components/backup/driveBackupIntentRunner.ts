import type { MutableRefObject } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  beginGuardedAction,
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
} from "@/components/dashboard/externalAdoptionSignal";
import {
  captureDriveAuthSessionStamp,
  DRIVE_AUTH_SESSION_CHANGED_MESSAGE,
  isDriveAuthSessionStampMatch,
  type DriveAuthSessionStamp,
} from "@/lib/backup/driveAuthSessionStamp";
import { clearGoogleDriveToken, GoogleDriveError } from "@/lib/backup/googleDriveBackup";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  clearPendingDriveIntent,
  formatBackupErrorMessage,
  savePendingDriveIntent,
  type DrivePendingIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import { readDriveSyncMeta, updateDriveSyncMeta } from "./driveAutoSyncState";
import {
  completeDriveRefresh,
  completeDriveSwitch,
  performDriveSwitchAccount,
  resolveDriveAccessToken,
  validateManualDriveBackupPreflight,
} from "./driveBackupFlowHelpers";
import { computeSemanticStateFingerprint } from "./redirectRestoreFingerprint";
import type { DriveAutoSyncController } from "./useDriveAutoSync";
import type { BackupBusyAction } from "./useDriveAndFileBackup";

export interface DriveIntentRunnerDeps {
  stateRef: MutableRefObject<StoredAppState>;
  autoSyncRef: MutableRefObject<DriveAutoSyncController>;
  unlockSeqRef: MutableRefObject<number>;
  resolveEffectivePassphrase: () => string;
  setBusyAction: (action: BackupBusyAction) => void;
  setErrorMsg: (msg: string | null) => void;
  setPendingRestore: (preview: PendingRestorePreview | null) => void;
  setLastFailedIntent: (intent: DrivePendingIntent | null) => void;
  setPassphraseOpen: (open: boolean) => void;
  setDrivePassphrase: (value: string) => void;
  setLastDriveBackupAt: (iso: string | null) => void;
  setLocalConflictBranches: (branches: DriveVersionSummary[]) => void;
  setLocalPreviousVersions: (versions: DriveVersionSummary[]) => void;
  executeDriveBackupWithToken: (
    token: string,
    opts?: { encryptionRequested?: boolean; startedEpoch?: number; startedEncryptionRequestSeq?: number },
  ) => Promise<void>;
  executeDriveRestoreWithToken: (
    token: string,
    opts?: { startedAdoptionSeq?: number; forcePreview?: boolean; startedEpoch?: number },
  ) => Promise<void>;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

async function runSwitchAccountFlow(
  preferRedirect: boolean,
  deps: DriveIntentRunnerDeps,
  onStampCaptured: (stamp: DriveAuthSessionStamp) => void,
): Promise<void> {
  deps.unlockSeqRef.current += 1;
  deps.setDrivePassphrase("");
  deps.autoSyncRef.current.cancelPendingPush?.();
  deps.setLastDriveBackupAt(null);
  deps.setLocalConflictBranches([]);
  deps.setLocalPreviousVersions([]);
  const switchPromise = performDriveSwitchAccount(preferRedirect);
  const switchStamp = captureDriveAuthSessionStamp();
  onStampCaptured(switchStamp);
  const auth = await switchPromise;
  if (auth.status === "redirecting") return;
  if (!isDriveAuthSessionStampMatch(switchStamp)) {
    clearGoogleDriveToken();
    throw new GoogleDriveError("AUTH_FAILED", DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
  }
  clearPendingDriveIntent();
  completeDriveSwitch(deps.autoSyncRef.current.triggerSmartPullCheck, deps.showToast);
}

async function prepareIntentContext(
  intent: DrivePendingIntent,
  deps: DriveIntentRunnerDeps,
): Promise<{
  ok: true;
  startSeq: number;
  startStamp: DriveAuthSessionStamp;
  encryptionRequested: boolean;
  startedEncryptionRequestSeq: number;
} | { ok: false }> {
  const action = beginGuardedAction(deps.stateRef.current);
  const effectivePassphraseAtClick = intent === "backup" ? deps.resolveEffectivePassphrase() : "";
  const encryptionRequested = intent === "backup" && effectivePassphraseAtClick.length > 0;
  let startedEncryptionRequestSeq = readDriveSyncMeta().encryptionRequestSeq ?? 0;
  if (intent === "backup") {
    const curMeta = readDriveSyncMeta();
    const preflightErr = validateManualDriveBackupPreflight(
      effectivePassphraseAtClick,
      curMeta.e2eeEnabled === true,
    );
    if (preflightErr) {
      deps.setPassphraseOpen(true);
      const message = formatBackupErrorMessage(preflightErr, preflightErr.message);
      deps.setErrorMsg(message);
      deps.showToast(message, "warning");
      return { ok: false };
    }
    if (encryptionRequested) {
      startedEncryptionRequestSeq = (curMeta.encryptionRequestSeq ?? 0) + 1;
      updateDriveSyncMeta({
        pendingEncryptionRequest: true,
        e2eeSyncPaused: true,
        encryptionRequestSeq: startedEncryptionRequestSeq,
      });
    } else {
      startedEncryptionRequestSeq = curMeta.encryptionRequestSeq ?? 0;
    }
  }
  const stateFingerprint =
    intent === "restore" ? await computeSemanticStateFingerprint(action.startState) : undefined;
  if (
    intent === "restore" &&
    !action.assertNotAdopted(() => {
      deps.setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    })
  ) {
    return { ok: false };
  }
  const startStamp = captureDriveAuthSessionStamp();
  if (intent !== "switch") {
    savePendingDriveIntent(intent, Date.now(), {
      ...(stateFingerprint ? { stateFingerprint } : {}),
      sessionStamp: startStamp,
      ...(encryptionRequested ? { encryptionRequested: true } : {}),
      ...(intent === "backup" ? { encryptionRequestSeq: startedEncryptionRequestSeq } : {}),
    });
  }
  return {
    ok: true,
    startSeq: action.startSeq,
    startStamp,
    encryptionRequested,
    startedEncryptionRequestSeq,
  };
}

export async function executeDriveIntentAction(
  intent: DrivePendingIntent,
  preferRedirect: boolean,
  deps: DriveIntentRunnerDeps,
): Promise<void> {
  deps.autoSyncRef.current.cancelPendingPush?.();
  deps.setErrorMsg(null);
  deps.setPendingRestore(null);
  deps.setLastFailedIntent(null);
  if (intent === "switch") {
    let switchStamp: DriveAuthSessionStamp | null = null;
    try {
      await runSwitchAccountFlow(preferRedirect, deps, (s) => { switchStamp = s; });
    } catch (error) {
      clearPendingDriveIntent();
      if (switchStamp && isDriveAuthSessionStampMatch(switchStamp)) {
        updateDriveSyncMeta({ sessionNeedsRefresh: true });
      }
      if (!preferRedirect && error instanceof GoogleDriveError && error.code === "AUTH_FAILED") {
        deps.setLastFailedIntent(intent);
      }
      const message = formatBackupErrorMessage(error, "Google Drive oturumu açılamadı. Mevcut verileriniz korundu.");
      deps.setErrorMsg(message);
      deps.showToast(message, "warning");
    } finally {
      deps.setBusyAction(null);
    }
    return;
  }
  const ctx = await prepareIntentContext(intent, deps);
  if (!ctx.ok) return;
  deps.setBusyAction(intent === "backup" ? "drive_backup" : intent === "restore" ? "drive_restore" : null);
  try {
    const accessToken = await resolveDriveAccessToken(preferRedirect, ctx.startStamp);
    if (!accessToken) return;
    clearPendingDriveIntent();
    if (intent === "backup") {
      await deps.executeDriveBackupWithToken(accessToken, {
        encryptionRequested: ctx.encryptionRequested,
        startedEpoch: ctx.startStamp.epoch,
        startedEncryptionRequestSeq: ctx.startedEncryptionRequestSeq,
      });
    } else if (intent === "restore") {
      await deps.executeDriveRestoreWithToken(accessToken, {
        startedAdoptionSeq: ctx.startSeq,
        startedEpoch: ctx.startStamp.epoch,
      });
    } else await completeDriveRefresh(
      deps.autoSyncRef.current.flushPendingPushNow,
      accessToken,
      deps.showToast,
      deps.autoSyncRef.current.triggerSmartPullCheck,
    );
  } catch (error) {
    clearPendingDriveIntent();
    if (!preferRedirect && error instanceof GoogleDriveError && error.code === "AUTH_FAILED") {
      deps.setLastFailedIntent(intent);
    }
    const message = formatBackupErrorMessage(error, "Google Drive oturumu açılamadı. Mevcut verileriniz korundu.");
    deps.setErrorMsg(message);
    deps.showToast(message, "warning");
  } finally {
    deps.setBusyAction(null);
  }
}
