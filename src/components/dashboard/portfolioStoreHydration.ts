import { publishCrossTabMessage, subscribeCrossTabMessages } from "./crossTabSync";
import { bumpExternalAdoptionSeq } from "./externalAdoptionSignal";
import {
  SSR_PLACEHOLDER_DEVICE_ID,
  STORAGE_KEY,
  type StoredAppState,
} from "./portfolioStoreDefaults";
import {
  generateDeviceId,
  hasRealPersistedState,
  parseStoredAppStateWithMeta,
  quarantineCorruptStoredRaw,
  writeStoredAppState,
} from "./portfolioStoreStorage";
import { hasAnyVaultRecords } from "./vaultDataCheck";

export interface UsePortfolioStoreOptions {
  onDemoMigrated?: () => void;
  onUnadoptedWriteBlocked?: () => void;
}

export interface MigrationSyncDeps {
  getLatestState: () => StoredAppState;
  applyState: (next: StoredAppState, raw: string) => void;
  unlockStorageLock: () => void;
  onExternalAdopted: (seq: number) => void;
  onDemoMigrated?: () => void;
}

export interface StorageForegroundGuardOptions {
  getLatestState: () => StoredAppState;
  getLastPersistedRaw: () => string | null;
  onAdoptExternalRaw: (raw: string) => void;
  onRepairMissingStorage: (currentState: StoredAppState) => void;
  onDetectUnreadableExternalRaw?: (raw: string) => void;
  isStorageProtectionLocked?: () => boolean;
}

export interface InitialHydrationDeps {
  hasMutatedBeforeHydrate: boolean;
  lastPersistedRaw: string | null;
  latestState: StoredAppState;
  applyAdoptedState: (next: StoredAppState, raw: string) => void;
  applyMigratedDemoState: (raw: string, migratedState: StoredAppState) => void;
  onExternalAdopted: (seq: number) => void;
  onUnadoptedWriteBlocked: () => void;
  onHydratedParsed: (raw: string, parsed: StoredAppState) => void;
  onHydratedCorrupt: (raw: string) => void;
  onEnsureDeviceId: (deviceId: string) => void;
}

function readLocalStorageSafely(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function hydrateStoredAppState(
  fallbackState: StoredAppState,
): { raw: string | null; state: StoredAppState | null; corrupt: boolean; migratedFromDemo: boolean } {
  const storage = readLocalStorageSafely();
  if (!storage) {
    return { raw: null, state: null, corrupt: false, migratedFromDemo: false };
  }
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) {
    return { raw: null, state: null, corrupt: false, migratedFromDemo: false };
  }
  const meta = parseStoredAppStateWithMeta(raw, fallbackState);
  if (meta) {
    return { raw, state: meta.state, corrupt: false, migratedFromDemo: meta.migratedFromDemo };
  }
  quarantineCorruptStoredRaw(raw, storage);
  return { raw, state: null, corrupt: true, migratedFromDemo: false };
}

/**
 * Sekme henüz depoyu benimsemediyse veya boş sekme açıkken başka sekme depoyu güncellediyse true döner.
 */
export function hasUnadoptedExternalStorageData(lastPersistedRaw: string | null): boolean {
  if (lastPersistedRaw === null) {
    return true;
  }
  const storage = readLocalStorageSafely();
  if (!storage) {
    return false;
  }
  const currentRaw = storage.getItem(STORAGE_KEY);
  return currentRaw !== null && currentRaw !== lastPersistedRaw && !hasRealPersistedState(lastPersistedRaw);
}

/**
 * Depoda gecerli kalici kayit varsa mevcut sekmeye benimser (K/L korumasi).
 */
