import {
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  dispatchDriveSyncMetaEvent,
} from "./driveAutoSyncState";

/**
 * Tarayici localStorage.setItem kota asimi hatalarini diger hatalardan ayirir.
 * Kota disindaki hicbir hatada (or. baska sekme, bozuk kayit, eski surum) true donmez.
 */
export function isStorageQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { name?: unknown; code?: unknown };
  const name = typeof err.name === "string" ? err.name : "";
  if (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    name === "QUOTA_EXCEEDED_ERR"
  ) {
    return true;
  }
  const code = typeof err.code === "number" ? err.code : -1;
  return code === 22 || code === 1014;
}

interface RawCopyEntry {
  resolved?: unknown;
  [key: string]: unknown;
}

interface RawCopyStore {
  version?: unknown;
  conflictActive?: unknown;
  lastLoadedSignature?: unknown;
  copies?: unknown;
}

export function isRawCopyResolved(entry: RawCopyEntry, storeConflictActive: boolean): boolean {
  if (typeof entry.resolved === "boolean") {
    return entry.resolved;
  }
  return !storeConflictActive;
}

/**
 * Ayni eszamanli blokta kopya deposunu taze okuyup en eski kapanmis (resolved=true)
 * tek bir kopyayi siler ve yazdigini geri okuyarak dogrular.
 * Suren cakisma kopyalarina (resolved=false) ve en eski tekli bicime ASLA dokunmaz.
 */
export function evictOldestResolvedConflictCopy(storage: Storage): boolean {
  const raw = storage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
  if (!raw) {
    return false;
  }
  let parsed: RawCopyStore;
  try {
    parsed = JSON.parse(raw) as RawCopyStore;
  } catch {
    return false;
  }
  if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.copies)) {
    // En eski tekli bicim suren sayilir; silinmez.
    return false;
  }
  const storeActive = parsed.conflictActive === true;
  const copies = parsed.copies as RawCopyEntry[];
  const evictIndex = copies.findIndex(
    (entry) => Boolean(entry) && typeof entry === "object" && isRawCopyResolved(entry, storeActive),
  );
  if (evictIndex < 0) {
    return false;
  }
  const nextCopies = copies.filter((_, idx) => idx !== evictIndex);
  const nextStore = {
    version: 2,
    conflictActive: storeActive,
    lastLoadedSignature:
      typeof parsed.lastLoadedSignature === "string" && parsed.lastLoadedSignature.length > 0
        ? parsed.lastLoadedSignature
        : null,
    copies: nextCopies,
  };
  try {
    const serialized = JSON.stringify(nextStore);
    storage.setItem(DRIVE_CONFLICT_COPY_STORAGE_KEY, serialized);
    if (storage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY) !== serialized) {
      return false;
    }
    dispatchDriveSyncMetaEvent();
    return true;
  } catch {
    return false;
  }
}
