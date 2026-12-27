import type { MutableRefObject } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  captureDriveAuthSessionStamp,
  isDriveAuthSessionStampMatch,
} from "@/lib/backup/driveAuthSessionStamp";
import { authorizeGoogleDrive, clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";
import { formatBackupErrorMessage, savePendingDriveIntent } from "./backupUiHelpers";
import { canAutoPushState } from "./driveAutoSyncEngine";
import {
  DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE,
  isDriveAutoPushHeldAfterClear,
} from "./driveClearHold";
import {
  enableDriveAutoSyncOnFirstConnect,
  readDriveSyncMeta,
  updateDriveSyncMeta,
} from "./driveAutoSyncState";

import { markDriveStartupGateReady } from "./driveStartupGateSignal";
import { getActiveDriveSyncLockOwner } from "./driveSyncLock";

export function releaseStartupGateIfOtherLockBusy(promptGateActive: boolean): void {
  if (getActiveDriveSyncLockOwner() !== "smart_pull" && !promptGateActive) {
    markDriveStartupGateReady(false);
  }
}

export function resolveNextRecheckDecision(
  shouldRecheck: boolean,
  counterRef: { current: number },
): boolean {
  if (shouldRecheck && counterRef.current < 3) {
    counterRef.current += 1;
    return true;
  }
  counterRef.current = 0;
  return false;
}

export function handleAutoLoadCopyFailureNotice(params: {
  reason?: "storage_error" | "limit_reached";
  message?: string;
  autoLoaded: boolean;
  lastReasonRef: { current: string | null };
  setRemoteActionError: (error: string | null) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}): void {
  if (params.autoLoaded) {
    params.lastReasonRef.current = null;
    return;
  }
  if (!params.reason || !params.message) return;
  params.setRemoteActionError(params.message);
  if (params.lastReasonRef.current !== params.reason) {
    params.lastReasonRef.current = params.reason;
    params.showToast(params.message, "warning");
  }
}

export function triggerAutoSyncEnableFollowUp(params: {
  state: StoredAppState;
  storageProtectionLocked: boolean;
  flushPendingPushNow: () => Promise<boolean>;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
}): void {
  const meta = readDriveSyncMeta();
  if (
    meta.dirtyAt &&
    !isDriveAutoPushHeldAfterClear(meta) &&
    canAutoPushState(params.state, {
      storageProtectionLocked: params.storageProtectionLocked,
    })
  ) {
    void params.flushPendingPushNow();
  } else {
    void params.triggerSmartPullCheck(true);
  }
}

export async function runDriveSessionRefreshAction(params: {
  stateRef: MutableRefObject<StoredAppState>;
  storageProtectionLockedRef: MutableRefObject<boolean>;
  setRemoteActionBusy: (busy: boolean) => void;
  setRemoteActionError: (error: string | null) => void;
  flushPendingPushNow: (token?: string) => Promise<boolean>;
  triggerSmartPullCheck: (force?: boolean) => Promise<void>;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}): Promise<void> {
  const startStamp = captureDriveAuthSessionStamp();
  params.setRemoteActionBusy(true);
  params.setRemoteActionError(null);
  savePendingDriveIntent("refresh", Date.now(), { sessionStamp: startStamp });
  try {
    const auth = await authorizeGoogleDrive({ expectedStamp: startStamp });
    if (auth.status === "redirecting") return;
    if (!isDriveAuthSessionStampMatch(startStamp)) {
      clearGoogleDriveToken();
      return;
    }
    enableDriveAutoSyncOnFirstConnect();
    updateDriveSyncMeta({ sessionNeedsRefresh: false, accountSwitchInProgress: false });
    const meta = readDriveSyncMeta();
    if (isDriveAutoPushHeldAfterClear(meta)) {
      params.showToast(DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE, "info");
      await params.triggerSmartPullCheck(true);
    } else if (
      meta.dirtyAt &&
      canAutoPushState(params.stateRef.current, {
        storageProtectionLocked: params.storageProtectionLockedRef.current,
      })
    ) {
      const pushed = await params.flushPendingPushNow(auth.accessToken);
      if (pushed) params.showToast("Bekleyen değişiklikler Google Drive'a yedeklendi.", "success");
    } else {
      params.showToast("Google Drive oturumu yenilendi.", "success");
      await params.triggerSmartPullCheck(true);
    }
  } catch (error) {
    params.setRemoteActionError(
      formatBackupErrorMessage(error, "Google Drive oturumu yenilenemedi. Mevcut verileriniz korundu."),
    );
  } finally {
    params.setRemoteActionBusy(false);
  }
}
