import type { MutableRefObject } from "react";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { STORAGE_QUOTA_RESTORE_WARNING } from "./backupUiHelpers";
import { readDriveSyncMeta } from "./driveAutoSyncState";
import {
  clearDriveConflictLastLoadedSignature,
  formatConflictCopyFailureMessage,
  hasPreservableLocalContent,
  isDriveConflictCopySessionActive,
  recordDriveConflictLoadedState,
  saveDriveConflictCopy,
} from "./driveConflictCopy";
import type { DriveRestoreOptions } from "./driveContinueAutoLoad";
import { readRawPersistedAppState } from "./driveContinueHelpers";

export type GuardedDriveRestoreResult =
  | { ok: true }
  | {
      ok: false;
      reason: "missing_state" | "copy_failed" | "restore_failed";
      message: string;
      copyFailureReason?: "storage_error" | "limit_reached";
    };

export interface GuardedDriveRestoreParams {
  currentState: StoredAppState | undefined;
  nextState: StoredAppState;
  onRestoreRef: MutableRefObject<
    (nextState: Partial<StoredAppState>, options?: DriveRestoreOptions) => boolean | void
  >;
  restoreOptions?: DriveRestoreOptions;
  /** Cakisma secimi veya soru karti yuklemesinde kopya oturumunu acar. */
  openConflictSession?: boolean;
  /** "drive": son yuklenen surumu kaydeder; "local": dosya/kopya/geri-al icin temizler. */
  loadedStateKind: "drive" | "local";
}

function isConflictProtectionNeeded(openConflictSession: boolean): boolean {
  if (openConflictSession) {
    return true;
  }
  if (isDriveConflictCopySessionActive()) {
    return true;
  }
  const meta = readDriveSyncMeta();
  return meta.hasRemoteConflict === true || Boolean(meta.pendingConflictResolution);
}

/**
 * Cihaz verisini toptan degistiren tum geri yukleme yollari icin tek kapi.
 * Kopya alma, veriyi degistirme ve "son yuklenen surum" kaydi yalnizca burada yapilir.
 */
export function applyGuardedDriveRestore(
  params: GuardedDriveRestoreParams,
): GuardedDriveRestoreResult {
  const {
    currentState,
    nextState,
    onRestoreRef,
    restoreOptions,
    openConflictSession = false,
    loadedStateKind,
  } = params;

  const protect = isConflictProtectionNeeded(openConflictSession);
  if (protect) {
    const persistedRaw = !currentState && !openConflictSession ? readRawPersistedAppState() : null;
    const effectiveCurrent =
      currentState ??
      (persistedRaw ? parseStoredAppState(persistedRaw, createDefaultState()) ?? undefined : undefined);
    if (!effectiveCurrent) {
      return {
        ok: false,
        reason: "missing_state",
        message: "Cihaz verisi doğrulanamadığı için geri yükleme iptal edildi.",
      };
    }
    if (hasPreservableLocalContent(effectiveCurrent)) {
      const copyRes = saveDriveConflictCopy(effectiveCurrent);
      if (!copyRes.saved) {
        return {
          ok: false,
          reason: "copy_failed",
          copyFailureReason: copyRes.reason,
          message: formatConflictCopyFailureMessage(copyRes.reason),
        };
      }
    }
  }

  const restored = onRestoreRef.current(nextState, restoreOptions);
  if (restored === false) {
    return {
      ok: false,
      reason: "restore_failed",
      message: STORAGE_QUOTA_RESTORE_WARNING,
    };
  }

  if (protect) {
    if (loadedStateKind === "drive") {
      recordDriveConflictLoadedState(nextState);
    } else {
      clearDriveConflictLastLoadedSignature();
    }
  }

  return { ok: true };
}
