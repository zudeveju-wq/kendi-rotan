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
    if (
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