export function adoptExistingStorageIfPresent(
  deps: MigrationSyncDeps,
  options?: { acceptEmptyValidState?: boolean },
): boolean {
  try {
    const storage = readLocalStorageSafely();
    const raw = storage ? storage.getItem(STORAGE_KEY) : null;
    if (!raw) {
      return false;
    }
    const meta = parseStoredAppStateWithMeta(raw, deps.getLatestState());
    if (!meta || meta.migratedFromDemo) {
      return false;
    }
    if (!options?.acceptEmptyValidState && !hasAnyVaultRecords(meta.state)) {
      return false;
    }
    deps.unlockStorageLock();
    deps.applyState(meta.state, raw);
    deps.onExternalAdopted(bumpExternalAdoptionSeq());
    return true;
  } catch {
    return false;
  }
}

/**
 * Eski demo kaydini bos duruma gocer; yazmadan once ham kaydi yeniden dogrular (L)
 * ve yalnizca yazma basariliysa tek seferlik bildirimi tetikler (A/O).
 */
export function applyLegacyDemoMigration(
  raw: string,
  migratedState: StoredAppState,
  deps: MigrationSyncDeps,
): void {
  const writeRes = writeStoredAppState(migratedState, {
    allowEmptyOverwrite: true,
    expectedRaw: raw,
  });
  if (writeRes.blockedConcurrentChange) {
    adoptExistingStorageIfPresent(deps, { acceptEmptyValidState: true });
    return;
  }
  if (writeRes.written && writeRes.serialized) {
    deps.applyState(migratedState, writeRes.serialized);
    publishCrossTabMessage("STATE_UPDATED");
    deps.onDemoMigrated?.();
    return;
  }
  deps.applyState(migratedState, raw);
}

/**
 * İlk açılışta localStorage hidrasyonunu yürütür; hidrasyon öncesi yazma yarışında
 * mevcut kaydı benimser ve eski demo kaydını göç eder.
 */
export function runInitialHydration(deps: InitialHydrationDeps): void {
  const { raw, state: parsed, corrupt, migratedFromDemo } = hydrateStoredAppState(deps.latestState);
  if (deps.hasMutatedBeforeHydrate) {
    if (deps.lastPersistedRaw === null && raw && parsed && !migratedFromDemo && hasRealPersistedState(raw)) {
      deps.applyAdoptedState(parsed, raw);
      deps.onExternalAdopted(bumpExternalAdoptionSeq());
      deps.onUnadoptedWriteBlocked();
    }
    return;
  }
  if (raw && parsed) {
    if (migratedFromDemo) {
      deps.applyMigratedDemoState(raw, parsed);
    } else {
      deps.onHydratedParsed(raw, parsed);
    }
    return;
  }
  if (raw && corrupt) {
    deps.onHydratedCorrupt(raw);
    return;
  }
  if (deps.latestState.deviceId === SSR_PLACEHOLDER_DEVICE_ID) {
    deps.onEnsureDeviceId(generateDeviceId());
  }
}

export function installStorageForegroundGuard(options: StorageForegroundGuardOptions): () => void {
  const syncFromStorage = () => {
    try {
      const storage = readLocalStorageSafely();
      if (!storage) {
        return;
      }
      const latest = options.getLatestState();
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) {
        if (hasAnyVaultRecords(latest)) {
          options.onRepairMissingStorage(latest);
        }
        return;
      }
      if (raw === options.getLastPersistedRaw()) {
        return;
      }
      const meta = parseStoredAppStateWithMeta(raw, latest);
      if (!meta) {
        quarantineCorruptStoredRaw(raw, storage);
        options.onDetectUnreadableExternalRaw?.(raw);
        return;
      }
      if (!options.isStorageProtectionLocked?.() && hasAnyVaultRecords(latest) && meta.migratedFromDemo) {
        options.onRepairMissingStorage(latest);
        return;
      }
      options.onAdoptExternalRaw(raw);
    } catch {
      // Depolama erisimi engelliyse sessizce devam et.
    }
  };

  const unsubscribe = subscribeCrossTabMessages((message) => {
    if (message.type === "STATE_UPDATED") {
      syncFromStorage();
    }
  });
  const onVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      syncFromStorage();
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  window.addEventListener("pageshow", syncFromStorage);
  return () => {
    unsubscribe();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    window.removeEventListener("pageshow", syncFromStorage);
  };
}
