import {
  clearLocalDiskWriteFailed,
  markLocalDiskWriteFailed,
} from "@/components/backup/driveStateConsistency";
import type { StoredAppState } from "./portfolioStoreDefaults";
import {
  writeStoredAppState,
  type PersistStateResult,
} from "./portfolioStoreStorage";

export function hasBlockedPersistFlag(result: PersistStateResult): boolean {
  return Object.entries(result).some(([key, value]) => key.startsWith("blocked") && value === true);
}

/**
 * EK10 Madde 1: usePortfolioStore icindeki tum kalici yazmalari (es-zamanli ve useEffect)
 * tek yardimcidan gecirir. Yalniz gercek disk/kota hatasinda (written: false ve hicbir blocked*
 * bayragi yokken) yerel yazma hatasi isaretlenir; engellenmis yazmalar isareti degistirmez.
 */
export function writePortfolioStateWithDiskTracking(
  nextState: StoredAppState,
  options: Parameters<typeof writeStoredAppState>[1],
  lastPersistedRaw: string | null,
): PersistStateResult {
  const result = writeStoredAppState(nextState, options);
  if (result.written && result.serialized) {
    clearLocalDiskWriteFailed();
  } else if (!result.written && !hasBlockedPersistFlag(result)) {
    markLocalDiskWriteFailed(lastPersistedRaw);
  }
  return result;
}
