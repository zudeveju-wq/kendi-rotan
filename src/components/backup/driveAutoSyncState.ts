import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { clearAllPendingLogicalSubmissions } from "@/lib/backup/driveUploadRecovery";
import { DRIVE_LAST_BACKUP_STORAGE_KEY } from "./backupUiHelpers";
import {
  evaluateDriveSyncFreshness,
  findLatestStateRecordTimestamp,
  isLocalDataNewerThanBackup as evalLocalNewer,
  parseValidIsoMs,
} from "./driveSyncFreshness";

export {
  evaluateDriveSyncFreshness,
  findLatestStateRecordTimestamp,
  parseValidIsoMs,
};

export const DRIVE_AUTO_SYNC_ENABLED_KEY = "kendi_rotan_drive_auto_sync_enabled";
export const DRIVE_DISCONNECTED_FLAG_KEY = "kendi_rotan_drive_disconnected";
export const DRIVE_SYNC_META_STORAGE_KEY = "kendi_rotan_drive_sync_meta_v1";
export const DRIVE_WRITE_BRAKE_UNTIL_KEY = "kendi_rotan_drive_write_brake_until_ms";
export const DRIVE_SYNC_META_EVENT = "kendi-rotan:drive-sync-meta-changed";
export const DRIVE_AUTO_PUSH_DEBOUNCE_MS = 3000;
export const DRIVE_PULL_THROTTLE_MS = 15_000;
export const PORTFOLIO_DELETE_UNDO_WINDOW_MS = 15_000;

export interface DriveSyncMeta {
  dirtyAt: string | null;
  localUpdatedAt: string | null;
  lastAutoSyncAt: string | null;
  lastKnownRemoteFileId?: string | null;
  lastKnownRemoteModifiedAt: string | null;
  lastSyncedRemoteChecksum?: string | null;
  lastSyncErrorAt?: string | null;
  accountSwitchInProgress?: boolean;
  syncSessionEpoch?: number;
  pendingChangeSeq?: number;
  sessionNeedsRefresh: boolean;
  e2eeEnabled?: boolean;
  e2eeSyncPaused?: boolean;
  hasRemoteConflict?: boolean;
}

export type DriveFreshnessStatus = "remote_newer" | "local_newer" | "in_sync";

export const DEFAULT_DRIVE_SYNC_META: DriveSyncMeta = {
  dirtyAt: null,
  localUpdatedAt: null,
  lastAutoSyncAt: null,
  lastKnownRemoteFileId: null,
  lastKnownRemoteModifiedAt: null,
  lastSyncedRemoteChecksum: null,
  lastSyncErrorAt: null,
  accountSwitchInProgress: false,
  syncSessionEpoch: 0,
  pendingChangeSeq: 0,
  sessionNeedsRefresh: false,
  e2eeEnabled: false,
  e2eeSyncPaused: false,
  hasRemoteConflict: false,
};

const DEFAULT_META: DriveSyncMeta = DEFAULT_DRIVE_SYNC_META;

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function normalizeIso(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return null;
  return trimmed;
}

export function dispatchDriveSyncMetaEvent(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(DRIVE_SYNC_META_EVENT));
  } catch {
    // Olay yayini engellenirse sessizce devam et.
  }
}

export function readDriveAutoSyncEnabled(): boolean {
  const storage = safeLocalStorage();
  if (!storage) return false;
  return storage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY) === "1";
}

export function hasDriveAutoSyncPreference(): boolean {
  const storage = safeLocalStorage();
  if (!storage) return false;
  return storage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY) !== null;
}

export function clearDriveDisconnectedFlag(): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try { storage.removeItem(DRIVE_DISCONNECTED_FLAG_KEY); } catch { /* sessizce devam et */ }
}

export function markDriveDisconnected(): void {
  const storage = safeLocalStorage();
  if (storage) {
    try { storage.setItem(DRIVE_DISCONNECTED_FLAG_KEY, "1"); } catch { /* sessizce devam et */ }
  }
  writeDriveAutoSyncEnabled(false);
}

export function writeDriveAutoSyncEnabled(enabled: boolean): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    if (enabled) storage.removeItem(DRIVE_DISCONNECTED_FLAG_KEY);
    storage.setItem(DRIVE_AUTO_SYNC_ENABLED_KEY, enabled ? "1" : "0");
    dispatchDriveSyncMetaEvent();
  } catch {
    // Depolama kisitli ortamlarda sessizce devam et.
  }
}

/**
 * Ilk Google Drive baglantisinda otomatik senkronu varsayilan olarak acar.
 * Kullanici daha once manuel olarak kapattiysa ("0") bu tercihi bozmaz;
 * "Baglantiyi Kes" sonrasi yeniden baglanmada kilidi acar.
 */
