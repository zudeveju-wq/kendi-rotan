"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import {
  createAssetHolding, mergeNetWorthSnapshot,
  resolveFallbackPortfolioId, sanitizeCustomPortfolios, toDecimal,
  type AssetHoldingInput, type CashflowEntryInput, type NetWorthSnapshot, type RecurringCashflowTemplateInput,
} from "@/core/finance";
import { isValidDeviceId } from "@/core/finance/anonymousSession";
import { markLocalDataUpdatedAt } from "@/components/backup/driveAutoSyncState";
import { evaluateVersionWriteGate, isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { publishCrossTabMessage } from "./crossTabSync";
import { bumpExternalAdoptionSeq } from "./externalAdoptionSignal";
import {
  convertTryToDisplay, createDefaultState, derivePortfolioMetrics,
  SSR_PLACEHOLDER_DEVICE_ID,
  type BesBasketTemplate, type BesSettings, type DisplayCurrency, type StoredAppState,
} from "./portfolioStoreDefaults";
import { useBesBasketBridge } from "./useBesBasketBridge";
import { useDebtActions } from "./useDebtActions";
import {
  buildDurableRestoredState, generateDeviceId, hydrateStoredAppState,
  installStorageForegroundGuard, parseStoredAppState, savePreRestoreEmergencySnapshot, writeStoredAppState,
} from "./portfolioStoreStorage";
import { shouldBlockCorruptStorageWrite } from "./storageCorruptionGuard";
import { useStorageProtectionLock } from "./useStorageProtectionLock";
import type { MarketSyncInfo } from "./marketPriceSync";
import { useMarketPriceRefresh } from "./useMarketPriceRefresh";
import type { HoldingRecord } from "./recordTypes";
import { listBesExistingPositions } from "./besPortfolioWrites";
import { commitBulkAssetsToState, type BulkHoldingCommitInput } from "./bulkAssetCommit";
import { clearDemoState, isDemoDataActive, markRealDataState } from "./demoDataMode";
import { useBesContractActions } from "./useBesContractActions";
import { useBudgetAndTrActions } from "./useBudgetAndTrActions";
import { useCustomPortfolioActions } from "./useCustomPortfolioActions";
import { useRecordActions } from "./useRecordActions";
import { useTermDepositActions } from "./useTermDepositActions";
import { useTradeActions } from "./useTradeActions";
import { mergeVaultStatesDeterministically } from "./vaultConflictMerge";
import {
  applyLinkedCashflowCommitToState,
  buildNewCashflowEntry,
  prepareLinkedCashflowAndTemplate,
} from "./recurringCashflowCommit";

export { convertTryToDisplay };
export type { BesBasketTemplate, BesSettings, DisplayCurrency, MarketSyncInfo, StoredAppState };

export function usePortfolioStore() {
  const [state, setState] = useState<StoredAppState>(createDefaultState);
  const [hydrated, setHydrated] = useState(false);
  const [userMutationSeq, setUserMutationSeq] = useState(0);
  const [externalAdoptSeq, setExternalAdoptSeq] = useState(0);
  const storageLock = useStorageProtectionLock();
  const skipNextPersistRef = useRef(false);
  const allowDemoOverwriteRef = useRef(false);
  const hasMutatedBeforeHydrateRef = useRef(false);
  const lastPersistedRawRef = useRef<string | null>(null);
  const latestStateRef = useRef<StoredAppState>(state);
  latestStateRef.current = state;
  const latestHoldingsRef = useRef<HoldingRecord[]>(state.holdings);
  const latestUsdTryRef = useRef<string>(state.usdTryRate);

  useEffect(() => {
    latestHoldingsRef.current = state.holdings;
    latestUsdTryRef.current = state.usdTryRate;
  }, [state.holdings, state.usdTryRate]);

  const setStateAtomic = useCallback((updater: SetStateAction<StoredAppState>) => {
    setState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      latestStateRef.current = next;
      return next;
    });
  }, []);

  const persistSynchronously = useCallback(
    (nextState: StoredAppState, allowDemoOverwrite = false, allowCorruptOverwrite = false) => {
      if (isVersionWriteBlocked()) return { written: false, serialized: null, blockedDemoOverwrite: false, blockedStaleVersion: true };
      if (shouldBlockCorruptStorageWrite({ storageProtectionLocked: storageLock.lockedRef.current, isExistingUnreadable: false, allowCorruptOverwrite })) {
        return { written: false, serialized: null, blockedDemoOverwrite: false, blockedCorruptOverwrite: true };
      }
      skipNextPersistRef.current = false;
      latestStateRef.current = nextState;
      latestHoldingsRef.current = nextState.holdings;
      latestUsdTryRef.current = nextState.usdTryRate;
      const result = writeStoredAppState(nextState, { allowDemoOverwrite, allowCorruptOverwrite });
      storageLock.syncFromPersistResult(result, allowCorruptOverwrite);
      if (result.written && result.serialized) {
        lastPersistedRawRef.current = result.serialized;
        publishCrossTabMessage("STATE_UPDATED");
      }
      return result;
    },
    [storageLock],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (hasMutatedBeforeHydrateRef.current) return;
      const { raw, state: parsed, corrupt } = hydrateStoredAppState(latestStateRef.current);
      if (raw && parsed) {
        lastPersistedRawRef.current = raw;
        latestStateRef.current = parsed;
        latestHoldingsRef.current = parsed.holdings;
        latestUsdTryRef.current = parsed.usdTryRate;
        setStateAtomic((prev) => parseStoredAppState(raw, prev) ?? prev);
      } else if (raw && corrupt) {
        lastPersistedRawRef.current = raw;
        skipNextPersistRef.current = true;
        storageLock.lock();
      } else {
        setStateAtomic((prev) =>
          prev.deviceId !== SSR_PLACEHOLDER_DEVICE_ID ? prev : { ...prev, deviceId: generateDeviceId() },
        );
      }
    } catch {
      // Depolama erisimi engelliyse bellek durumu ile devam et
    } finally {
      setHydrated(true);
    }
  }, [setStateAtomic, storageLock]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const allowDemoOverwrite = allowDemoOverwriteRef.current;
    allowDemoOverwriteRef.current = false;
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    if (shouldBlockCorruptStorageWrite({ storageProtectionLocked: storageLock.lockedRef.current, isExistingUnreadable: false, allowCorruptOverwrite: allowDemoOverwrite })) return;
    try {
      const serialized = JSON.stringify(state);
      if (serialized === lastPersistedRawRef.current) return;
      const result = writeStoredAppState(state, { allowDemoOverwrite });
      storageLock.syncFromPersistResult(result, false);
      if (result.written && result.serialized) {
        lastPersistedRawRef.current = result.serialized;
        publishCrossTabMessage("STATE_UPDATED");
      }
    } catch {
      // Depolama kotasi dolduysa sessizce devam et
    }
  }, [hydrated, state, storageLock]);

  const { pricesReady, marketSyncInfo, refreshMarketPrices } = useMarketPriceRefresh({
    hydrated,
    latestStateRef,
    setStateAtomic,
  });

  const setUserState = useCallback(
    (updater: SetStateAction<StoredAppState>) => {
      if (isVersionWriteBlocked()) return;
      hasMutatedBeforeHydrateRef.current = true;
      if (storageLock.lockedRef.current) { setStateAtomic(updater); return; }
      skipNextPersistRef.current = false;
      setStateAtomic(updater);
      setUserMutationSeq((seq) => seq + 1);
      markLocalDataUpdatedAt();
    },
    [setStateAtomic, storageLock],
  );

  const records = useRecordActions(latestStateRef, setUserState);
  const { dismissUndo } = records;

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    return installStorageForegroundGuard({
      getLatestState: () => latestStateRef.current,
      getLastPersistedRaw: () => lastPersistedRawRef.current,
      isStorageProtectionLocked: () => storageLock.lockedRef.current,
      onAdoptExternalRaw: (raw) => {
        lastPersistedRawRef.current = raw; skipNextPersistRef.current = true; storageLock.unlock();
        setStateAtomic((prev) => parseStoredAppState(raw, prev) ?? prev);
        dismissUndo(); setExternalAdoptSeq(bumpExternalAdoptionSeq());
      },
      onDetectUnreadableExternalRaw: (raw) => {
        lastPersistedRawRef.current = raw; skipNextPersistRef.current = true; storageLock.lock();
      },
      onRepairMissingOrDemoStorage: (current) => { if (!storageLock.lockedRef.current) persistSynchronously(current, false); },
    });
  }, [dismissUndo, hydrated, persistSynchronously, setStateAtomic, storageLock]);
  const trades = useTradeActions(latestStateRef, setUserState, refreshMarketPrices, records.registerUndo);
  const budgetTr = useBudgetAndTrActions(setUserState, latestStateRef);
  const besContractsActions = useBesContractActions(setUserState, latestStateRef);
  const termDepositActions = useTermDepositActions(latestStateRef, setUserState);
  const debtActions = useDebtActions(latestStateRef, setUserState, hydrated);
  const customPortfolios = useCustomPortfolioActions(
    latestStateRef, setUserState, state.portfolios, records.registerUndo,
  );

  const addBulkAssets = useCallback((items: readonly BulkHoldingCommitInput[]) => {
    if (items.length === 0 || isVersionWriteBlocked()) return null;
    const base = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
    const idFactory = (prefix: string, idx: number) => `${prefix}-${base}-${idx}`;
    const preview = commitBulkAssetsToState(markRealDataState(latestStateRef.current), items, idFactory);
    latestStateRef.current = { ...preview.state, isDemoData: false };
    setUserState((prev) => ({ ...commitBulkAssetsToState(markRealDataState(prev), items, idFactory).state, isDemoData: false }));
    const affectedOpen = [...preview.createdHoldings, ...preview.updatedHoldings].filter((h) => toDecimal(h.quantity).gt(0));
    if (affectedOpen.length > 0) void refreshMarketPrices(affectedOpen);
    return preview;
  }, [refreshMarketPrices, setUserState]);

  const toggleCurrency = useCallback(() => {
    setStateAtomic((prev) => ({ ...prev, displayCurrency: prev.displayCurrency === "TRY" ? "USD" : "TRY" }));
  }, [setStateAtomic]);

  const addHolding = useCallback((input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => {
    if (isVersionWriteBlocked()) return;
    const id = `h-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
    const validated = createAssetHolding({ ...input, id });
    const updatedAt = new Date().toISOString();
    const apply = (prev: StoredAppState) => {
      const safe = sanitizeCustomPortfolios(prev.portfolios);
      const portfolioId = input.portfolioId && safe.some((p) => p.id === input.portfolioId) ? input.portfolioId : resolveFallbackPortfolioId(safe);
      const nextRecord: HoldingRecord = {
        id: validated.id, symbol: validated.symbol, name: validated.name, assetClass: validated.assetClass,
        subType: validated.subType, currency: validated.currency, quantity: validated.quantity,
        marketValueTry: validated.marketValueTry, costTry: validated.costTry, portfolioId, updatedAt,
      };
      return { state: { ...prev, isDemoData: false, holdings: [...prev.holdings, nextRecord] }, nextRecord };
    };
    const preview = apply(latestStateRef.current);
    latestStateRef.current = preview.state;
    setUserState((prev) => apply(prev).state);
    void refreshMarketPrices([preview.nextRecord]);
  }, [refreshMarketPrices, setUserState]);

  const addCashflow = useCallback((input: Omit<CashflowEntryInput, "id">) => {
    if (isVersionWriteBlocked()) return;
    const nextEntry = buildNewCashflowEntry(input);
    latestStateRef.current = { ...latestStateRef.current, isDemoData: false, cashflows: [...latestStateRef.current.cashflows, nextEntry] };
    setUserState((prev) => ({ ...prev, isDemoData: false, cashflows: [...prev.cashflows, nextEntry] }));
  }, [setUserState]);

  const addCashflowWithRecurringTemplate = useCallback(
    (cfInput: Omit<CashflowEntryInput, "id">, tplInput: Omit<RecurringCashflowTemplateInput, "id">, options?: { clearDemoFirst?: boolean }) => {
      const prepared = prepareLinkedCashflowAndTemplate(cfInput, tplInput);
      const prevSnapshot = latestStateRef.current;
      const persisted = persistSynchronously(applyLinkedCashflowCommitToState(prevSnapshot, prepared, options), false);
      if (!persisted.written) {
        latestStateRef.current = prevSnapshot;
        latestHoldingsRef.current = prevSnapshot.holdings;
        latestUsdTryRef.current = prevSnapshot.usdTryRate;
        throw new Error("Kayıt cihaz depolamasına yazılamadı. Depolama alanı dolu veya kapalı olabilir.");
      }
      setUserState((prev) => applyLinkedCashflowCommitToState(prev, prepared, options));
      if (options?.clearDemoFirst) records.dismissUndo();
      return prepared;
    },
    [persistSynchronously, records, setUserState],
  );

  const addNetWorthSnapshot = useCallback((snapshot: NetWorthSnapshot): { skipped: boolean } => {
    if (isVersionWriteBlocked()) return { skipped: true };
    const preview = mergeNetWorthSnapshot(latestStateRef.current.netWorthSnapshots, snapshot);
    if (preview.skipped) return { skipped: true };
    latestStateRef.current = {
      ...latestStateRef.current, isDemoData: false, netWorthSnapshots: preview.snapshots,
    };
    setUserState((prev) => {
      const merged = mergeNetWorthSnapshot(prev.netWorthSnapshots, snapshot);
      return merged.skipped ? prev : { ...prev, isDemoData: false, netWorthSnapshots: merged.snapshots };
    });
    return { skipped: false };
  }, [setUserState]);

  const setVaultVersion = useCallback((nextVersion: number, syncedVaultDeviceId?: string) => {
    if (!Number.isInteger(nextVersion) || nextVersion < 0) return;
    const normalizedVaultId =
      syncedVaultDeviceId && isValidDeviceId(syncedVaultDeviceId)
        ? syncedVaultDeviceId.toLowerCase()
        : undefined;
    setStateAtomic((prev) => ({
      ...prev, vaultVersion: nextVersion,
      ...(normalizedVaultId ? { syncedVaultDeviceId: normalizedVaultId } : {}),
    }));
  }, [setStateAtomic]);

  const updateFireSettings = useCallback(
    (patch: Partial<StoredAppState["fireSettings"]>) => {
      setUserState((prev) => ({ ...prev, fireSettings: { ...prev.fireSettings, ...patch } }));
    },
    [setUserState],
  );

  const resetToDemo = useCallback(() => {
    if (isVersionWriteBlocked()) return;
    hasMutatedBeforeHydrateRef.current = true;
    allowDemoOverwriteRef.current = true;
    const nextDemo: StoredAppState = { ...createDefaultState(), deviceId: latestStateRef.current.deviceId, vaultVersion: latestStateRef.current.vaultVersion };
    persistSynchronously(nextDemo, true, true);
    setStateAtomic((prev) => ({ ...createDefaultState(), deviceId: prev.deviceId, vaultVersion: prev.vaultVersion }));
    records.dismissUndo();
  }, [persistSynchronously, records, setStateAtomic]);

  const runClearState = useCallback((allowCorruptOverwrite: boolean) => {
    if (isVersionWriteBlocked()) return;
    persistSynchronously(clearDemoState(latestStateRef.current), false, allowCorruptOverwrite);
    setUserState((prev) => clearDemoState(prev));
    records.dismissUndo();
  }, [persistSynchronously, records, setUserState]);
  const clearDemoData = useCallback(() => runClearState(false), [runClearState]);
  const clearAllData = useCallback(() => runClearState(true), [runClearState]);

  const exitDemoMode = useCallback(() => {
    if (isVersionWriteBlocked()) return;
    persistSynchronously(markRealDataState(latestStateRef.current), false);
    setUserState((prev) => markRealDataState(prev));
  }, [persistSynchronously, setUserState]);

  const saveBesBasketTemplate = useBesBasketBridge(state.besBasketTemplate, latestStateRef, setUserState);

  const restoreState = useCallback((incoming: Partial<StoredAppState>): boolean => {
    storageLock.clearRestoreError();
    const versionGate = evaluateVersionWriteGate();
    if (versionGate.blocked) { storageLock.recordRestoreBuildError(new Error(versionGate.message ?? "")); return false; }
    let durable: StoredAppState;
    try { durable = buildDurableRestoredState(latestStateRef.current, incoming); }
    catch (err) { storageLock.recordRestoreBuildError(err); return false; }
    hasMutatedBeforeHydrateRef.current = true;
    savePreRestoreEmergencySnapshot(latestStateRef.current);
    const persisted = persistSynchronously(durable, false, true);
    if (!persisted.written) { storageLock.recordRestorePersistFailure(persisted); return false; }
    setStateAtomic((prev) => buildDurableRestoredState(prev, incoming));
    records.dismissUndo();
    return true;
  }, [persistSynchronously, records, setStateAtomic, storageLock]);

  const mergeRemoteVaultState = useCallback(
    (remote: StoredAppState, isLocalDirty = true, options?: { keepDirty?: boolean }) => {
      if (isVersionWriteBlocked()) return;
      hasMutatedBeforeHydrateRef.current = true;
      const merged = mergeVaultStatesDeterministically(latestStateRef.current, remote, { isLocalDirty }).state;
      persistSynchronously({ ...merged, isDemoData: false }, false);
      setStateAtomic((prev) => ({ ...mergeVaultStatesDeterministically(prev, remote, { isLocalDirty }).state, isDemoData: false }));
      if (!options?.keepDirty) records.dismissUndo();
    },
    [persistSynchronously, records, setStateAtomic],
  );

  const derived = derivePortfolioMetrics(state);

  const isDemoDataNow = useCallback(() => isDemoDataActive(latestStateRef.current), []);

  return {
    state, isDemoData: isDemoDataActive(state), isDemoDataNow, hydrated, pricesReady, storageProtectionLocked: storageLock.locked, userMutationSeq, externalAdoptSeq,
    getLastRestoreError: storageLock.getLastRestoreError,
    ...derived, marketSyncInfo, refreshMarketPrices, toggleCurrency,
    addHolding, addBulkAssets,
    recordTrade: trades.recordTrade, updateTrade: trades.updateTrade, deleteTrade: trades.deleteTrade,
    refreshHistoricalFx: trades.refreshHistoricalFx,
    applyCorporateAction: trades.applyCorporateAction,
    removeHolding: records.deleteHolding, deleteHolding: records.deleteHolding, updateHolding: records.updateHolding,
    addCashflow, addCashflowWithRecurringTemplate, removeCashflow: records.deleteCashflow, deleteCashflow: records.deleteCashflow, updateCashflow: records.updateCashflow,
    ...budgetTr, ...besContractsActions, ...termDepositActions, ...debtActions, ...customPortfolios,
    besExistingPositions: listBesExistingPositions(state.holdings),
    addNetWorthSnapshot, updateNetWorthSnapshot: records.updateNetWorthSnapshot, deleteNetWorthSnapshot: records.deleteNetWorthSnapshot,
    addQuickEntry: records.addQuickEntry, updateQuickEntry: records.updateQuickEntry, deleteQuickEntry: records.deleteQuickEntry,
    undoLastDelete: records.undoLastDelete, dismissUndo: records.dismissUndo, lastUndo: records.lastUndo,
    setVaultVersion, updateFireSettings, resetToDemo, clearDemoData, clearAllData, exitDemoMode,
    restoreState, mergeRemoteVaultState, saveBesBasketTemplate,
  };
}
