"use client";

import { createAnonymousSession, isValidDeviceId } from "@/core/finance/anonymousSession";
import {
  migrateHoldingsToCustomPortfolios, sanitizeCorporateActions, sanitizeDebts, sanitizeTermDeposits,
} from "@/core/finance";
import { validatePersistedCollectionIntegrity } from "@/core/finance/collectionIdCollisionValidation";
import { sanitizeCustomCashflowCategories } from "@/components/fire/customCashflowCategories";
import { stripLegacyVaultFields } from "@/lib/backup/backupEnvelope";
import { repairBesStateContributionPortfolios } from "./besStateContributionWrites";
import { clearVaultRecords, resolveParsedDemoFlag } from "./demoDataMode";
import {
  createDefaultState, SSR_PLACEHOLDER_DEVICE_ID, STORAGE_KEY, type StoredAppState,
} from "./portfolioStoreDefaults";
import {
  normalizeVaultVersion, restoreStoredRecords, sanitizeQuickEntries, sanitizeSnapshots,
} from "./recordCrud";
import { sanitizeDeletedRecords } from "./recordTombstones";
import {
  sanitizeBesBasketTemplate, sanitizeBesContracts, sanitizeBesPendingContributions,
  sanitizeBesSettings, sanitizeDividends, sanitizeRecurringTemplates,
} from "./recordSanitizers";
import {
  PRE_RESTORE_BACKUP_STORAGE_KEY,
  readPreRestoreEmergencySnapshotImpl,
  savePreRestoreEmergencySnapshotImpl,
  type PreRestoreEmergencySnapshot,
} from "./preRestoreEmergencySnapshot";
import { hasAnyVaultRecords } from "./vaultDataCheck";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import {
  evictOldestResolvedConflictCopy,
  isStorageQuotaExceededError,
} from "@/components/backup/storageQuotaHelper";
import {
  CORRUPT_STATE_QUARANTINE_KEY,
  isPersistedStorageUnreadable as checkPersistedStorageUnreadable,
  isUnreadableStoredRaw,
  quarantineCorruptStoredRaw as quarantineCorruptRawSafe,
  shouldBlockCorruptStorageWrite,
} from "./storageCorruptionGuard";

export {
  CORRUPT_STATE_QUARANTINE_KEY,
  PRE_RESTORE_BACKUP_STORAGE_KEY,
  type PreRestoreEmergencySnapshot,
};

export interface PersistStateResult {
  written: boolean;
  serialized: string | null;
  blockedEmptyOverwrite: boolean;
  blockedUnadoptedOverwrite?: boolean;
  blockedConcurrentChange?: boolean;
  blockedCorruptOverwrite?: boolean;
  blockedUnreadableWrite?: boolean;
  blockedStaleVersion?: boolean;
}

export interface ParsedAppStateMeta {
  state: StoredAppState;
  migratedFromDemo: boolean;
}

function stripDemoField(state: StoredAppState): StoredAppState {
  if (!Object.prototype.hasOwnProperty.call(state, "isDemoData")) {
    return state;
  }
  const clone = { ...state };
  delete (clone as unknown as Record<string, unknown>).isDemoData;
  return clone;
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
 * Eski surumden gelen degismemis `isDemoData: true` kaydini bos duruma gocer ve bunu isaretler.
 */
export function parseStoredAppStateWithMeta(
  raw: string,
  prev: StoredAppState,
): ParsedAppStateMeta | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAppState> & {
      deletedTombstones?: Record<string, string>;
      isDemoData?: unknown;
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

    const candidate: StoredAppState = stripDemoField({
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
    });

    const migratedFromDemo = resolveParsedDemoFlag(parsed as Record<string, unknown>, candidate);
    if (migratedFromDemo) {
      return { state: clearVaultRecords(candidate), migratedFromDemo: true };
    }
    return { state: candidate, migratedFromDemo: false };
  } catch {
    return null;
  }
}

export function parseStoredAppState(
  raw: string,
  prev: StoredAppState,
): StoredAppState | null {
  return parseStoredAppStateWithMeta(raw, prev)?.state ?? null;
}

/**
 * Depodaki ham kaydin herhangi bir kalici kullanici/kalinti kaydi tasiyip tasimadigini kontrol eder.
 * Eski degismemis demo kayitlari (`migratedFromDemo`) haric her kayit (duzenlenmis h-1 dahil) korunur.
 */
export function hasRealPersistedState(raw: string | null): boolean {
  if (!raw) return false;
  const meta = parseStoredAppStateWithMeta(raw, createDefaultState());
  if (!meta || meta.migratedFromDemo) return false;
  return hasAnyVaultRecords(meta.state);
}

export function isPersistedStorageUnreadable(storageOverride?: Storage | null): boolean {
  return checkPersistedStorageUnreadable(
    STORAGE_KEY,
    (raw) => parseStoredAppState(raw, createDefaultState()),
    storageOverride,
  );
}

interface WriteStoredAppStateOptions {
  allowEmptyOverwrite?: boolean;
  emptyOverwriteExpectedRaw?: string | null;
  allowCorruptOverwrite?: boolean;
  requireAdoptedExisting?: boolean;
  expectedRaw?: string | null;
  storage?: Storage | null;
}

function makeBlockedPersistResult(
  flags: Partial<PersistStateResult>,
): PersistStateResult {
  return {
    written: false,
    serialized: null,
    blockedEmptyOverwrite: false,
    ...flags,
  };
}

function isEmptyOverwriteAllowedForRaw(
  existingRaw: string | null,
  options?: WriteStoredAppStateOptions,
): boolean {
  if (options?.allowEmptyOverwrite) {
    return true;
  }
  const expected = options?.emptyOverwriteExpectedRaw;
  return expected !== undefined && expected !== null && existingRaw === expected;
}

