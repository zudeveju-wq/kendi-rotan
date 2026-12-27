import { createBackupEnvelope, summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { hasAnyVaultRecords } from "@/components/dashboard/vaultDataCheck";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import type { PendingRestorePreview } from "./backupUiHelpers";
import {
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  dispatchDriveSyncMetaEvent,
} from "./driveAutoSyncState";
import {
  buildRestoreSemanticSignature,
  captureRestoreGuardSnapshot,
} from "./driveRestoreGuards";

export { DRIVE_CONFLICT_COPY_STORAGE_KEY };

export const MAX_DRIVE_CONFLICT_COPIES = 3;

export const DRIVE_CONFLICT_COPY_STORAGE_ERROR_MESSAGE =
  "Cihazdaki verilerin kopyası depolamaya kaydedilemediği için sürüm yüklenmedi. Mevcut verileriniz korundu.";

export const DRIVE_CONFLICT_COPY_LIMIT_MESSAGE =
  "Cihazda en fazla 3 çakışma kopyası saklanabilir; sınır dolduğu için yeni sürüm yüklenmedi ve eski kopyalarınız korundu. Mevcut verilerle devam etmek için \"Bu cihazdaki kayıtları kullan\" seçeneğini kullanabilirsiniz.";

export interface DriveConflictCopyRecord {
  id: string;
  savedAt: string;
  reason: "conflict_remote_load";
  state: StoredAppState;
  contentSignature?: string;
}

interface DriveConflictCopyStoreV2 {
  version: 2;
  conflictActive: boolean;
  lastLoadedSignature: string | null;
  copies: DriveConflictCopyRecord[];
}

export type DriveConflictCopySaveResult =
  | { saved: true; savedAt: string | null; skipped?: boolean; copyId?: string }
  | { saved: false; savedAt: null; reason: "storage_error" | "limit_reached" };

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

function normalizeSingleCopyRecord(
  raw: unknown,
  fallbackId: string,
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
  const contentSignature = buildRestoreSemanticSignature(normalized);
  return {
    id,
    savedAt: parsed.savedAt,
    reason: "conflict_remote_load",
    state: normalized,
    contentSignature,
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

function readConflictCopyStore(storage: Storage | null): DriveConflictCopyStoreV2 {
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
      const copies: DriveConflictCopyRecord[] = [];
      for (let i = 0; i < parsed.copies.length; i += 1) {
        const rec = normalizeSingleCopyRecord(parsed.copies[i], `copy-v2-${i + 1}`);
        if (rec) {
          copies.push(rec);
        }
      }
      return {
        version: 2,
        conflictActive: parsed.conflictActive === true,
        lastLoadedSignature:
          typeof parsed.lastLoadedSignature === "string" && parsed.lastLoadedSignature.length > 0
            ? parsed.lastLoadedSignature
            : null,
        copies,
      };
    }
    const legacy = normalizeSingleCopyRecord(parsed, "legacy-single");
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

function writeConflictCopyStore(
  storage: Storage,
  store: DriveConflictCopyStoreV2,
): boolean {
  try {
    const persistedStore = {
      version: store.version,
      conflictActive: store.conflictActive,
      lastLoadedSignature: store.lastLoadedSignature,
      copies: store.copies.map((entry) => ({
        id: entry.id,
        savedAt: entry.savedAt,
        reason: entry.reason,
        state: entry.state,
      })),
    };
    const serialized = JSON.stringify(persistedStore);
    storage.setItem(DRIVE_CONFLICT_COPY_STORAGE_KEY, serialized);
    const readBack = storage.getItem(DRIVE_CONFLICT_COPY_STORAGE_KEY);
    if (readBack !== serialized) {
      return false;
    }
    dispatchDriveSyncMetaEvent();
    return true;
  } catch {
    return false;
  }
}

/**
 * Kayit olmasa dahi FIRE/BES gibi hesabi etkileyen ayar degisikliklerini yakalar.
 */
export function hasPreservableLocalContent(state: StoredAppState): boolean {
  if (hasAnyVaultRecords(state)) {
    return true;
  }
  const cleanState = stripDemoField(state);
  const currentSig = buildRestoreSemanticSignature(cleanState);
  const defaultSig = buildRestoreSemanticSignature(createDefaultState());
  return currentSig !== defaultSig;
}

export function formatConflictCopyFailureMessage(
  reason: "storage_error" | "limit_reached",
): string {
  return reason === "limit_reached"
    ? DRIVE_CONFLICT_COPY_LIMIT_MESSAGE
    : DRIVE_CONFLICT_COPY_STORAGE_ERROR_MESSAGE;
}

/**
 * Cakisma kapanana kadar cihazin yedeklenmemis icerigini eski kopyalari ezmeden saklar.
 * Cihaz icerigi son yuklenen Drive surumuyle veya mevcut bir kopyayla ayniysa yeni kopya yazmaz.
 * Sinir dolduysa veya depolama hatasi olustuysa saved=false doner; eski kopyalar korunur.
 */
export function saveDriveConflictCopy(
  state: StoredAppState,
  storageOverride?: Storage | null,
): DriveConflictCopySaveResult {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage || isVersionWriteBlocked(storage)) {
    return { saved: false, savedAt: null, reason: "storage_error" };
  }
  const store = readConflictCopyStore(storage);
  const cleanState = stripDemoField(state);
  const contentSignature = buildRestoreSemanticSignature(cleanState);

  if (store.conflictActive) {
    if (store.lastLoadedSignature !== null && contentSignature === store.lastLoadedSignature) {
      return { saved: true, savedAt: null, skipped: true };
    }
    if (store.copies.some((entry) => entry.contentSignature === contentSignature)) {
      return { saved: true, savedAt: null, skipped: true };
    }
    if (store.copies.length >= MAX_DRIVE_CONFLICT_COPIES) {
      return { saved: false, savedAt: null, reason: "limit_reached" };
    }
  }

  const savedAt = new Date().toISOString();
  const copyId = `copy-${Date.now()}-${store.copies.length + 1}`;
  const record: DriveConflictCopyRecord = {
    id: copyId,
    savedAt,
    reason: "conflict_remote_load",
    state: cleanState,
    contentSignature,
  };
  const nextCopies = store.conflictActive ? [...store.copies, record] : [record];
  const nextStore: DriveConflictCopyStoreV2 = {
    version: 2,
    conflictActive: true,
    lastLoadedSignature: store.conflictActive ? store.lastLoadedSignature : null,
    copies: nextCopies,
  };
  if (!writeConflictCopyStore(storage, nextStore)) {
    return { saved: false, savedAt: null, reason: "storage_error" };
  }
  return { saved: true, savedAt, copyId };
}

export function recordDriveConflictLoadedState(
  state: StoredAppState,
  storageOverride?: Storage | null,
): void {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage || isVersionWriteBlocked(storage)) {
    return;
  }
  const store = readConflictCopyStore(storage);
  const nextStore: DriveConflictCopyStoreV2 = {
    version: 2,
    conflictActive: true,
    lastLoadedSignature: buildRestoreSemanticSignature(stripDemoField(state)),
    copies: store.copies,
  };
  writeConflictCopyStore(storage, nextStore);
}

export function clearDriveConflictLastLoadedSignature(
  storageOverride?: Storage | null,
): void {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage || isVersionWriteBlocked(storage)) {
    return;
  }
  const store = readConflictCopyStore(storage);
  if (!store.conflictActive || store.lastLoadedSignature === null) {
    return;
  }
  writeConflictCopyStore(storage, {
    ...store,
    lastLoadedSignature: null,
  });
}

