import { createBackupEnvelope, summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import type { PendingRestorePreview } from "./backupUiHelpers";
import { captureRestoreGuardSnapshot } from "./driveRestoreGuards";
import {
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { dispatchDriveSyncMetaEvent } from "./driveAutoSyncState";

export const DRIVE_CONFLICT_COPY_STORAGE_KEY = "kendi_rotan_conflict_copy_v1";

export interface DriveConflictCopyRecord {
  savedAt: string;
  reason: "conflict_remote_load";
  state: StoredAppState;
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function stripDemoField(state: StoredAppState): StoredAppState {
  if (!Object.prototype.hasOwnProperty.call(state, "isDemoData")) {
    return state;
  }
  const clone = { ...state };
  delete (clone as unknown as Record<string, unknown>).isDemoData;
  return clone;
}

/**
 * C senaryosu: "Drive'dakini yükle" secildiginde cihazin yukleme oncesi kopyasini
 * ayri yerel anahtara (kendi_rotan_conflict_copy_v1) yazar ve geri okuyarak dogrular.
 * Kopya saklanamazsa saved=false doner; yukleme yapilmamalidir.
 */
export function saveDriveConflictCopy(
  state: StoredAppState,
  storageOverride?: Storage | null,
): { saved: boolean; savedAt: string | null } {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage || isVersionWriteBlocked(storage)) {
    return { saved: false, savedAt: null };
  }
  const savedAt = new Date().toISOString();
  const record: DriveConflictCopyRecord = {
    savedAt,
    reason: "conflict_remote_load",
    state: stripDemoField(state),
  };
  try {
    const serialized = JSON.stringify(record);
    storage.setItem(DRIVE_CONFLICT_COPY_STORAGE_KEY, serialized);
    const readBack = storage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    if (readBack !== serialized) {
      return { saved: false, savedAt: null };
    }
    dispatchDriveSyncMetaEvent();
    return { saved: true, savedAt };
  } catch {
    return { saved: false, savedAt: null };
  }
}

export function readDriveConflictCopy(
  storageOverride?: Storage | null,
): DriveConflictCopyRecord | null {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage) {
    return null;
  }
  const raw = storage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DriveConflictCopyRecord>;
    if (
      !parsed ||
      typeof parsed.savedAt !== "string" ||
      Number.isNaN(Date.parse(parsed.savedAt)) ||
      parsed.reason !== "conflict_remote_load" ||
      !parsed.state
    ) {
      return null;
    }
    const normalized = parseStoredAppState(
      JSON.stringify(parsed.state),
      createDefaultState(),
    );
    if (!normalized) {
      return null;
    }
    return {
      savedAt: parsed.savedAt,
      reason: "conflict_remote_load",
      state: normalized,
    };
  } catch {
    return null;
  }
}

export function clearDriveConflictCopy(storageOverride?: Storage | null): void {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    dispatchDriveSyncMetaEvent();
  } catch {
    // Sessizce yoksay.
  }
}

export async function buildConflictCopyPreview(
  liveState?: StoredAppState,
): Promise<PendingRestorePreview | null> {
  const copy = readDriveConflictCopy();
  if (!copy) return null;
  const envelope = await createBackupEnvelope(copy.state);
  const snap = liveState ? captureRestoreGuardSnapshot(liveState) : null;
  return {
    source: "file",
    fileName: "Yükleme öncesi cihaz kopyası",
    envelope,
    summary: summarizeBackupEnvelope(envelope),
    ...(snap
      ? {
          capturedAdoptionSeq: snap.startedAdoptionSeq,
          capturedChangeSeq: snap.startedChangeSeq,
          capturedExpectedRaw: snap.capturedExpectedRaw,
          capturedContentSignature: snap.capturedContentSignature,
        }
      : {}),
  };
}
