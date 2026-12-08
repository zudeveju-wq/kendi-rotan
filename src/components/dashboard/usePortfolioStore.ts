"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import {
  createAssetHolding, createCashflowEntry, mergeNetWorthSnapshot,
  resolveFallbackPortfolioId, sanitizeCustomPortfolios, toDecimal,
  type AssetHoldingInput, type CashflowEntryInput, type NetWorthSnapshot,
} from "@/core/finance";
import { isValidDeviceId } from "@/core/finance/anonymousSession";
import { markVaultClean, markVaultDirty } from "@/components/privacy/vaultOfflineQueue";
import { publishCrossTabMessage, subscribeCrossTabMessages } from "./crossTabSync";
import {
  convertTryToDisplay, createDefaultState, derivePortfolioMetrics, STORAGE_KEY,
  type BesBasketTemplate, type BesSettings, type DisplayCurrency, type StoredAppState,
} from "./portfolioStoreDefaults";
import { clearBesBasketTemplateBridge, publishBesBasketTemplate } from "./besBasketTemplateBridge";
import { generateDeviceId, parseStoredAppState } from "./portfolioStoreStorage";
import { sameBesBasketTemplate, sanitizeBesBasketTemplate } from "./recordSanitizers";
import { restoreStoredRecords } from "./recordCrud";
import { formatMarketBadge, installVisibleMarketRefresh } from "./clientLiveMarketSync";
import { syncMarketPricesFromApi, type MarketSyncInfo } from "./marketPriceSync";
import { applyPortfolioTrade, deleteTradeFromHolding } from "./recordTrade";
import type { HoldingRecord, PortfolioTradeSubmitInput } from "./recordTypes";
import { listBesExistingPositions } from "./besPortfolioWrites";
import { commitBulkAssetsToState, type BulkHoldingCommitInput } from "./bulkAssetCommit";
import { clearDemoState, isDemoDataActive, markRealDataState } from "./demoDataMode";
import { useBesContractActions } from "./useBesContractActions";
import { useBudgetAndTrActions } from "./useBudgetAndTrActions";
import { useCustomPortfolioActions } from "./useCustomPortfolioActions";
import { useRecordActions } from "./useRecordActions";
import { mergeVaultStatesDeterministically } from "./vaultConflictMerge";

export { convertTryToDisplay };
export type { BesBasketTemplate, BesSettings, DisplayCurrency, MarketSyncInfo, StoredAppState };

