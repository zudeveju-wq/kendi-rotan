"use client";

import { createAnonymousSession, isValidDeviceId } from "@/core/finance/anonymousSession";
import {
  migrateHoldingsToCustomPortfolios,
  sanitizeCorporateActions,
  sanitizeDebts,
  sanitizeTermDeposits,
} from "@/core/finance";
import { validatePersistedCollectionIntegrity } from "@/core/finance/collectionIdCollisionValidation";
import { sanitizeCustomCashflowCategories } from "@/components/fire/customCashflowCategories";
import { stripLegacyVaultFields } from "@/lib/backup/backupEnvelope";
import { repairBesStateContributionPortfolios } from "./besStateContributionWrites";
import { subscribeCrossTabMessages } from "./crossTabSync";
import { resolveParsedDemoFlag } from "./demoDataMode";
import {
  createDefaultState,
  SSR_PLACEHOLDER_DEVICE_ID,
  STORAGE_KEY,
  type StoredAppState,
} from "./portfolioStoreDefaults";
import {
  normalizeVaultVersion,
  restoreStoredRecords,
  sanitizeQuickEntries,
  sanitizeSnapshots,
} from "./recordCrud";
import { sanitizeDeletedRecords } from "./recordTombstones";
import {
  sanitizeBesBasketTemplate,
  sanitizeBesContracts,
  sanitizeBesPendingContributions,
  sanitizeBesSettings,
  sanitizeDividends,
  sanitizeRecurringTemplates,
} from "./recordSanitizers";
import { hasPersonalVaultData } from "./vaultConflictMerge";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { CORRUPT_STATE_QUARANTINE_KEY, isPersistedStorageUnreadable as checkPersistedStorageUnreadable, isUnreadableStoredRaw, quarantineCorruptStoredRaw as quarantineCorruptRawSafe, shouldBlockCorruptStorageWrite } from "./storageCorruptionGuard";

export const PRE_RESTORE_BACKUP_STORAGE_KEY = "kendi_rotan_pre_restore_backup_v1";
export { CORRUPT_STATE_QUARANTINE_KEY };

export interface PreRestoreEmergencySnapshot {
  savedAt: string;
  reason: "pre_restore";
  state: StoredAppState;
}

export interface PersistStateResult {
  written: boolean;
  serialized: string | null;
  blockedDemoOverwrite: boolean;
  blockedCorruptOverwrite?: boolean;
  blockedUnreadableWrite?: boolean;
  blockedStaleVersion?: boolean;
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function generateDeviceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    return createAnonymousSession({
      nextBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    }).deviceId;
  }
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return SSR_PLACEHOLDER_DEVICE_ID;
}

/**
 * localStorage'dan okunan JSON metnini guvenle ayristirip sanitize eder.
 * Hem ilk yuklemede hem de coklu sekme STATE_UPDATED senkronunda kullanilir.
 */
export function parseStoredAppState(
  raw: string,
  prev: StoredAppState,
): StoredAppState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAppState> & {
      deletedTombstones?: Record<string, string>;
    };
    if (
      !parsed ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.holdings) ||
      !Array.isArray(parsed.cashflows)
    ) {
      return null;
    }
    if (!validatePersistedCollectionIntegrity(parsed).ok) {
      return null;
    }
    const validId =
      isValidDeviceId(parsed.deviceId) && parsed.deviceId !== SSR_PLACEHOLDER_DEVICE_ID
        ? (parsed.deviceId as string)
        : prev.deviceId !== SSR_PLACEHOLDER_DEVICE_ID
          ? prev.deviceId
          : generateDeviceId();

    const migrated = migrateHoldingsToCustomPortfolios(
      parsed.holdings,
      parsed.portfolios ?? prev.portfolios,
    );

    const besContracts = sanitizeBesContracts(parsed.besContracts);
    const repairedHoldings = repairBesStateContributionPortfolios(
      migrated.holdings.map((h) => {
        const ca = sanitizeCorporateActions(h.corporateActions);
        return ca ? { ...h, corporateActions: ca } : h;
      }),
      besContracts,
      migrated.portfolios,
    );

    const candidate: StoredAppState = {
      ...prev,
      ...parsed,
      deviceId: validId,
      vaultVersion: normalizeVaultVersion(parsed.vaultVersion, 0),
      syncedVaultDeviceId: isValidDeviceId(parsed.syncedVaultDeviceId)
        ? (parsed.syncedVaultDeviceId as string).toLowerCase()
        : undefined,
      portfolios: migrated.portfolios,
      holdings: repairedHoldings,
      customCashflowCategories: sanitizeCustomCashflowCategories(parsed.customCashflowCategories),
      recurringTemplates: sanitizeRecurringTemplates(parsed.recurringTemplates),
      dividends: sanitizeDividends(parsed.dividends),
      besSettings: sanitizeBesSettings(parsed.besSettings, prev.besSettings),
      besBasketTemplate: Object.prototype.hasOwnProperty.call(parsed, "besBasketTemplate")
        ? sanitizeBesBasketTemplate(parsed.besBasketTemplate)
        : null,
      besContracts,
      besPendingContributions: sanitizeBesPendingContributions(parsed.besPendingContributions),
      termDeposits: sanitizeTermDeposits(parsed.termDeposits),
      debts: sanitizeDebts(parsed.debts),
      includeDebtsInNetWorth: parsed.includeDebtsInNetWorth !== false,
      netWorthSnapshots: sanitizeSnapshots(parsed.netWorthSnapshots),
      quickEntries: sanitizeQuickEntries(parsed.quickEntries),
      deletedRecords: sanitizeDeletedRecords(parsed.deletedRecords ?? parsed.deletedTombstones),
    };
    return {
      ...candidate,
      isDemoData: resolveParsedDemoFlag(parsed, candidate),
    };
  } catch {
    return null;
  }
}