export function markDriveConflictCopiesResolved(
  storageOverride?: Storage | null,
): void {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage || isVersionWriteBlocked(storage)) {
    return;
  }
  const store = readConflictCopyStore(storage);
  if (!store.conflictActive && store.lastLoadedSignature === null) {
    return;
  }
  writeConflictCopyStore(storage, {
    version: 2,
    conflictActive: false,
    lastLoadedSignature: null,
    copies: store.copies,
  });
}

export function isDriveConflictCopySessionActive(
  storageOverride?: Storage | null,
): boolean {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  return readConflictCopyStore(storage).conflictActive;
}

export function readDriveConflictCopies(
  storageOverride?: Storage | null,
): DriveConflictCopyRecord[] {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  return readConflictCopyStore(storage).copies;
}

export function readDriveConflictCopy(
  storageOverride?: Storage | null,
): DriveConflictCopyRecord | null {
  const copies = readDriveConflictCopies(storageOverride);
  return copies.length > 0 ? copies[copies.length - 1] : null;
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
  copyId?: string,
): Promise<PendingRestorePreview | null> {
  const copies = readDriveConflictCopies();
  const copy = copyId
    ? (copies.find((entry) => entry.id === copyId) ?? null)
    : (copies.length > 0 ? copies[copies.length - 1] : null);
  if (!copy) {
    return null;
  }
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
