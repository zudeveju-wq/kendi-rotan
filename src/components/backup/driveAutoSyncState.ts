import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  normalizeConflictResolutionChoice,
  type DriveConflictResolutionChoice,
} from "@/lib/backup/driveConflictResolutionPolicy";
import { clearAllPendingLogicalSubmissions } from "@/lib/backup/driveUploadRecovery";
import { DRIVE_LAST_BACKUP_STORAGE_KEY } from "./backupUiHelpers";
import {
  evaluateDriveSyncFreshness,
  findLatestStateRecordTimestamp,
  isLocalDataNewerThanBackup as evalLocalNewer,
  parseValidIsoMs,
} from "./driveSyncFreshness";
import {
  DRIVE_WRITE_BRAKE_UNTIL_KEY,
  PORTFOLIO_DELETE_UNDO_WINDOW_MS,
  clearDriveWriteBrake as clearWriteBrakeBase,
  engageDriveWriteBrake as engageWriteBrakeBase,
  getDriveWriteBrakeRemainingMs,
  isDriveWriteBrakeActive,
  readDriveWriteBrakeUntil,
} from "./driveWriteBrake";

export {
  DRIVE_WRITE_BRAKE_UNTIL_KEY,
  PORTFOLIO_DELETE_UNDO_WINDOW_MS,
  evaluateDriveSyncFreshness,
  findLatestStateRecordTimestamp,
  getDriveWriteBrakeRemainingMs,
  isDriveWriteBrakeActive,
  parseValidIsoMs,
  readDriveWriteBrakeUntil,
  type DriveConflictResolutionChoice,
};

export const DRIVE_AUTO_SYNC_ENABLED_KEY = "kendi_rotan_drive_auto_sync_enabled";
export const DRIVE_DISCONNECTED_FLAG_KEY = "kendi_rotan_drive_disconnected";
export const DRIVE_SYNC_META_STORAGE_KEY = "kendi_rotan_drive_sync_meta_v1";
export const DRIVE_CONFLICT_COPY_STORAGE_KEY = "kendi_rotan_conflict_copy_v1";
export const DRIVE_SYNC_META_EVENT = "kendi-rotan:drive-sync-meta-changed";
export const DRIVE_AUTO_PUSH_DEBOUNCE_MS = 3000;
export const DRIVE_PULL_THROTTLE_MS = 15_000;

export interface DriveSyncAncestorRef {
  id: string;
  checksum: string;
}

export interface DriveSyncMeta {
  dirtyAt: string | null;
  localUpdatedAt: string | null;
  lastAutoSyncAt: string | null;
  lastKnownRemoteFileId?: string | null;
  lastKnownRemoteModifiedAt: string | null;
  lastSyncedRemoteChecksum?: string | null;
  lastSyncedContentFingerprint?: string | null;
  lastKnownAncestors?: DriveSyncAncestorRef[];
  clearedLocalDataAt?: string | null;
  lastSyncErrorAt?: string | null;
  accountSwitchInProgress?: boolean;
  syncSessionEpoch?: number;
  pendingChangeSeq?: number;
  sessionNeedsRefresh: boolean;
  e2eeEnabled?: boolean;
  e2eeSyncPaused?: boolean;
  pendingEncryptionRequest?: boolean;
  encryptionRequestSeq?: number;
  hasRemoteConflict?: boolean;
  pendingConflictResolution?: DriveConflictResolutionChoice | null;
}

export type DriveFreshnessStatus = "remote_newer" | "local_newer" | "in_sync";

