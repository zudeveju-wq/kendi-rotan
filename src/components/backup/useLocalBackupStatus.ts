"use client";

import { useEffect, useMemo, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { getDriveSyncAttentionKind } from "@/components/dashboard/DriveSyncAttentionBar";
import type { DriveSyncMeta } from "./driveAutoSyncState";
import type { DriveAutoSyncController } from "./useDriveAutoSync";
import {
  LOCAL_BACKUP_STATE_EVENT,
  countActiveVaultRecords,
  hasAnyBackup,
} from "./localBackupState";

export function isBackupReminderBlockedByAlerts(input: {
  driveAutoSync: Pick<
    DriveAutoSyncController,
    | "autoSyncEnabled"
    | "isAutoSyncing"
    | "syncMeta"
    | "pendingContinuePrompt"
    | "newerRemoteBackup"
    | "autoLoadedUndo"
    | "pendingRemotePreview"
    | "remoteActionError"
  >;
  versionStatus: string;
  storageProtectionLocked: boolean;
}): boolean {
  const { driveAutoSync, versionStatus, storageProtectionLocked } = input;
  if (versionStatus === "stale" || storageProtectionLocked || driveAutoSync.isAutoSyncing) {
    return true;
  }
  if (
    getDriveSyncAttentionKind({
      autoSyncEnabled: driveAutoSync.autoSyncEnabled,
      isAutoSyncing: driveAutoSync.isAutoSyncing,
      syncMeta: driveAutoSync.syncMeta,
      hasOpenContinuePrompt: Boolean(driveAutoSync.pendingContinuePrompt),
    }) !== null
  ) {
    return true;
  }
  return Boolean(
    driveAutoSync.newerRemoteBackup ||
      driveAutoSync.pendingContinuePrompt ||
      driveAutoSync.autoLoadedUndo ||
      driveAutoSync.pendingRemotePreview ||
      driveAutoSync.remoteActionError,
  );
}

export function useLocalBackupStatus(
  hydrated: boolean,
  state: StoredAppState,
  syncMeta: DriveSyncMeta,
): { hasBackup: boolean; activeRecordCount: number } {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    window.addEventListener(LOCAL_BACKUP_STATE_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(LOCAL_BACKUP_STATE_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);

  const hasBackup = useMemo(
    () => (hydrated ? hasAnyBackup(syncMeta) : false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hydrated, syncMeta, tick],
  );
  const activeRecordCount = useMemo(() => countActiveVaultRecords(state), [state]);

  return { hasBackup, activeRecordCount };
}