export function usePortfolioStore() {
  const [state, setState] = useState<StoredAppState>(createDefaultState);
  const [hydrated, setHydrated] = useState(false);
  const [pricesReady, setPricesReady] = useState(false);
  const [userMutationSeq, setUserMutationSeq] = useState(0);
  const [marketSyncInfo, setMarketSyncInfo] = useState<MarketSyncInfo>({
    lastUpdatedAt: null,
    updatedCount: 0,
    loading: false,
    statusMessage: null,
  });
  const initialSyncTriggeredRef = useRef(false);
  const refreshLockRef = useRef(false);
  const skipNextPersistRef = useRef(false);
  const lastPersistedRawRef = useRef<string | null>(null);
  const latestHoldingsRef = useRef<HoldingRecord[]>(state.holdings);
  const latestUsdTryRef = useRef<string>(state.usdTryRate);

  useEffect(() => {
    latestHoldingsRef.current = state.holdings;
    latestUsdTryRef.current = state.usdTryRate;
  }, [state.holdings, state.usdTryRate]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        lastPersistedRawRef.current = raw;
        setState((prev) => parseStoredAppState(raw, prev) ?? { ...prev, deviceId: generateDeviceId() });
      } else {
        setState((prev) => ({ ...prev, deviceId: generateDeviceId() }));
      }
    } catch {
      // Bozuk localStorage kaydinda varsayilan durum ile devam et
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") {
      return;
    }
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    try {
      const serialized = JSON.stringify(state);
      if (serialized === lastPersistedRawRef.current) {
        return;
      }
      window.localStorage.setItem(STORAGE_KEY, serialized);
      lastPersistedRawRef.current = serialized;
      publishCrossTabMessage("STATE_UPDATED");
    } catch {
      // Depolama kotasi dolduysa sessizce devam et
    }
  }, [hydrated, state]);

  // Coklu sekme senkronu: baska sekme STORAGE_KEY guncellediginde geri yazma yapmadan state'i yenile
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") {
      return;
    }
    return subscribeCrossTabMessages((message) => {
      if (message.type !== "STATE_UPDATED") {
        return;
      }
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw || raw === lastPersistedRawRef.current) {
          return;
        }
        lastPersistedRawRef.current = raw;
        skipNextPersistRef.current = true;
        setState((prev) => parseStoredAppState(raw, prev) ?? prev);
      } catch {
        // Sessizce devam et
      }
    });
  }, [hydrated]);

  const refreshMarketPrices = useCallback(async (targetHoldings?: HoldingRecord[]) => {
    if (refreshLockRef.current) return;
    refreshLockRef.current = true;
    const sourceHoldings = targetHoldings ?? latestHoldingsRef.current;
    setMarketSyncInfo((prev) => ({ ...prev, loading: true }));

    try {
      const result = await syncMarketPricesFromApi(sourceHoldings, latestUsdTryRef.current);
      setState((prev) => ({
        ...prev,
        usdTryRate: result.usdTryRate ?? prev.usdTryRate,
        holdings: prev.holdings.map((h) => result.updatedHoldingsById.get(h.id) ?? h),
      }));
      setMarketSyncInfo({
        lastUpdatedAt: result.updatedAt,
        updatedCount: result.updatedCount,
        loading: false,
        statusMessage: result.statusMessage,
      });
    } catch {
      setMarketSyncInfo((prev) => ({
        ...prev,
        loading: false,
        statusMessage: formatMarketBadge("offline", new Date()),
      }));
    } finally {
      refreshLockRef.current = false;
      setPricesReady(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    if (!initialSyncTriggeredRef.current) {
      initialSyncTriggeredRef.current = true;
      void refreshMarketPrices();
    }
    return installVisibleMarketRefresh(() => {
      void refreshMarketPrices();
    });
  }, [hydrated, refreshMarketPrices]);

  const setUserState = useCallback((updater: SetStateAction<StoredAppState>) => {
    setState(updater);
    setUserMutationSeq((seq) => seq + 1);
    markVaultDirty();
  }, []);

  const records = useRecordActions(state, setUserState);
  const budgetTr = useBudgetAndTrActions(setUserState);
  const besContractsActions = useBesContractActions(setUserState);
  const customPortfolios = useCustomPortfolioActions(state, setUserState);

  const addBulkAssets = useCallback((items: readonly BulkHoldingCommitInput[]) => {
    if (items.length === 0) return;
    const base = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
    setUserState((prev) => {
      const res = commitBulkAssetsToState(markRealDataState(prev), items, (prefix, idx) => `${prefix}-${base}-${idx}`);
      if (res.createdHoldings.length > 0) void refreshMarketPrices(res.createdHoldings);
      return { ...res.state, isDemoData: false };
    });
  }, [refreshMarketPrices, setUserState]);

  const toggleCurrency = useCallback(() => {
    setState((prev) => ({ ...prev, displayCurrency: prev.displayCurrency === "TRY" ? "USD" : "TRY" }));
  }, []);

  const addHolding = useCallback(
    (input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => {
      const id = `h-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
      const validated = createAssetHolding({ ...input, id });
      setUserState((prev) => {
        const safe = sanitizeCustomPortfolios(prev.portfolios);
        const portfolioId =
          input.portfolioId && safe.some((p) => p.id === input.portfolioId)
            ? input.portfolioId
            : resolveFallbackPortfolioId(safe);
        const nextRecord: HoldingRecord = {
          id: validated.id, symbol: validated.symbol, name: validated.name,
          assetClass: validated.assetClass, subType: validated.subType, currency: validated.currency,
          quantity: validated.quantity, marketValueTry: validated.marketValueTry, costTry: validated.costTry,
          portfolioId,
        };
        void refreshMarketPrices([nextRecord]);
        return { ...prev, isDemoData: false, holdings: [...prev.holdings, nextRecord] };
      });
    },
    [refreshMarketPrices, setUserState],
  );

  const recordTrade = useCallback(
    (input: PortfolioTradeSubmitInput, options?: { clearDemoFirst?: boolean }) => {
      const stamp = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
      const baseState = options?.clearDemoFirst ? clearDemoState(state) : markRealDataState(state);
      const result = applyPortfolioTrade(baseState, input, {
        tradeId: `tr-${stamp}`,
        holdingId: `h-${stamp}`,
      });
      setUserState({ ...result.state, isDemoData: false });
      if (toDecimal(result.holding.quantity).gt(0)) {
        void refreshMarketPrices([result.holding]);
      }
      return result.holding;
    },
    [refreshMarketPrices, setUserState, state],
  );

  const deleteTrade = useCallback(
    (holdingId: string, tradeId: string) => {
      const result = deleteTradeFromHolding(state, holdingId, tradeId);
      setUserState(result.state);
      if (result.holding && toDecimal(result.holding.quantity).gt(0)) {
        void refreshMarketPrices([result.holding]);
      }
    },
    [refreshMarketPrices, setUserState, state],
  );

  const addCashflow = useCallback(
    (input: Omit<CashflowEntryInput, "id">) => {
      const id = `cf-${Date.now().toString(36)}`;
      const v = createCashflowEntry({ ...input, id });
      setUserState((prev) => ({
        ...prev,
        isDemoData: false,
        cashflows: [
          ...prev.cashflows,
          { id: v.id, flowType: v.flowType, category: v.category, amount: v.amount, currency: v.currency, flowDate: v.flowDate, isRecurring: v.isRecurring, note: v.note },
        ],
      }));
    },
    [setUserState],
  );

  const addNetWorthSnapshot = useCallback((snapshot: NetWorthSnapshot): { skipped: boolean } => {
    let wasSkipped = false;
    setState((prev) => {
      const merged = mergeNetWorthSnapshot(prev.netWorthSnapshots, snapshot);
      wasSkipped = merged.skipped;
      if (merged.skipped) {
        return prev;
      }
      markVaultDirty();
      setUserMutationSeq((seq) => seq + 1);
      return {
        ...prev,
        isDemoData: false,
        netWorthSnapshots: merged.snapshots,
      };
    });
    return { skipped: wasSkipped };
  }, []);

  const setVaultVersion = useCallback((nextVersion: number, syncedVaultDeviceId?: string) => {
    if (!Number.isInteger(nextVersion) || nextVersion < 0) {
      return;
    }
    const normalizedVaultId =
      syncedVaultDeviceId && isValidDeviceId(syncedVaultDeviceId)
        ? syncedVaultDeviceId.toLowerCase()
        : undefined;
    setState((prev) => ({
      ...prev,
      vaultVersion: nextVersion,
      ...(normalizedVaultId ? { syncedVaultDeviceId: normalizedVaultId } : {}),
    }));
    markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true });
  }, []);

  const updateFireSettings = useCallback(
    (patch: Partial<StoredAppState["fireSettings"]>) => {
      setUserState((prev) => ({
        ...prev,
        fireSettings: { ...prev.fireSettings, ...patch },
      }));
    },
    [setUserState],
  );

  const resetToDemo = useCallback(() => {
    const fresh = createDefaultState();
    fresh.deviceId = state.deviceId;
    fresh.vaultVersion = state.vaultVersion;
    setUserState(fresh);
    records.dismissUndo();
  }, [records, setUserState, state.deviceId, state.vaultVersion]);

  const clearAllData = useCallback(() => {
    setUserState((prev) => clearDemoState(prev));
    records.dismissUndo();
  }, [records, setUserState]);

  const exitDemoMode = useCallback(() => {
    setUserState((prev) => markRealDataState(prev));
  }, [setUserState]);

  const saveBesBasketTemplate = useCallback((template: BesBasketTemplate) => {
    const clean = sanitizeBesBasketTemplate(template);
    if (!clean) return;
    setUserState((prev) => (
      sameBesBasketTemplate(prev.besBasketTemplate, clean) ? prev : { ...prev, besBasketTemplate: clean }
    ));
  }, [setUserState]);

  useEffect(() => {
    publishBesBasketTemplate(state.besBasketTemplate, saveBesBasketTemplate);
  }, [saveBesBasketTemplate, state.besBasketTemplate]);

  useEffect(() => () => clearBesBasketTemplateBridge(), []);

  const restoreState = useCallback(
    (incoming: Partial<StoredAppState>) => {
      setState((prev) => restoreStoredRecords(prev, incoming));
      markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true });
      records.dismissUndo();
    },
    [records],
  );

  const mergeRemoteVaultState = useCallback(
    (remote: StoredAppState, isLocalDirty = true) => {
      setState((prev) => mergeVaultStatesDeterministically(prev, remote, { isLocalDirty }).state);
      markVaultClean({ syncedAtIso: new Date().toISOString(), clearConflict: true });
      records.dismissUndo();
    },
    [records],
  );

  const derived = derivePortfolioMetrics(state);

  return {
    state,
    isDemoData: isDemoDataActive(state),
    hydrated,
    pricesReady,
    userMutationSeq,
    ...derived,
    marketSyncInfo,
    refreshMarketPrices,
    toggleCurrency,
    addHolding,
    addBulkAssets,
    recordTrade,
    deleteTrade,
    removeHolding: records.deleteHolding,
    deleteHolding: records.deleteHolding,
    updateHolding: records.updateHolding,
    addCashflow,
    removeCashflow: records.deleteCashflow,
    deleteCashflow: records.deleteCashflow,
    updateCashflow: records.updateCashflow,
    ...budgetTr,
    ...besContractsActions,
    ...customPortfolios,
    besExistingPositions: listBesExistingPositions(state.holdings),
    addNetWorthSnapshot,
    updateNetWorthSnapshot: records.updateNetWorthSnapshot,
    deleteNetWorthSnapshot: records.deleteNetWorthSnapshot,
    addQuickEntry: records.addQuickEntry,
    updateQuickEntry: records.updateQuickEntry,
    deleteQuickEntry: records.deleteQuickEntry,
    undoLastDelete: records.undoLastDelete,
    dismissUndo: records.dismissUndo,
    lastUndo: records.lastUndo,
    setVaultVersion,
    updateFireSettings,
    resetToDemo,
    clearAllData,
    exitDemoMode,
    restoreState,
    mergeRemoteVaultState,
    saveBesBasketTemplate,
  };
}
