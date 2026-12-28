import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import {
  readDriveSyncMeta,
  updateDriveSyncMeta,
  type DriveSyncMeta,
} from "./driveAutoSyncState";
import { clearDriveConflictCopy } from "./driveConflictCopy";
import { clearLocalBackupKeys } from "./localBackupState";

export const DRIVE_REFRESH_HELD_AFTER_CLEAR_MESSAGE =
  "Google Drive oturumu yenilendi. Cihaz temizlendiği için otomatik yedek bekliyor; bu cihazdaki kayıtları yedeklemek için Google Drive'a Yedekle'ye basın.";

export const DRIVE_CLEAR_STORAGE_ERROR_MESSAGE =
  "Depolama dolu veya kilitli olduğu için temizleme işareti kaydedilemedi; cihazdaki verileriniz ve kopyalarınız korundu.";

/**
 * "Tüm Verileri Temizle" yalnız bu cihazı etkiler: temizlenen cihaz Drive'daki yedeğin
 * devamı sayıldığı sürece otomatik yedek durur. Kullanıcı "Google Drive'a Yedekle", geri yükleme
 * veya sürüm seçimiyle karar verince kalkar.
 */
export function isDriveAutoPushHeldAfterClear(
  meta: DriveSyncMeta = readDriveSyncMeta(),
): boolean {
  return Boolean(
    meta.clearedLocalDataAt && meta.lastKnownRemoteFileId && !meta.pendingConflictResolution,
  );
}

/** Drive tabanı olmayan cihazda ilk yeni kayıt temizleme işaretini kaldırır. */
export function releaseClearedFlagWithoutBaseline(): void {
  const meta = readDriveSyncMeta();
  if (meta.clearedLocalDataAt && !meta.lastKnownRemoteFileId) {
    updateDriveSyncMeta({ clearedLocalDataAt: null });
  }
}

/** Manuel "Google Drive'a Yedekle" dugmesinin kabul ettigi kayit varligini denetler. */
export function hasManualBackupableRecords(state: StoredAppState): boolean {
  return (
    hasPersonalVaultData(state) ||
    state.holdings.length > 0 ||
    state.cashflows.length > 0
  );
}

/** Temizleme isaretini ve oturum sayacini yazar, geri okuyarak dogrular. */
export function writeClearHoldMetaVerified(
  nextEpoch: number,
  clearedAt: string,
): boolean {
  updateDriveSyncMeta({
    syncSessionEpoch: nextEpoch,
    dirtyAt: null,
    pendingConflictResolution: null,
    clearedLocalDataAt: clearedAt,
  });
  const readBack = readDriveSyncMeta();
  return (
    readBack.clearedLocalDataAt === clearedAt &&
    readBack.syncSessionEpoch === nextEpoch
  );
}

/**
 * Temizlemeyi isaretiyle birlikte atomik tamamlar:
 * 1) Isaret ve oturum sayaci yazilip geri okunarak dogrulanir; dogrulanamazsa hicbir seye dokunulmaz.
 * 2) Bos kasa yazilir; yazilamazsa esitleme bilgisi geri alinir ve kopyalara dokunulmaz.
 * 3) Kasa yazildiktan sonra cihaz kopyalari silinir.
 */
export function executeAtomicLocalClear(params: {
  persistCleared: () => { written: boolean };
}): boolean {
  const curMeta = readDriveSyncMeta();
  const nextEpoch = (curMeta.syncSessionEpoch ?? 0) + 1;
  const clearedAt = new Date().toISOString();

  if (!writeClearHoldMetaVerified(nextEpoch, clearedAt)) {
    return false;
  }
  const persisted = params.persistCleared();
  if (!persisted.written) {
    updateDriveSyncMeta(curMeta);
    return false;
  }
  clearDriveConflictCopy();
  clearLocalBackupKeys();
  return true;
}