function evaluateExistingStorageWriteBlock(
  existingRaw: string | null,
  nextState: StoredAppState,
  options?: WriteStoredAppStateOptions,
): PersistStateResult | null {
  if (options?.expectedRaw !== undefined && existingRaw !== options.expectedRaw) {
    return makeBlockedPersistResult({ blockedConcurrentChange: true });
  }
  const existingMeta = existingRaw
    ? parseStoredAppStateWithMeta(existingRaw, createDefaultState())
    : null;
  const blockCorrupt = shouldBlockCorruptStorageWrite({
    isExistingUnreadable: isUnreadableStoredRaw(existingRaw, existingMeta),
    allowCorruptOverwrite: options?.allowCorruptOverwrite,
  });
  if (blockCorrupt) {
    return makeBlockedPersistResult({ blockedCorruptOverwrite: true });
  }
  const existingHasRecords =
    existingMeta !== null &&
    !existingMeta.migratedFromDemo &&
    hasAnyVaultRecords(existingMeta.state);
  if (!existingHasRecords || isEmptyOverwriteAllowedForRaw(existingRaw, options)) {
    return null;
  }
  if (options?.requireAdoptedExisting) {
    return makeBlockedPersistResult({ blockedUnadoptedOverwrite: true });
  }
  if (!hasAnyVaultRecords(nextState)) {
    return makeBlockedPersistResult({ blockedEmptyOverwrite: true });
  }
  return null;
}

function checkPreCommitRawMatch(
  storage: Storage,
  nextState: StoredAppState,
  baselineRaw: string | null,
  options?: WriteStoredAppStateOptions,
): PersistStateResult | null {
  if (storage.getItem(STORAGE_KEY) !== baselineRaw) {
    return makeBlockedPersistResult({ blockedConcurrentChange: true });
  }
  const expectedEmptyRaw = options?.emptyOverwriteExpectedRaw;
  if (
    !options?.allowEmptyOverwrite &&
    expectedEmptyRaw !== undefined &&
    expectedEmptyRaw !== null &&
    !hasAnyVaultRecords(nextState) &&
    storage.getItem(STORAGE_KEY) !== expectedEmptyRaw
  ) {
    return makeBlockedPersistResult({ blockedEmptyOverwrite: true });
  }
  return null;
}

/** Poka-Yoke yazma zirhi: okunamayan yerel kaydi veya mevcut kayitlari acik karar disinda ezmez. */
export function writeStoredAppState(
  nextState: StoredAppState,
  options?: WriteStoredAppStateOptions,
): PersistStateResult {
  const storage = options?.storage !== undefined ? options.storage : safeLocalStorage();
  if (!storage) {
    return makeBlockedPersistResult({});
  }
  const maxQuotaRetries = 3;
  let baselineRaw: string | null | undefined = options?.expectedRaw;
  for (let attempt = 0; attempt <= maxQuotaRetries; attempt += 1) {
    if (isVersionWriteBlocked(storage)) {
      return makeBlockedPersistResult({ blockedStaleVersion: true });
    }
    let serialized: string;
    try {
      const existingRaw = storage.getItem(STORAGE_KEY);
      if (attempt === 0 && baselineRaw === undefined) {
        baselineRaw = existingRaw;
      }
      if (existingRaw !== baselineRaw) {
        return makeBlockedPersistResult({ blockedConcurrentChange: true });
      }
      const blocked = evaluateExistingStorageWriteBlock(existingRaw, nextState, options);
      if (blocked) {
        return blocked;
      }
      const sanitizedState = stripDemoField(
        stripLegacyVaultFields({
          ...nextState,
          deletedRecords: sanitizeDeletedRecords(nextState.deletedRecords),
        }),
      );
      serialized = JSON.stringify(sanitizedState);
      if (!parseStoredAppState(serialized, createDefaultState())) {
        return makeBlockedPersistResult({ blockedUnreadableWrite: true });
      }
      const preCommitBlock = checkPreCommitRawMatch(storage, nextState, baselineRaw, options);
      if (preCommitBlock) {
        return preCommitBlock;
      }
    } catch {
      return makeBlockedPersistResult({});
    }
    try {
      storage.setItem(STORAGE_KEY, serialized);
      return { written: true, serialized, blockedEmptyOverwrite: false };
    } catch (error) {
      if (isStorageQuotaExceededError(error)) {
        try {
          if (storage.getItem(STORAGE_KEY) !== baselineRaw) {
            return makeBlockedPersistResult({ blockedConcurrentChange: true });
          }
        } catch {
          return makeBlockedPersistResult({});
        }
        if (evictOldestResolvedConflictCopy(storage)) {
          continue;
        }
      }
      return makeBlockedPersistResult({});
    }
  }
  return makeBlockedPersistResult({});
}

export function savePreRestoreEmergencySnapshot(
  currentState: StoredAppState,
  storageOverride?: Storage | null,
): { saved: boolean; savedAt: string | null } {
  return savePreRestoreEmergencySnapshotImpl(currentState, parseStoredAppState, storageOverride);
}

export function readPreRestoreEmergencySnapshot(
  storageOverride?: Storage | null,
): PreRestoreEmergencySnapshot | null {
  return readPreRestoreEmergencySnapshotImpl(parseStoredAppState, storageOverride);
}

export function quarantineCorruptStoredRaw(raw: string, storageOverride?: Storage | null): boolean {
  const storage = storageOverride !== undefined ? storageOverride : safeLocalStorage();
  return quarantineCorruptRawSafe(raw, storage);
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
  return stripDemoField({ ...restored, deviceId: validDeviceId });
}

export { hydrateStoredAppState, installStorageForegroundGuard } from "./portfolioStoreHydration";