export const DEFAULT_DRIVE_SYNC_META: DriveSyncMeta = {
  dirtyAt: null,
  localUpdatedAt: null,
  lastAutoSyncAt: null,
  lastKnownRemoteFileId: null,
  lastKnownRemoteModifiedAt: null,
  lastSyncedRemoteChecksum: null,
  lastSyncedContentFingerprint: null,
  lastKnownAncestors: [],
  clearedLocalDataAt: null,
  lastSyncErrorAt: null,
  accountSwitchInProgress: false,
  syncSessionEpoch: 0,
  pendingChangeSeq: 0,
  sessionNeedsRefresh: false,
  e2eeEnabled: false,
  e2eeSyncPaused: false,
  pendingEncryptionRequest: false,
  encryptionRequestSeq: 0,
  hasRemoteConflict: false,
  pendingConflictResolution: null,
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

function normalizeAncestors(raw: unknown): DriveSyncAncestorRef[] {
  if (!Array.isArray(raw)) return [];
  const result: DriveSyncAncestorRef[] = [];
  for (const item of raw) {
    if (result.length >= 50) break;
    if (!item || typeof item !== "object") continue;
    const rec = item as Partial<DriveSyncAncestorRef>;
    if (typeof rec.id === "string" && rec.id.trim() && typeof rec.checksum === "string" && rec.checksum.trim()) {
      result.push({ id: rec.id.trim(), checksum: rec.checksum.trim() });
    }
  }
  return result;
}

function normalizeNonEmptyString(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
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
    if (enabled) {
      const meta = readDriveSyncMeta();
      const localMs = parseValidIsoMs(meta.localUpdatedAt);
      const syncedMs = parseValidIsoMs(meta.lastAutoSyncAt ?? meta.lastKnownRemoteModifiedAt);
      if (meta.dirtyAt === null && localMs !== null && syncedMs !== null && localMs > syncedMs) {
        updateDriveSyncMeta({ dirtyAt: meta.localUpdatedAt });
        return;
      }
    }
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
      lastKnownRemoteFileId: normalizeNonEmptyString(parsed.lastKnownRemoteFileId),
      lastKnownRemoteModifiedAt: normalizeIso(parsed.lastKnownRemoteModifiedAt),
      lastSyncedRemoteChecksum: normalizeNonEmptyString(parsed.lastSyncedRemoteChecksum),
      lastSyncedContentFingerprint: normalizeNonEmptyString(parsed.lastSyncedContentFingerprint),
      lastKnownAncestors: normalizeAncestors(parsed.lastKnownAncestors),
      clearedLocalDataAt: normalizeIso(parsed.clearedLocalDataAt),
      lastSyncErrorAt: normalizeIso(parsed.lastSyncErrorAt),
      accountSwitchInProgress: parsed.accountSwitchInProgress === true,
      syncSessionEpoch: typeof parsed.syncSessionEpoch === "number" && Number.isInteger(parsed.syncSessionEpoch) && parsed.syncSessionEpoch >= 0 ? parsed.syncSessionEpoch : 0,
      pendingChangeSeq: typeof parsed.pendingChangeSeq === "number" && Number.isInteger(parsed.pendingChangeSeq) && parsed.pendingChangeSeq >= 0 ? parsed.pendingChangeSeq : 0,
      sessionNeedsRefresh: parsed.sessionNeedsRefresh === true,
      e2eeEnabled: parsed.e2eeEnabled === true,
      e2eeSyncPaused: parsed.e2eeSyncPaused === true,
      pendingEncryptionRequest: parsed.pendingEncryptionRequest === true,
      encryptionRequestSeq: typeof parsed.encryptionRequestSeq === "number" && Number.isInteger(parsed.encryptionRequestSeq) && parsed.encryptionRequestSeq >= 0 ? parsed.encryptionRequestSeq : 0,
      hasRemoteConflict: parsed.hasRemoteConflict === true,
      pendingConflictResolution: normalizeConflictResolutionChoice(parsed.pendingConflictResolution),
    };
  } catch {
    return { ...DEFAULT_META };
  }
}

const pickIso = (p: string | null | undefined, c: string | null | undefined): string | null =>
  p !== undefined ? normalizeIso(p) : (c ?? null);
const pickStr = (p: string | null | undefined, c: string | null | undefined): string | null =>
  p !== undefined ? normalizeNonEmptyString(p) : (c ?? null);
const pickSeq = (p: number | undefined, c: number | undefined): number =>
  p !== undefined && Number.isInteger(p) && p >= 0 ? p : (c ?? 0);
const pickBool = (p: boolean | undefined, c: boolean | undefined): boolean =>
  p !== undefined ? Boolean(p) : c === true;

