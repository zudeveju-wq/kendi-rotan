import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";

export const CORRUPT_STATE_QUARANTINE_KEY = "kendi_rotan_corrupt_state_backup_v1";

export const STORAGE_PROTECTION_BANNER_MESSAGE =
  "Kayıtlı verileriniz okunamadı ve korunuyor. Değişiklikleriniz kaydedilmiyor. Bir yedeği geri yükleyin veya örnek veriye sıfırlayın.";

export const STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE =
  "Kayıtlı verileriniz okunamadığı için yedek alınamıyor; önce bir yedeği geri yükleyin.";

/**
 * Bos olmayan ama ayristirilamayan/dogrulanamayan ham depolama kaydini tespit eder.
 */
export function isUnreadableStoredRaw(raw: string | null, parsed: unknown | null): boolean {
  return typeof raw === "string" && raw.trim().length > 0 && parsed === null;
}

/**
 * Okunamayan ham kaydi ayri karantina anahtarina yazmayi dener.
 * Kota veya depolama hatasi olussa bile firlatmaz; koruma kilidi yine acilir.
 */
export function quarantineCorruptStoredRaw(
  raw: string,
  storage: Storage | null,
): boolean {
  if (!storage || !raw || isVersionWriteBlocked(storage)) return false;
  try {
    storage.setItem(
      CORRUPT_STATE_QUARANTINE_KEY,
      JSON.stringify({ quarantinedAt: new Date().toISOString(), raw }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Koruma kilidi veya okunamayan yerel kayit varken, acik kullanici karari
 * (resetToDemo, clearAllData, restoreState) disindaki tum yazmalari engeller.
 */
export function shouldBlockCorruptStorageWrite(options: {
  storageProtectionLocked?: boolean;
  isExistingUnreadable: boolean;
  allowCorruptOverwrite?: boolean;
}): boolean {
  if (options.allowCorruptOverwrite === true) return false;
  return options.storageProtectionLocked === true || options.isExistingUnreadable;
}

export function isPersistedStorageUnreadable(
  storageKey: string,
  parseFn: (raw: string) => unknown | null,
  storageOverride?: Storage | null,
): boolean {
  let storage: Storage | null = null;
  if (storageOverride !== undefined) {
    storage = storageOverride;
  } else {
    try {
      storage = typeof window === "undefined" ? null : window.localStorage;
    } catch {
      storage = null;
    }
  }
  if (!storage) return false;
  const raw = storage.getItem(storageKey);
  if (!raw || raw.trim().length === 0) return false;
  return parseFn(raw) === null;
}

/**
 * Yerel depolama koruma kilidi acikken Drive otomatik gonderimini fail-closed engeller.
 */
export function shouldBlockDriveAutoPushForStorageLock(options: {
  storageProtectionLocked?: boolean;
  isPersistedUnreadable?: boolean;
}): boolean {
  return options.storageProtectionLocked === true || options.isPersistedUnreadable === true;
}
