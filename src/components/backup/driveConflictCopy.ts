import { createBackupEnvelope, summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { hasAnyVaultRecords } from "@/components/dashboard/vaultDataCheck";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import type { PendingRestorePreview } from "./backupUiHelpers";
import {
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  dispatchDriveSyncMetaEvent,
} from "./driveAutoSyncState";
import {
  MAX_DRIVE_CONFLICT_COPIES,
  mutateConflictCopyStoreFresh,
  readConflictCopyStore,
  safeConflictLocalStorage,
  saveConflictCopyAtomically,
  stripConflictDemoField,
  type DriveConflictCopyRecord,
  type DriveConflictCopySaveResult,
} from "./driveConflictCopyStore";
import {
  buildRestoreSemanticSignature,
  captureRestoreGuardSnapshot,
} from "./driveRestoreGuards";

export {
  DRIVE_CONFLICT_COPY_STORAGE_KEY,
  MAX_DRIVE_CONFLICT_COPIES,
  type DriveConflictCopyRecord,
  type DriveConflictCopySaveResult,
};

export const DRIVE_CONFLICT_COPY_STORAGE_ERROR_MESSAGE =
  "Cihazdaki verilerin kopyası depolamaya kaydedilemediği için sürüm yüklenmedi. Mevcut verileriniz korundu.";

export const DRIVE_CONFLICT_COPY_LIMIT_MESSAGE =
  "Cihazda en fazla 3 çakışma kopyası saklanabilir; sınır dolduğu için yeni sürüm yüklenmedi ve eski kopyalarınız korundu. Mevcut verilerle devam etmek için \"Bu cihazdaki kayıtları kullan\" seçeneğini kullanabilirsiniz.";

/**
 * Kayit olmasa dahi FIRE/BES gibi hesabi etkileyen ayar degisikliklerini yakalar.
 */
export function hasPreservableLocalContent(state: StoredAppState): boolean {
  if (hasAnyVaultRecords(state)) {
    return true;
  }
  const cleanState = stripConflictDemoField(state);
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
 * Cihaz icerigini eski kopyalari ezmeden saklar; toplam 3'u asarsa yalniz en eski kapanmis
 * kopyayi siler. Suren cakisma kopyalari silinmez; kota hatasinda yalniz kapanmis kopya yer acar.
 */
export function saveDriveConflictCopy(
  state: StoredAppState,
  storageOverride?: Storage | null,
): DriveConflictCopySaveResult {
  const storage = storageOverride !== undefined ? storageOverride : safeConflictLocalStorage();
  if (!storage || isVersionWriteBlocked(storage)) {
    return { saved: false, savedAt: null, reason: "storage_error" };
  }
  const cleanState = stripConflictDemoField(state);
  const contentSignature = buildRestoreSemanticSignature(cleanState);
  return saveConflictCopyAtomically(storage, cleanState, contentSignature);
}

export function recordDriveConflictLoadedState(
  state: StoredAppState,
  storageOverride?: Storage | null,
): void {
  const storage = storageOverride !== undefined ? storageOverride : safeConflictLocalStorage();
  const sig = buildRestoreSemanticSignature(stripConflictDemoField(state));
  mutateConflictCopyStoreFresh(storage, (fresh) => ({
    version: 2,
    conflictActive: true,
    lastLoadedSignature: sig,
    copies: fresh.copies,
  }));
}

export function clearDriveConflictLastLoadedSignature(
  storageOverride?: Storage | null,
): void {
  const storage = storageOverride !== undefined ? storageOverride : safeConflictLocalStorage();
  mutateConflictCopyStoreFresh(storage, (fresh) => {
    if (!fresh.conflictActive || fresh.lastLoadedSignature === null) {
      return null;
    }
    return {
      ...fresh,
      lastLoadedSignature: null,
    };
  });
}

export function markDriveConflictCopiesResolved(
  storageOverride?: Storage | null,
): void {
  const storage = storageOverride !== undefined ? storageOverride : safeConflictLocalStorage();
  mutateConflictCopyStoreFresh(storage, (fresh) => {
    const anyUnresolved = fresh.copies.some((entry) => entry.resolved !== true);
    if (!fresh.conflictActive && fresh.lastLoadedSignature === null && !anyUnresolved) {
      return null;
    }
    return {
      version: 2,
      conflictActive: false,
      lastLoadedSignature: null,
      copies: fresh.copies.map((entry) => ({ ...entry, resolved: true })),
    };
  });
}

export function isDriveConflictCopySessionActive(
  storageOverride?: Storage | null,
): boolean {
  const storage = storageOverride !== undefined ? storageOverride : safeConflictLocalStorage();
  return readConflictCopyStore(storage).conflictActive;
}

export function readDriveConflictCopies(
  storageOverride?: Storage | null,
): DriveConflictCopyRecord[] {
  const storage = storageOverride !== undefined ? storageOverride : safeConflictLocalStorage();
  return readConflictCopyStore(storage).copies;
}

export function readDriveConflictCopy(
  storageOverride?: Storage | null,
): DriveConflictCopyRecord | null {
  const copies = readDriveConflictCopies(storageOverride);
  return copies.length > 0 ? copies[copies.length - 1] : null;
}

export function clearDriveConflictCopy(storageOverride?: Storage | null): void {
  const storage = storageOverride !== undefined ? storageOverride : safeConflictLocalStorage();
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