export function updateDriveSyncMeta(patch: Partial<DriveSyncMeta>): DriveSyncMeta {
  const current = readDriveSyncMeta();
  const next: DriveSyncMeta = {
    dirtyAt: pickIso(patch.dirtyAt, current.dirtyAt),
    localUpdatedAt: pickIso(patch.localUpdatedAt, current.localUpdatedAt),
    lastAutoSyncAt: pickIso(patch.lastAutoSyncAt, current.lastAutoSyncAt),
    lastKnownRemoteFileId: pickStr(patch.lastKnownRemoteFileId, current.lastKnownRemoteFileId),
    lastKnownRemoteModifiedAt: pickIso(patch.lastKnownRemoteModifiedAt, current.lastKnownRemoteModifiedAt),
    lastSyncedRemoteChecksum: pickStr(patch.lastSyncedRemoteChecksum, current.lastSyncedRemoteChecksum),
    lastSyncedContentFingerprint: pickStr(patch.lastSyncedContentFingerprint, current.lastSyncedContentFingerprint),
    lastKnownAncestors: patch.lastKnownAncestors !== undefined ? normalizeAncestors(patch.lastKnownAncestors) : (current.lastKnownAncestors ?? []),
    clearedLocalDataAt: pickIso(patch.clearedLocalDataAt, current.clearedLocalDataAt),
    lastSyncErrorAt: pickIso(patch.lastSyncErrorAt, current.lastSyncErrorAt),
    accountSwitchInProgress: pickBool(patch.accountSwitchInProgress, current.accountSwitchInProgress),
    syncSessionEpoch: pickSeq(patch.syncSessionEpoch, current.syncSessionEpoch),
    pendingChangeSeq: pickSeq(patch.pendingChangeSeq, current.pendingChangeSeq),
    sessionNeedsRefresh: pickBool(patch.sessionNeedsRefresh, current.sessionNeedsRefresh),
    e2eeEnabled: pickBool(patch.e2eeEnabled, current.e2eeEnabled),
    e2eeSyncPaused: pickBool(patch.e2eeSyncPaused, current.e2eeSyncPaused),
    pendingEncryptionRequest: pickBool(patch.pendingEncryptionRequest, current.pendingEncryptionRequest),
    encryptionRequestSeq: pickSeq(patch.encryptionRequestSeq, current.encryptionRequestSeq),
    hasRemoteConflict: pickBool(patch.hasRemoteConflict, current.hasRemoteConflict),
    pendingConflictResolution:
      patch.pendingConflictResolution !== undefined
        ? normalizeConflictResolutionChoice(patch.pendingConflictResolution)
        : (current.pendingConflictResolution ?? null),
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

/**
 * Meta yazimini tek kayitta yapar ve geri okuyarak kritik taban alanlarinin
 * depolamaya gercekten yazildigini dogrular (KR-DRIVE-DEVAM-01 U).
 */
export function writeDriveSyncMetaVerified(
  patch: Partial<DriveSyncMeta>,
): { meta: DriveSyncMeta; verified: boolean } {
  const next = updateDriveSyncMeta(patch);
  const readBack = readDriveSyncMeta();
  const verified =
    readBack.lastKnownRemoteFileId === next.lastKnownRemoteFileId &&
    readBack.lastSyncedRemoteChecksum === next.lastSyncedRemoteChecksum &&
    readBack.lastSyncedContentFingerprint === next.lastSyncedContentFingerprint;
  return { meta: next, verified };
}

export function markLocalDataUpdatedAt(
  iso: string = new Date().toISOString(),
  options?: { markDriveDirty?: boolean; clearClearedFlag?: boolean },
): DriveSyncMeta {
  const validIso = normalizeIso(iso) ?? new Date().toISOString();
  const current = readDriveSyncMeta();
  const shouldMarkDirty = options?.markDriveDirty ?? readDriveAutoSyncEnabled();
  return updateDriveSyncMeta({
    localUpdatedAt: validIso,
    pendingChangeSeq: (current.pendingChangeSeq ?? 0) + 1,
    ...(options?.clearClearedFlag ? { clearedLocalDataAt: null } : {}),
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
    lastSyncedContentFingerprint: null,
    lastKnownAncestors: [],
    lastSyncErrorAt: null,
    accountSwitchInProgress: false,
    syncSessionEpoch: (current.syncSessionEpoch ?? 0) + 1,
    sessionNeedsRefresh: false,
    e2eeEnabled: false,
    e2eeSyncPaused: false,
    hasRemoteConflict: false,
    pendingConflictResolution: null,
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

export function engageDriveWriteBrake(
  durationMs = PORTFOLIO_DELETE_UNDO_WINDOW_MS,
  nowMs = Date.now(),
): number {
  return engageWriteBrakeBase(durationMs, nowMs, dispatchDriveSyncMetaEvent);
}

export function clearDriveWriteBrake(): void {
  clearWriteBrakeBase(dispatchDriveSyncMetaEvent);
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