/**
 * Depodaki ham kaydin gercek kullanici verisi (isDemoData === false veya kisisel kayit)
 * tasiyip tasimadigini kontrol eder.
 */
export function hasRealPersistedState(raw: string | null): boolean {
  if (!raw) return false;
  const parsed = parseStoredAppState(raw, createDefaultState());
  if (!parsed) return false;
  return parsed.isDemoData === false || hasPersonalVaultData(parsed);
}

export function isPersistedStorageUnreadable(storageOverride?: Storage | null): boolean {
  return checkPersistedStorageUnreadable(STORAGE_KEY, (raw) => parseStoredAppState(raw, createDefaultState()), storageOverride);
}

/** Poka-Yoke yazma zirhi: okunamayan yerel kaydi veya gercek veriyi acik karar disinda ezmez. */
export function writeStoredAppState(
  nextState: StoredAppState,
  options?: { allowDemoOverwrite?: boolean; allowCorruptOverwrite?: boolean; storage?: Storage | null },
): PersistStateResult {
  const storage = options?.storage !== undefined ? options.storage : safeLocalStorage();
  if (!storage) return { written: false, serialized: null, blockedDemoOverwrite: false };
  if (isVersionWriteBlocked(storage)) return { written: false, serialized: null, blockedDemoOverwrite: false, blockedStaleVersion: true };
  try {
    const existingRaw = storage.getItem(STORAGE_KEY);
    const existingParsed = existingRaw ? parseStoredAppState(existingRaw, createDefaultState()) : null;
    if (shouldBlockCorruptStorageWrite({ isExistingUnreadable: isUnreadableStoredRaw(existingRaw, existingParsed), allowCorruptOverwrite: options?.allowCorruptOverwrite })) {
      return { written: false, serialized: null, blockedDemoOverwrite: false, blockedCorruptOverwrite: true };
    }
    if (nextState.isDemoData === true && !options?.allowDemoOverwrite && hasRealPersistedState(existingRaw)) {
      return { written: false, serialized: null, blockedDemoOverwrite: true };
    }
    const sanitizedState = stripLegacyVaultFields({
      ...nextState,
      deletedRecords: sanitizeDeletedRecords(nextState.deletedRecords),
    });
    const serialized = JSON.stringify(sanitizedState);
    if (!parseStoredAppState(serialized, createDefaultState())) {
      return { written: false, serialized: null, blockedDemoOverwrite: false, blockedUnreadableWrite: true };
    }
    storage.setItem(STORAGE_KEY, serialized);
    return { written: true, serialized, blockedDemoOverwrite: false };
  } catch {
    return { written: false, serialized: null, blockedDemoOverwrite: false };
  }
}

/**
 * Geri yukleme oncesi cihazda kayitli gercek kullanici verisi varsa,
 * mevcut durumun acil durum anlik kopyasini ayri kurtarma anahtarina saklar.
 */
