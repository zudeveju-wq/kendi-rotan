"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { isValidDeviceId } from "@/core/finance/anonymousSession";
import {
  markLocalDataUpdatedAt, readDriveSyncMeta, updateDriveSyncMeta,
} from "@/components/backup/driveAutoSyncState";
import { clearDriveConflictCopy } from "@/components/backup/driveConflictCopy";
import type { DriveRestoreOptions } from "@/components/backup/driveContinueExecution";
import { clearLocalDiskWriteFailed } from "@/components/backup/driveStateConsistency";
import { notifyLocalDataReplaced } from "@/components/backup/driveUndoInvalidationSignal";
import { evaluateVersionWriteGate, isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { publishCrossTabMessage } from "./crossTabSync";
import { bumpExternalAdoptionSeq } from "./externalAdoptionSignal";
import {
  convertTryToDisplay, createDefaultState, derivePortfolioMetrics,
  type BesBasketTemplate, type BesSettings, type DisplayCurrency, type StoredAppState,
} from "./portfolioStoreDefaults";
import { useBesBasketBridge } from "./useBesBasketBridge";
import { useDebtActions } from "./useDebtActions";
import {
  buildDurableRestoredState, parseStoredAppStateWithMeta,
  savePreRestoreEmergencySnapshot,
} from "./portfolioStoreStorage";
import { writePortfolioStateWithDiskTracking } from "./portfolioStorePersistHelper";
import {
  adoptExistingStorageIfPresent, applyLegacyDemoMigration,
  hasUnadoptedExternalStorageData, installStorageForegroundGuard,
  runInitialHydration, type UsePortfolioStoreOptions,
} from "./portfolioStoreHydration";
import { shouldBlockCorruptStorageWrite } from "./storageCorruptionGuard";
import { useStorageProtectionLock } from "./useStorageProtectionLock";
import type { MarketSyncInfo } from "./marketPriceSync";
import { useMarketPriceRefresh } from "./useMarketPriceRefresh";
import type { HoldingRecord } from "./recordTypes";
import { listBesExistingPositions } from "./besPortfolioWrites";
import { clearVaultRecords } from "./demoDataMode";
import { useBesContractActions } from "./useBesContractActions";
import { useBudgetAndTrActions } from "./useBudgetAndTrActions";
import { useCustomPortfolioActions } from "./useCustomPortfolioActions";
import { usePortfolioCoreWrites } from "./usePortfolioCoreWrites";
import { useRecordActions } from "./useRecordActions";
import { useTermDepositActions } from "./useTermDepositActions";
import { useTradeActions } from "./useTradeActions";
import { mergeVaultStatesDeterministically } from "./vaultConflictMerge";
import { hasAnyVaultRecords } from "./vaultDataCheck";

export { convertTryToDisplay };
export type {
  BesBasketTemplate, BesSettings, DisplayCurrency, MarketSyncInfo,
  StoredAppState, UsePortfolioStoreOptions,
};

export function usePortfolioStore(options?: UsePortfolioStoreOptions) {
  const [state, setState] = useState<StoredAppState>(createDefaultState);
  const [hydrated, setHydrated] = useState(false);
  const [userMutationSeq, setUserMutationSeq] = useState(0);
  const [autoInstallmentMutationSeq, setAutoInstallmentMutationSeq] = useState(0);
  const [externalAdoptSeq, setExternalAdoptSeq] = useState(0);
  const storageLock = useStorageProtectionLock();
  const skipNextPersistRef = useRef(false);
  const allowEmptyOverwriteForRawRef = useRef<string | null>(null);
  const hasMutatedBeforeHydrateRef = useRef(false);
  const lastPersistedRawRef = useRef<string | null>(null);
  const dismissUndoRef = useRef<() => void>(() => {});
  const latestStateRef = useRef<StoredAppState>(state);
  latestStateRef.current = state;
  const latestHoldingsRef = useRef<HoldingRecord[]>(state.holdings);
  const latestUsdTryRef = useRef<string>(state.usdTryRate);
  const onDemoMigratedRef = useRef(options?.onDemoMigrated);
  onDemoMigratedRef.current = options?.onDemoMigrated;
  const onUnadoptedWriteBlockedRef = useRef(options?.onUnadoptedWriteBlocked);
  onUnadoptedWriteBlockedRef.current = options?.onUnadoptedWriteBlocked;

  useEffect(() => {
    latestHoldingsRef.current = state.holdings;
    latestUsdTryRef.current = state.usdTryRate;
    if (hydrated && hasAnyVaultRecords(state) && readDriveSyncMeta().clearedLocalDataAt) {
      updateDriveSyncMeta({ clearedLocalDataAt: null });
    }
  }, [hydrated, state]);

  const setStateAtomic = useCallback((updater: SetStateAction<StoredAppState>) => {
    setState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      latestStateRef.current = next;
      return next;
    });
  }, []);

  const syncRefs = useCallback((next: StoredAppState) => {
    latestStateRef.current = next;
    latestHoldingsRef.current = next.holdings;
    latestUsdTryRef.current = next.usdTryRate;
  }, []);

  const applyAdoptedState = useCallback((next: StoredAppState, raw: string) => {
    clearLocalDiskWriteFailed();
    lastPersistedRawRef.current = raw;
    skipNextPersistRef.current = true;
    syncRefs(next);
    setStateAtomic((prev) => (prev === next ? prev : next));
    dismissUndoRef.current();
  }, [setStateAtomic, syncRefs]);

  const getMigrationDeps = useCallback(() => ({
    getLatestState: () => latestStateRef.current,
    applyState: applyAdoptedState,
    unlockStorageLock: storageLock.unlock,
    onExternalAdopted: setExternalAdoptSeq,
    onDemoMigrated: () => onDemoMigratedRef.current?.(),
  }), [applyAdoptedState, storageLock]);

  const adoptExisting = useCallback(
    () => adoptExistingStorageIfPresent(getMigrationDeps(), { acceptEmptyValidState: lastPersistedRawRef.current !== null }),
    [getMigrationDeps],
  );
  const applyMigratedDemoState = useCallback(
    (raw: string, migratedState: StoredAppState) => applyLegacyDemoMigration(raw, migratedState, getMigrationDeps()),
    [getMigrationDeps],
  );

  const persistSynchronously = useCallback(
    (nextState: StoredAppState, allowEmptyOverwrite = false, allowCorruptOverwrite = false, expectedRaw?: string | null) => {
      if (isVersionWriteBlocked()) return { written: false, serialized: null, blockedEmptyOverwrite: false, blockedStaleVersion: true };
      if (shouldBlockCorruptStorageWrite({ storageProtectionLocked: storageLock.lockedRef.current, isExistingUnreadable: false, allowCorruptOverwrite })) {
        return { written: false, serialized: null, blockedEmptyOverwrite: false, blockedCorruptOverwrite: true };
      }
      skipNextPersistRef.current = false;
      const requireAdoptedExisting = !allowEmptyOverwrite && hasUnadoptedExternalStorageData(lastPersistedRawRef.current);
      const persistOpts = {
        allowEmptyOverwrite, allowCorruptOverwrite, requireAdoptedExisting,
        ...(expectedRaw !== undefined ? { expectedRaw } : {}),
      };
      const result = writePortfolioStateWithDiskTracking(nextState, persistOpts, lastPersistedRawRef.current);
      storageLock.syncFromPersistResult(result, allowCorruptOverwrite);
      if (result.blockedEmptyOverwrite || result.blockedUnadoptedOverwrite || result.blockedConcurrentChange) {
        adoptExisting();
        onUnadoptedWriteBlockedRef.current?.();
        return result;
      }
      syncRefs(nextState);
      if (result.written && result.serialized) {
        lastPersistedRawRef.current = result.serialized;
        publishCrossTabMessage("STATE_UPDATED");
      }
      return result;
    },
    [adoptExisting, storageLock, syncRefs],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      runInitialHydration({
        hasMutatedBeforeHydrate: hasMutatedBeforeHydrateRef.current,
        lastPersistedRaw: lastPersistedRawRef.current,
        latestState: latestStateRef.current,
        applyAdoptedState,
        applyMigratedDemoState,
        onExternalAdopted: setExternalAdoptSeq,
        onUnadoptedWriteBlocked: () => onUnadoptedWriteBlockedRef.current?.(),
        onHydratedParsed: (raw, parsed) => {
          lastPersistedRawRef.current = raw;
          syncRefs(parsed);
          setStateAtomic((prev) => parseStoredAppStateWithMeta(raw, prev)?.state ?? prev);
        },
        onHydratedCorrupt: (raw) => {
          lastPersistedRawRef.current = raw;
          skipNextPersistRef.current = true;
          storageLock.lock();
        },
        onEnsureDeviceId: (deviceId) => {
          setStateAtomic((prev) => ({ ...prev, deviceId }));
        },
      });
    } catch {
      // Depolama erisimi engelliyse bellek durumu ile devam et
    } finally {
      setHydrated(true);
    }
  }, [applyAdoptedState, applyMigratedDemoState, setStateAtomic, storageLock, syncRefs]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const emptyOverwriteExpectedRaw = allowEmptyOverwriteForRawRef.current;
    allowEmptyOverwriteForRawRef.current = null;
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    if (shouldBlockCorruptStorageWrite({ storageProtectionLocked: storageLock.lockedRef.current, isExistingUnreadable: false, allowCorruptOverwrite: false })) {
      return;
    }
    try {
      const serialized = JSON.stringify(state);
      if (serialized === lastPersistedRawRef.current) return;
      const requireAdoptedExisting = hasUnadoptedExternalStorageData(lastPersistedRawRef.current);
      const result = writePortfolioStateWithDiskTracking(state, { emptyOverwriteExpectedRaw, requireAdoptedExisting }, lastPersistedRawRef.current);
      storageLock.syncFromPersistResult(result, false);
      if (result.blockedEmptyOverwrite || result.blockedUnadoptedOverwrite) {
        adoptExisting();
        onUnadoptedWriteBlockedRef.current?.();
        return;
      }
      if (result.written && result.serialized) {
        lastPersistedRawRef.current = result.serialized;
        publishCrossTabMessage("STATE_UPDATED");
      }
    } catch {
      // Depolama kotasi dolduysa sessizce devam et
    }
  }, [adoptExisting, hydrated, state, storageLock]);

  const { pricesReady, marketSyncInfo, refreshMarketPrices } = useMarketPriceRefresh({
    hydrated,
    latestStateRef,
    setStateAtomic,
  });

  const setUserState = useCallback(
    (updater: SetStateAction<StoredAppState>) => {
      if (isVersionWriteBlocked()) return;
      if (hasUnadoptedExternalStorageData(lastPersistedRawRef.current) && adoptExisting()) {
        onUnadoptedWriteBlockedRef.current?.();
        return;
      }
      hasMutatedBeforeHydrateRef.current = true;
      if (storageLock.lockedRef.current) {
        setStateAtomic(updater);
        return;
      }
      if (lastPersistedRawRef.current !== null) {
        allowEmptyOverwriteForRawRef.current = lastPersistedRawRef.current;
      }
      skipNextPersistRef.current = false;
      setStateAtomic(updater);
      setUserMutationSeq((seq) => seq + 1);
      markLocalDataUpdatedAt();
    },
    [adoptExisting, setStateAtomic, storageLock],
  );

  const records = useRecordActions(latestStateRef, setUserState);
  dismissUndoRef.current = records.dismissUndo;

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    return installStorageForegroundGuard({
      getLatestState: () => latestStateRef.current,
      getLastPersistedRaw: () => lastPersistedRawRef.current,
      isStorageProtectionLocked: () => storageLock.lockedRef.current,
      onAdoptExternalRaw: (raw) => {
        const meta = parseStoredAppStateWithMeta(raw, latestStateRef.current);
        if (!meta) return;
        storageLock.unlock();
        if (meta.migratedFromDemo) {
          applyMigratedDemoState(raw, meta.state);
        } else {
          applyAdoptedState(meta.state, raw);
        }
        setExternalAdoptSeq(bumpExternalAdoptionSeq());
      },
      onDetectUnreadableExternalRaw: (raw) => {
        lastPersistedRawRef.current = raw;
        skipNextPersistRef.current = true;
        storageLock.lock();
      },
      onRepairMissingStorage: (current) => {
        if (!storageLock.lockedRef.current) persistSynchronously(current, false);
      },
    });
  }, [applyAdoptedState, applyMigratedDemoState, hydrated, persistSynchronously, storageLock]);

  const coreWrites = usePortfolioCoreWrites({
    latestStateRef, setUserState, persistSynchronously, syncRefs, refreshMarketPrices,
  });
  const trades = useTradeActions(latestStateRef, setUserState, refreshMarketPrices, records.registerUndo);
  const budgetTr = useBudgetAndTrActions(setUserState, latestStateRef);
  const besContractsActions = useBesContractActions(setUserState, latestStateRef);
  const termDepositActions = useTermDepositActions(latestStateRef, setUserState);
  const setAutoPayState = useCallback((updater: SetStateAction<StoredAppState>) => {
    setUserState((prev) => (typeof updater === "function" ? updater(prev) : updater));
    setAutoInstallmentMutationSeq((seq) => seq + 1);
  }, [setUserState]);
  const debtActions = useDebtActions(latestStateRef, setUserState, hydrated, setAutoPayState);
  const customPortfolios = useCustomPortfolioActions(latestStateRef, setUserState, state.portfolios, records.registerUndo);

  const toggleCurrency = useCallback(() => {
    setStateAtomic((prev) => ({ ...prev, displayCurrency: prev.displayCurrency === "TRY" ? "USD" : "TRY" }));
  }, [setStateAtomic]);
  const setVaultVersion = useCallback((nextVersion: number, syncedVaultDeviceId?: string) => {
    if (!Number.isInteger(nextVersion) || nextVersion < 0) return;
    const normalizedVaultId = syncedVaultDeviceId && isValidDeviceId(syncedVaultDeviceId)
      ? syncedVaultDeviceId.toLowerCase() : undefined;
    setStateAtomic((prev) => ({
      ...prev, vaultVersion: nextVersion, ...(normalizedVaultId ? { syncedVaultDeviceId: normalizedVaultId } : {}),
    }));
  }, [setStateAtomic]);
  const updateFireSettings = useCallback(
    (patch: Partial<StoredAppState["fireSettings"]>) => {
      setUserState((prev) => ({ ...prev, fireSettings: { ...prev.fireSettings, ...patch } }));
    },
    [setUserState],
  );

  const clearAllData = useCallback(() => {
    if (isVersionWriteBlocked()) {
      return;
    }
    const curMeta = readDriveSyncMeta();
    updateDriveSyncMeta({
      syncSessionEpoch: (curMeta.syncSessionEpoch ?? 0) + 1,
      dirtyAt: null,
      clearedLocalDataAt: new Date().toISOString(),
    });
    clearDriveConflictCopy();
    const cleared = clearVaultRecords(latestStateRef.current);
    persistSynchronously(cleared, true, true);
    setStateAtomic((prev) => clearVaultRecords(prev));
    const hasRemainingRecords =
      hasAnyVaultRecords(cleared) || Object.keys(cleared.deletedRecords ?? {}).length > 0;
    if (hasRemainingRecords) {
      setUserMutationSeq((seq) => seq + 1);
      markLocalDataUpdatedAt();
    }
    records.dismissUndo();
    notifyLocalDataReplaced();
  }, [persistSynchronously, records, setStateAtomic]);

  const saveBesBasketTemplate = useBesBasketBridge(state.besBasketTemplate, latestStateRef, setUserState);

  const restoreState = useCallback(
    (incoming: Partial<StoredAppState>, restoreOptions?: DriveRestoreOptions): boolean => {
      storageLock.clearRestoreError();
      const versionGate = evaluateVersionWriteGate();
      if (versionGate.blocked) {
        storageLock.recordRestoreBuildError(new Error(versionGate.message ?? ""));
        return false;
      }
      let durable: StoredAppState;
      try {
        durable = buildDurableRestoredState(latestStateRef.current, incoming);
      } catch (err) {
        storageLock.recordRestoreBuildError(err);
        return false;
      }
      hasMutatedBeforeHydrateRef.current = true;
      if (!restoreOptions?.skipEmergencySnapshot) {
        savePreRestoreEmergencySnapshot(latestStateRef.current);
      }
      const expectedRaw = restoreOptions?.requireSameTabBaseline
        ? lastPersistedRawRef.current
        : restoreOptions?.expectedRaw;
      const persisted = persistSynchronously(durable, true, true, expectedRaw);
      if (!persisted.written) {
        storageLock.recordRestorePersistFailure(persisted);
        return false;
      }
      setStateAtomic((prev) => buildDurableRestoredState(prev, incoming));
      records.dismissUndo();
      if (!restoreOptions?.preserveAutoLoadUndo) notifyLocalDataReplaced();
      return true;
    },
    [persistSynchronously, records, setStateAtomic, storageLock],
  );

  const mergeRemoteVaultState = useCallback(
    (remote: StoredAppState, isLocalDirty = true, mergeOptions?: { keepDirty?: boolean }) => {
      if (isVersionWriteBlocked()) return;
      hasMutatedBeforeHydrateRef.current = true;
      const merged = mergeVaultStatesDeterministically(latestStateRef.current, remote, { isLocalDirty }).state;
      persistSynchronously(merged, false);
      setStateAtomic((prev) => mergeVaultStatesDeterministically(prev, remote, { isLocalDirty }).state);
      if (!mergeOptions?.keepDirty) records.dismissUndo();
    },
    [persistSynchronously, records, setStateAtomic],
  );

  const derived = derivePortfolioMetrics(state);

  return {
    state, hydrated, pricesReady, storageProtectionLocked: storageLock.locked, userMutationSeq,
    autoInstallmentMutationSeq, externalAdoptSeq,
    getLastRestoreError: storageLock.getLastRestoreError,
    ...derived, marketSyncInfo, refreshMarketPrices, toggleCurrency, ...coreWrites,
    recordTrade: trades.recordTrade, updateTrade: trades.updateTrade, deleteTrade: trades.deleteTrade,
    refreshHistoricalFx: trades.refreshHistoricalFx, applyCorporateAction: trades.applyCorporateAction,
    removeHolding: records.deleteHolding, deleteHolding: records.deleteHolding, updateHolding: records.updateHolding,
    removeCashflow: records.deleteCashflow, deleteCashflow: records.deleteCashflow, updateCashflow: records.updateCashflow,
    ...budgetTr, ...besContractsActions, ...termDepositActions, ...debtActions, ...customPortfolios,
    besExistingPositions: listBesExistingPositions(state.holdings),
    updateNetWorthSnapshot: records.updateNetWorthSnapshot, deleteNetWorthSnapshot: records.deleteNetWorthSnapshot,
    addQuickEntry: records.addQuickEntry, updateQuickEntry: records.updateQuickEntry,
    deleteQuickEntry: records.deleteQuickEntry,
    undoLastDelete: records.undoLastDelete, dismissUndo: records.dismissUndo, lastUndo: records.lastUndo,
    setVaultVersion, updateFireSettings, clearAllData, restoreState, mergeRemoteVaultState, saveBesBasketTemplate,
  };
}