export function enableDriveAutoSyncOnFirstConnect(): boolean {
  const storage = safeLocalStorage();
  if (!storage) return false;
  const current = storage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY);
  const wasDisconnected = storage.getItem(DRIVE_DISCONNECTED_FLAG_KEY) === "1";
  if (current === null || (current === "0" && wasDisconnected)) {
    clearDriveDisconnectedFlag();
    writeDriveAutoSyncEnabled(true);
    return true;
  }
  if (wasDisconnected) clearDriveDisconnectedFlag();
  return current === "1";
}

export function readDriveSyncMeta(): DriveSyncMeta {
  const storage = safeLocalStorage();
  if (!storage) return { ...DEFAULT_META };
  const raw = storage.getItem(DRIVE_SYNC_META_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_META };
  try {
    const parsed = JSON.parse(raw) as Partial<DriveSyncMeta>;
    return {
      dirtyAt: normalizeIso(parsed.dirtyAt),
      localUpdatedAt: normalizeIso(parsed.localUpdatedAt),
      lastAutoSyncAt: normalizeIso(parsed.lastAutoSyncAt),
      lastKnownRemoteFileId: typeof parsed.lastKnownRemoteFileId === "string" && parsed.lastKnownRemoteFileId.trim() ? parsed.lastKnownRemoteFileId.trim() : null,
      lastKnownRemoteModifiedAt: normalizeIso(parsed.lastKnownRemoteModifiedAt),
      lastSyncedRemoteChecksum: typeof parsed.lastSyncedRemoteChecksum === "string" && parsed.lastSyncedRemoteChecksum.trim() ? parsed.lastSyncedRemoteChecksum.trim() : null,
      lastSyncErrorAt: normalizeIso(parsed.lastSyncErrorAt),
      accountSwitchInProgress: parsed.accountSwitchInProgress === true,
      syncSessionEpoch: typeof parsed.syncSessionEpoch === "number" && Number.isInteger(parsed.syncSessionEpoch) && parsed.syncSessionEpoch >= 0 ? parsed.syncSessionEpoch : 0,
      pendingChangeSeq: typeof parsed.pendingChangeSeq === "number" && Number.isInteger(parsed.pendingChangeSeq) && parsed.pendingChangeSeq >= 0 ? parsed.pendingChangeSeq : 0,
      sessionNeedsRefresh: parsed.sessionNeedsRefresh === true,
      e2eeEnabled: parsed.e2eeEnabled === true,
      e2eeSyncPaused: parsed.e2eeSyncPaused === true,
      hasRemoteConflict: parsed.hasRemoteConflict === true,
    };
  } catch {
    return { ...DEFAULT_META };
  }
}

export function updateDriveSyncMeta(patch: Partial<DriveSyncMeta>): DriveSyncMeta {
  const current = readDriveSyncMeta();
  const next: DriveSyncMeta = {
    dirtyAt: patch.dirtyAt !== undefined ? normalizeIso(patch.dirtyAt) : current.dirtyAt,
    localUpdatedAt:
      patch.localUpdatedAt !== undefined
        ? normalizeIso(patch.localUpdatedAt)
        : current.localUpdatedAt,
    lastAutoSyncAt:
      patch.lastAutoSyncAt !== undefined
        ? normalizeIso(patch.lastAutoSyncAt)
        : current.lastAutoSyncAt,
    lastKnownRemoteFileId: patch.lastKnownRemoteFileId !== undefined ? (typeof patch.lastKnownRemoteFileId === "string" && patch.lastKnownRemoteFileId.trim() ? patch.lastKnownRemoteFileId.trim() : null) : (current.lastKnownRemoteFileId ?? null),
    lastKnownRemoteModifiedAt: patch.lastKnownRemoteModifiedAt !== undefined ? normalizeIso(patch.lastKnownRemoteModifiedAt) : current.lastKnownRemoteModifiedAt,
    lastSyncedRemoteChecksum: patch.lastSyncedRemoteChecksum !== undefined ? (typeof patch.lastSyncedRemoteChecksum === "string" && patch.lastSyncedRemoteChecksum.trim() ? patch.lastSyncedRemoteChecksum.trim() : null) : (current.lastSyncedRemoteChecksum ?? null),
    lastSyncErrorAt: patch.lastSyncErrorAt !== undefined ? normalizeIso(patch.lastSyncErrorAt) : (current.lastSyncErrorAt ?? null),
    accountSwitchInProgress: patch.accountSwitchInProgress !== undefined ? Boolean(patch.accountSwitchInProgress) : current.accountSwitchInProgress === true,
    syncSessionEpoch: patch.syncSessionEpoch !== undefined && Number.isInteger(patch.syncSessionEpoch) && patch.syncSessionEpoch >= 0 ? patch.syncSessionEpoch : (current.syncSessionEpoch ?? 0),
    pendingChangeSeq: patch.pendingChangeSeq !== undefined && Number.isInteger(patch.pendingChangeSeq) && patch.pendingChangeSeq >= 0 ? patch.pendingChangeSeq : (current.pendingChangeSeq ?? 0),
    sessionNeedsRefresh: patch.sessionNeedsRefresh !== undefined ? Boolean(patch.sessionNeedsRefresh) : current.sessionNeedsRefresh,
    e2eeEnabled:
      patch.e2eeEnabled !== undefined ? Boolean(patch.e2eeEnabled) : current.e2eeEnabled === true,
    e2eeSyncPaused:
      patch.e2eeSyncPaused !== undefined
        ? Boolean(patch.e2eeSyncPaused)
        : current.e2eeSyncPaused === true,
    hasRemoteConflict:
      patch.hasRemoteConflict !== undefined
        ? Boolean(patch.hasRemoteConflict)
        : current.hasRemoteConflict === true,
  };
  const storage = safeLocalStorage();
  if (storage) {
    try {
      storage.setItem(DRIVE_SYNC_META_STORAGE_KEY, JSON.stringify(next));
      dispatchDriveSyncMetaEvent();
    } catch {
      // Depolama kotasi dolduysa sessizce devam et.
    }
  }
  return next;
}