export function savePreRestoreEmergencySnapshot(
  currentState: StoredAppState,
  storageOverride?: Storage | null,
): { saved: boolean; savedAt: string | null } {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage || isVersionWriteBlocked(storage)) return { saved: false, savedAt: null };

  let candidate: StoredAppState | null = null;
  if (hasPersonalVaultData(currentState)) {
    candidate = { ...currentState, isDemoData: false };
  } else {
    const existingRaw = storage.getItem(STORAGE_KEY);
    if (existingRaw) {
      const parsed = parseStoredAppState(existingRaw, currentState);
      if (parsed && hasPersonalVaultData(parsed)) {
        candidate = { ...parsed, isDemoData: false };
      }
    }
  }

  if (!candidate) {
    return { saved: false, savedAt: null };
  }

  const savedAt = new Date().toISOString();
  const snapshot: PreRestoreEmergencySnapshot = {
    savedAt,
    reason: "pre_restore",
    state: candidate,
  };
  try {
    storage.setItem(PRE_RESTORE_BACKUP_STORAGE_KEY, JSON.stringify(snapshot));
    return { saved: true, savedAt };
  } catch {
    return { saved: false, savedAt: null };
  }
}

export function readPreRestoreEmergencySnapshot(
  storageOverride?: Storage | null,
): PreRestoreEmergencySnapshot | null {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  if (!storage) return null;
  const raw = storage.getItem(PRE_RESTORE_BACKUP_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PreRestoreEmergencySnapshot>;
    if (
      !parsed ||
      typeof parsed.savedAt !== "string" ||
      parsed.reason !== "pre_restore" ||
      !parsed.state
    ) {
      return null;
    }
    const normalized = parseStoredAppState(JSON.stringify(parsed.state), createDefaultState());
    if (!normalized) return null;
    return {
      savedAt: parsed.savedAt,
      reason: "pre_restore",
      state: normalized,
    };
  } catch {
    return null;
  }
}

export function quarantineCorruptStoredRaw(raw: string, storageOverride?: Storage | null): boolean {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  return quarantineCorruptRawSafe(raw, storage);
}

/**
 * Geri yuklenen state icin gecerli deviceId ve isDemoData: false bayragini garanti eder.
 */
export function hydrateStoredAppState(
  fallbackState: StoredAppState,
): { raw: string | null; state: StoredAppState | null; corrupt: boolean } {
  const storage = safeLocalStorage();
  if (!storage) return { raw: null, state: null, corrupt: false };
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return { raw: null, state: null, corrupt: false };
  const parsed = parseStoredAppState(raw, fallbackState);
  if (parsed) return { raw, state: parsed, corrupt: false };
  quarantineCorruptStoredRaw(raw, storage);
  return { raw, state: null, corrupt: true };
}

export function buildDurableRestoredState(
  prev: StoredAppState,
  incoming: Partial<StoredAppState>,
): StoredAppState {
  const restored = restoreStoredRecords(prev, incoming);
  const validDeviceId =
    isValidDeviceId(restored.deviceId) && restored.deviceId !== SSR_PLACEHOLDER_DEVICE_ID
      ? restored.deviceId
      : generateDeviceId();
  return {
    ...restored,
    deviceId: validDeviceId,
    isDemoData: false,
  };
}

/**
 * Coklu sekme ve on plana donus (visibilitychange/pageshow) kalicilik dinleyicisi.
 * Gercek kullanici verisinin (isDemoData === false) asla demo veriye dusmesine izin vermez.
 */
export function installStorageForegroundGuard(options: {
  getLatestState: () => StoredAppState;
  getLastPersistedRaw: () => string | null;
  onAdoptExternalRaw: (raw: string) => void;
  onRepairMissingOrDemoStorage: (currentState: StoredAppState) => void;
  onDetectUnreadableExternalRaw?: (raw: string) => void;
  isStorageProtectionLocked?: () => boolean;
}): () => void {
  const syncFromStorage = () => {
    try {
      const storage = safeLocalStorage();
      if (!storage) return;
      const latest = options.getLatestState();
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) {
        if (latest.isDemoData === false) options.onRepairMissingOrDemoStorage(latest);
        return;
      }
      if (raw === options.getLastPersistedRaw()) return;
      const parsed = parseStoredAppState(raw, latest);
      if (!parsed) {
        quarantineCorruptStoredRaw(raw, storage);
        options.onDetectUnreadableExternalRaw?.(raw);
        return;
      }
      if (!options.isStorageProtectionLocked?.() && latest.isDemoData === false && parsed.isDemoData === true) {
        options.onRepairMissingOrDemoStorage(latest);
        return;
      }
      options.onAdoptExternalRaw(raw);
    } catch {
      // Depolama erisimi engelliyse sessizce devam et.
    }
  };

  const unsubscribe = subscribeCrossTabMessages((message) => {
    if (message.type === "STATE_UPDATED") syncFromStorage();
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
