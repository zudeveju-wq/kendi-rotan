import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { DRIVE_LAST_BACKUP_STORAGE_KEY } from "./backupUiHelpers";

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
  lastKnownRemoteModifiedAt: string | null;
  lastSyncedRemoteChecksum?: string | null;
  sessionNeedsRefresh: boolean;
  e2eeEnabled?: boolean;
  e2eeSyncPaused?: boolean;
}

export type DriveFreshnessStatus = "remote_newer" | "local_newer" | "in_sync";

export const DEFAULT_DRIVE_SYNC_META: DriveSyncMeta = {
  dirtyAt: null,
  localUpdatedAt: null,
  lastAutoSyncAt: null,
  lastKnownRemoteModifiedAt: null,
  lastSyncedRemoteChecksum: null,
  sessionNeedsRefresh: false,
  e2eeEnabled: false,
  e2eeSyncPaused: false,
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

export function parseValidIsoMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : ms;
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
      lastKnownRemoteModifiedAt: normalizeIso(parsed.lastKnownRemoteModifiedAt),
      lastSyncedRemoteChecksum: typeof parsed.lastSyncedRemoteChecksum === "string" && parsed.lastSyncedRemoteChecksum.trim() ? parsed.lastSyncedRemoteChecksum.trim() : null,
      sessionNeedsRefresh: parsed.sessionNeedsRefresh === true,
      e2eeEnabled: parsed.e2eeEnabled === true,
      e2eeSyncPaused: parsed.e2eeSyncPaused === true,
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
    lastKnownRemoteModifiedAt: patch.lastKnownRemoteModifiedAt !== undefined ? normalizeIso(patch.lastKnownRemoteModifiedAt) : current.lastKnownRemoteModifiedAt,
    lastSyncedRemoteChecksum: patch.lastSyncedRemoteChecksum !== undefined ? (typeof patch.lastSyncedRemoteChecksum === "string" && patch.lastSyncedRemoteChecksum.trim() ? patch.lastSyncedRemoteChecksum.trim() : null) : (current.lastSyncedRemoteChecksum ?? null),
    sessionNeedsRefresh: patch.sessionNeedsRefresh !== undefined ? Boolean(patch.sessionNeedsRefresh) : current.sessionNeedsRefresh,
    e2eeEnabled:
      patch.e2eeEnabled !== undefined ? Boolean(patch.e2eeEnabled) : current.e2eeEnabled === true,
    e2eeSyncPaused:
      patch.e2eeSyncPaused !== undefined
        ? Boolean(patch.e2eeSyncPaused)
        : current.e2eeSyncPaused === true,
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
    ...(shouldMarkDirty ? { dirtyAt: current.dirtyAt ?? validIso } : {}),
  });
}

/** Cihazdaki portfoy/islem verilerine dokunmadan yalnizca Drive oturum meta verilerini sifirlar. */
export function resetDriveAccountSessionMeta(): DriveSyncMeta {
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
    lastKnownRemoteModifiedAt: null,
    lastAutoSyncAt: null,
    lastSyncedRemoteChecksum: null,
    sessionNeedsRefresh: false,
    e2eeEnabled: false,
    e2eeSyncPaused: false,
  });
}

export function clearDriveSyncTracking(): void {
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

export function findLatestStateRecordTimestamp(state: StoredAppState): string | null {
  let maxMs = -1;
  let maxIso: string | null = null;
  const consider = (raw?: string | null) => {
    const ms = parseValidIsoMs(raw);
    if (ms !== null && ms > maxMs) {
      maxMs = ms;
      maxIso = raw!.trim();
    }
  };

  for (const h of state.holdings) {
    consider(h.updatedAt);
    if (Array.isArray(h.trades)) {
      for (const t of h.trades) consider(t.updatedAt);
    }
  }
  for (const c of state.cashflows) consider(c.updatedAt);
  for (const p of state.portfolios ?? []) {
    consider(p.updatedAt);
    consider(p.createdAt);
  }
  for (const q of state.quickEntries ?? []) consider(q.updatedAt);
  if (state.deletedRecords) {
    for (const ts of Object.values(state.deletedRecords)) consider(ts);
  }
  return maxIso;
}

export function evaluateDriveSyncFreshness(input: {
  remoteModifiedAt?: string | null;
  remoteExportedAt?: string | null;
  localUpdatedAt?: string | null;
  lastDriveBackupAt?: string | null;
  lastKnownRemoteModifiedAt?: string | null;
  lastSyncedRemoteChecksum?: string | null;
  remoteChecksum?: string | null;
  dirtyAt?: string | null;
  isDemoData: boolean;
  hasPersonalData: boolean;
}): DriveFreshnessStatus {
  const remoteMs = Math.max(
    parseValidIsoMs(input.remoteModifiedAt) ?? -1,
    parseValidIsoMs(input.remoteExportedAt) ?? -1,
  );
  if (remoteMs < 0) return "in_sync";

  if (input.isDemoData || !input.hasPersonalData) {
    return "remote_newer";
  }

  const localUpdatedMs = parseValidIsoMs(input.localUpdatedAt);
  const lastBackupMs = parseValidIsoMs(input.lastDriveBackupAt);
  const lastKnownRemoteMs = parseValidIsoMs(input.lastKnownRemoteModifiedAt);

  if (input.dirtyAt) {
    return "local_newer";
  }

  if (
    input.remoteChecksum &&
    input.lastSyncedRemoteChecksum &&
    input.remoteChecksum === input.lastSyncedRemoteChecksum
  ) {
    return "in_sync";
  }

  const baselineMs = Math.max(lastBackupMs ?? -1, lastKnownRemoteMs ?? -1, localUpdatedMs ?? -1);
  if (baselineMs < 0) {
    return "remote_newer";
  }
  if (remoteMs > baselineMs + 2000) {
    return "remote_newer";
  }
  if (localUpdatedMs !== null && localUpdatedMs > remoteMs + 2000) {
    return "local_newer";
  }
  return "in_sync";
}

export function isLocalDataNewerThanBackup(input: {
  backupExportedAt: string;
  state: StoredAppState;
  meta?: DriveSyncMeta;
}): { isLocalNewer: boolean; localTimestamp: string | null } {
  if (input.state.isDemoData === true) {
    return { isLocalNewer: false, localTimestamp: null };
  }
  const meta = input.meta ?? readDriveSyncMeta();
  const backupMs = parseValidIsoMs(input.backupExportedAt);
  const recordLatest = findLatestStateRecordTimestamp(input.state);

  let maxLocalMs = -1;
  let maxLocalIso: string | null = null;
  for (const candidate of [meta.localUpdatedAt, meta.dirtyAt, recordLatest]) {
    const ms = parseValidIsoMs(candidate);
    if (ms !== null && ms > maxLocalMs) {
      maxLocalMs = ms;
      maxLocalIso = candidate!;
    }
  }

  if (meta.dirtyAt) {
    return { isLocalNewer: true, localTimestamp: maxLocalIso ?? meta.dirtyAt };
  }
  if (backupMs !== null && maxLocalMs > backupMs + 1000) {
    return { isLocalNewer: true, localTimestamp: maxLocalIso };
  }
  return { isLocalNewer: false, localTimestamp: maxLocalIso };
}
