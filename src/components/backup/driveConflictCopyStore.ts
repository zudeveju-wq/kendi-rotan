import {
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import {
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  dispatchDriveSyncMetaEvent,
} from "./driveAutoSyncState";
import { buildRestoreSemanticSignature } from "./driveRestoreGuards";
import { isStorageQuotaExceededError } from "./storageQuotaHelper";

export const MAX_DRIVE_CONFLICT_COPIES = 3;

export interface DriveConflictCopyRecord {
  id: string;
  savedAt: string;
  reason: "conflict_remote_load";
  state: StoredAppState;
  contentSignature?: string;
  /** Kopya basina kapanmis/suren bilgisi. Alan yoksa depo bayragina gore yorumlanir. */
  resolved?: boolean;
}

export interface DriveConflictCopyStoreV2 {
  version: 2;
  conflictActive: boolean;
  lastLoadedSignature: string | null;
  copies: DriveConflictCopyRecord[];
}

export type DriveConflictCopySaveResult =
  | { saved: true; savedAt: string | null; skipped?: boolean; copyId?: string }
  | { saved: false; savedAt: null; reason: "storage_error" | "limit_reached" };

export function safeConflictLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function stripConflictDemoField(state: StoredAppState): StoredAppState {
  if (!Object.prototype.hasOwnProperty.call(state, "isDemoData")) {
    return state;
  }
  const clone = { ...state };
  delete (clone as unknown as Record<string, unknown>).isDemoData;
  return clone;
}

function normalizeSingleCopyRecord(
  raw: unknown,
  fallbackId: string,
  defaultResolved: boolean,
): DriveConflictCopyRecord | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const parsed = raw as Partial<DriveConflictCopyRecord>;
  if (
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
  const id =
    typeof parsed.id === "string" && parsed.id.trim().length > 0
      ? parsed.id.trim()
      : fallbackId;
  const resolved = typeof parsed.resolved === "boolean" ? parsed.resolved : defaultResolved;
  return {
    id,
    savedAt: parsed.savedAt,
    reason: "conflict_remote_load",
    state: normalized,
    contentSignature: buildRestoreSemanticSignature(normalized),
    resolved,
  };
}

function createEmptyStore(): DriveConflictCopyStoreV2 {
  return {
    version: 2,
    conflictActive: false,
    lastLoadedSignature: null,
    copies: [],
  };
}

export function readConflictCopyStore(storage: Storage | null): DriveConflictCopyStoreV2 {
  if (!storage) {
    return createEmptyStore();
  }
  const raw = storage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
  if (!raw) {
    return createEmptyStore();
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DriveConflictCopyStoreV2> &
      Partial<DriveConflictCopyRecord>;
    if (parsed && parsed.version === 2 && Array.isArray(parsed.copies)) {
      const storeActive = parsed.conflictActive === true;
      const copies: DriveConflictCopyRecord[] = [];
      for (let i = 0; i < parsed.copies.length; i += 1) {
        const rec = normalizeSingleCopyRecord(
          parsed.copies[i],
          `copy-v2-${i + 1}`,
          !storeActive,
        );
        if (rec) {
          copies.push(rec);
        }
      }
      return {
        version: 2,
        conflictActive: storeActive,
        lastLoadedSignature:
          typeof parsed.lastLoadedSignature === "string" && parsed.lastLoadedSignature.length > 0
            ? parsed.lastLoadedSignature
            : null,
        copies,
      };
    }
    const legacy = normalizeSingleCopyRecord(parsed, "legacy-single", false);
    if (legacy) {
      return {
        version: 2,
        conflictActive: true,
        lastLoadedSignature: null,
        copies: [legacy],
      };
    }
    return createEmptyStore();
  } catch {
    return createEmptyStore();
  }
}

type WriteStoreOutcome = { ok: true } | { ok: false; quotaExceeded: boolean };

function serializeConflictStore(store: DriveConflictCopyStoreV2): string {
  const persistedStore = {
    version: store.version,
    conflictActive: store.conflictActive,
    lastLoadedSignature: store.lastLoadedSignature,
    copies: store.copies.map((entry) => ({
      id: entry.id,
      savedAt: entry.savedAt,
      reason: entry.reason,
      state: entry.state,
      resolved: entry.resolved === true,
    })),
  };
  return JSON.stringify(persistedStore);
}

export function writeConflictCopyStoreDetailed(
  storage: Storage,
  store: DriveConflictCopyStoreV2,
): WriteStoreOutcome {
  try {
    const serialized = serializeConflictStore(store);
    storage.setItem(DRIVE_CONFLICT_COPY_STORAGE_KEY, serialized);
    const readBack = storage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    if (readBack !== serialized) {
      return { ok: false, quotaExceeded: false };
    }
    dispatchDriveSyncMetaEvent();
    return { ok: true };
  } catch (error) {
    return { ok: false, quotaExceeded: isStorageQuotaExceededError(error) };
  }
}

/**
 * Iki sekme guvencesi (Madde 7): her degisiklik ayni eszamanli blokta depoyu taze okur,
 * yalniz kendi degisikligini isler ve yazdigini geri okur.
 */
export function mutateConflictCopyStoreFresh(
  storage: Storage | null,
  mutator: (fresh: DriveConflictCopyStoreV2) => DriveConflictCopyStoreV2 | null,
): boolean {
  if (!storage || isVersionWriteBlocked(storage)) {
    return false;
  }
  const fresh = readConflictCopyStore(storage);
  const next = mutator(fresh);
  if (!next) {
    return true;
  }
  return writeConflictCopyStoreDetailed(storage, next).ok;
}

function dropOldestResolved(
  copies: DriveConflictCopyRecord[],
): { copies: DriveConflictCopyRecord[]; dropped: boolean } {
  const idx = copies.findIndex((entry) => entry.resolved === true);
  if (idx < 0) {
    return { copies, dropped: false };
  }
  return {
    copies: copies.filter((_, i) => i !== idx),
    dropped: true,
  };
}

export function saveConflictCopyAtomically(
  storage: Storage,
  cleanState: StoredAppState,
  contentSignature: string,
): DriveConflictCopySaveResult {
  let evictedCount = 0;
  for (let attempt = 0; attempt <= MAX_DRIVE_CONFLICT_COPIES; attempt += 1) {
    if (isVersionWriteBlocked(storage)) {
      return { saved: false, savedAt: null, reason: "storage_error" };
    }
    const fresh = readConflictCopyStore(storage);

    if (
      fresh.conflictActive &&
      fresh.lastLoadedSignature !== null &&
      contentSignature === fresh.lastLoadedSignature
    ) {
      return { saved: true, savedAt: null, skipped: true };
    }

    const matchIdx = fresh.copies.findIndex(
      (entry) => entry.contentSignature === contentSignature,
    );
    if (matchIdx >= 0) {
      const matched = fresh.copies[matchIdx];
      if (matched.resolved !== true) {
        if (!fresh.conflictActive) {
          const res = writeConflictCopyStoreDetailed(storage, {
            ...fresh,
            conflictActive: true,
          });
          if (!res.ok) return { saved: false, savedAt: null, reason: "storage_error" };
        }
        return { saved: true, savedAt: null, skipped: true, copyId: matched.id };
      }
      // Kapanmis kopyayla ayni icerik: yeni kopya yazilmaz, o kopya suren olur.
      const promoted = fresh.copies.map((entry, idx) =>
        idx === matchIdx ? { ...entry, resolved: false } : entry,
      );
      const res = writeConflictCopyStoreDetailed(storage, {
        ...fresh,
        conflictActive: true,
        copies: promoted,
      });
      if (!res.ok) {
        return { saved: false, savedAt: null, reason: "storage_error" };
      }
      return { saved: true, savedAt: matched.savedAt, skipped: true, copyId: matched.id };
    }

    let workingCopies = [...fresh.copies];
    for (let e = 0; e < evictedCount; e += 1) {
      const dropped = dropOldestResolved(workingCopies);
      if (!dropped.dropped) {
        return { saved: false, savedAt: null, reason: "storage_error" };
      }
      workingCopies = dropped.copies;
    }

    if (workingCopies.length >= MAX_DRIVE_CONFLICT_COPIES) {
      const dropped = dropOldestResolved(workingCopies);
      if (!dropped.dropped) {
        return { saved: false, savedAt: null, reason: "limit_reached" };
      }
      workingCopies = dropped.copies;
    }

    const savedAt = new Date().toISOString();
    const copyId = `copy-${Date.now()}-${workingCopies.length + 1}`;
    const record: DriveConflictCopyRecord = {
      id: copyId,
      savedAt,
      reason: "conflict_remote_load",
      state: cleanState,
      contentSignature,
      resolved: false,
    };
    const nextStore: DriveConflictCopyStoreV2 = {
      version: 2,
      conflictActive: true,
      lastLoadedSignature: fresh.conflictActive ? fresh.lastLoadedSignature : null,
      copies: [...workingCopies, record],
    };

    const writeRes = writeConflictCopyStoreDetailed(storage, nextStore);
    if (writeRes.ok) {
      return { saved: true, savedAt, copyId };
    }
    if (!writeRes.quotaExceeded) {
      return { saved: false, savedAt: null, reason: "storage_error" };
    }
    const canEvictMore = workingCopies.some((entry) => entry.resolved === true);
    if (!canEvictMore) {
      return { saved: false, savedAt: null, reason: "storage_error" };
    }
    evictedCount += 1;
  }

  return { saved: false, savedAt: null, reason: "storage_error" };
}