export function markLocalDataUpdatedAt(
  iso: string = new Date().toISOString(),
  options?: { markDriveDirty?: boolean },
): DriveSyncMeta {
  const validIso = normalizeIso(iso) ?? new Date().toISOString();
  const current = readDriveSyncMeta();
  const shouldMarkDirty = options?.markDriveDirty ?? readDriveAutoSyncEnabled();
  return updateDriveSyncMeta({
    localUpdatedAt: validIso,
    pendingChangeSeq: (current.pendingChangeSeq ?? 0) + 1,
    ...(shouldMarkDirty ? { dirtyAt: current.dirtyAt ?? validIso } : {}),
  });
}

/** Cihazdaki portfoy/islem verilerine dokunmadan yalnizca Drive oturum meta verilerini sifirlar ve donemi ilerletir. */
export function resetDriveAccountSessionMeta(): DriveSyncMeta {
  clearAllPendingLogicalSubmissions();
  const current = readDriveSyncMeta();
  const storage = safeLocalStorage();
  if (storage) {
    try {
      storage.removeItem(DRIVE_LAST_BACKUP_STORAGE_KEY);
    } catch {
      // Sessizce yoksay.
    }
  }
  return updateDriveSyncMeta({
    dirtyAt: null,
    lastKnownRemoteFileId: null,
    lastKnownRemoteModifiedAt: null,
    lastAutoSyncAt: null,
    lastSyncedRemoteChecksum: null,
    lastSyncErrorAt: null,
    accountSwitchInProgress: false,
    syncSessionEpoch: (current.syncSessionEpoch ?? 0) + 1,
    sessionNeedsRefresh: false,
    e2eeEnabled: false,
    e2eeSyncPaused: false,
    hasRemoteConflict: false,
  });
}

export function clearDriveSyncTracking(): void {
  clearAllPendingLogicalSubmissions();
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(DRIVE_AUTO_SYNC_ENABLED_KEY);
    storage.removeItem(DRIVE_DISCONNECTED_FLAG_KEY);
    storage.removeItem(DRIVE_SYNC_META_STORAGE_KEY);
    storage.removeItem(DRIVE_LAST_BACKUP_STORAGE_KEY);
    storage.removeItem(DRIVE_WRITE_BRAKE_UNTIL_KEY);
    dispatchDriveSyncMetaEvent();
  } catch {
    // Sessizce yoksay.
  }
}

export function readDriveWriteBrakeUntil(): number | null {
  const storage = safeLocalStorage();
  if (!storage) return null;
  const raw = storage.getItem(DRIVE_WRITE_BRAKE_UNTIL_KEY);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function getDriveWriteBrakeRemainingMs(nowMs = Date.now()): number {
  const until = readDriveWriteBrakeUntil();
  if (until === null) return 0;
  return Math.max(0, until - nowMs);
}

export function isDriveWriteBrakeActive(nowMs = Date.now()): boolean {
  return getDriveWriteBrakeRemainingMs(nowMs) > 0;
}

export function engageDriveWriteBrake(
  durationMs = PORTFOLIO_DELETE_UNDO_WINDOW_MS,
  nowMs = Date.now(),
): number {
  const until = nowMs + Math.max(0, durationMs);
  const storage = safeLocalStorage();
  if (storage) {
    try {
      storage.setItem(DRIVE_WRITE_BRAKE_UNTIL_KEY, String(until));
      dispatchDriveSyncMetaEvent();
    } catch {
      // Depolama kisitliysa sessizce devam et.
    }
  }
  return until;
}

export function clearDriveWriteBrake(): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(DRIVE_WRITE_BRAKE_UNTIL_KEY);
    dispatchDriveSyncMetaEvent();
  } catch {
    // Sessizce yoksay.
  }
}

export function isLocalDataNewerThanBackup(input: {
  backupExportedAt: string;
  state: StoredAppState;
  meta?: DriveSyncMeta;
}): { isLocalNewer: boolean; localTimestamp: string | null } {
  return evalLocalNewer({
    backupExportedAt: input.backupExportedAt,
    state: input.state,
    meta: input.meta ?? readDriveSyncMeta(),
  });
}
