import {
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import {
  isPersistedStorageUnreadable,
  parseStoredAppState,
} from "@/components/dashboard/portfolioStoreStorage";
import { buildRestoreSemanticSignature } from "./driveRestoreGuards";

export const STALE_LIVE_STATE_BACKUP_MESSAGE =
  "Ekran verisi güncel kayıtla henüz eşleşmedi; lütfen kısa süre sonra tekrar deneyin.";

let localDiskWriteBehindRaw: string | null | undefined = undefined;

/**
 * Bu sekmenin yerel yazimi kota/disk hatasiyla basarisiz oldugunda cagirilir.
 * Diskteki eski ham kayit kaydedilir ki baska sekme yeni kayit yazmadigi surece
 * bu sekmenin bellekteki guncel verisi Drive'a yedeklenebilsin (EK7 Madde 5).
 */
export function markLocalDiskWriteFailed(lastPersistedRaw: string | null): void {
  localDiskWriteBehindRaw = lastPersistedRaw;
}

export function clearLocalDiskWriteFailed(): void {
  localDiskWriteBehindRaw = undefined;
}

/**
 * Madde 4 (F03) & EK7 Madde 5: Canli React ekran durumu ile localStorage ham kaydinin
 * anlamsal olarak (canli fiyat/kur/para birimi haric) tutarli olup olmadigini denetler.
 * - Bu sekmenin yerel yazimi kota nedeniyle gerideyse ve diskteki ham kayit degismediyse
 *   bellekteki durum guncel kabul edilir (true).
 * - Baska sekme yeni ham kayit yazdiysa raw degisir ve tutarsizlik yakalanir (false).
 */
export function isLiveStateConsistentWithPersistedRaw(
  liveState: StoredAppState,
  raw: string | null,
): boolean {
  if (isPersistedStorageUnreadable() || raw === null) return true;
  if (localDiskWriteBehindRaw !== undefined && raw === localDiskWriteBehindRaw) {
    return true;
  }
  const parsed = parseStoredAppState(raw, createDefaultState());
  if (!parsed) return true;
  return buildRestoreSemanticSignature(parsed) === buildRestoreSemanticSignature(liveState);
}
