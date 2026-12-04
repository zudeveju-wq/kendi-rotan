"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  calculateBesNetWorthBreakdown,
  createAssetHolding,
  createCashflowEntry,
  mergeManualAndRecurringCashflows,
  mergeNetWorthSnapshot,
  toDecimal,
  type AssetHolding,
  type AssetHoldingInput,
  type CashflowEntry,
  type CashflowEntryInput,
  type FireProjectionInput,
  type NetWorthSnapshot,
} from "@/core/finance";
import { createAnonymousSession, isValidDeviceId } from "@/core/finance/anonymousSession";
import {
  convertTryToDisplay,
  createDefaultState,
  DEFAULT_BES_SETTINGS,
  getTodayIsoDate,
  SSR_PLACEHOLDER_DEVICE_ID,
  STORAGE_KEY,
  type BesSettings,
  type DisplayCurrency,
  type StoredAppState,
} from "./portfolioStoreDefaults";
import { normalizeVaultVersion, restoreStoredRecords, sanitizeQuickEntries, sanitizeSnapshots } from "./recordCrud";
import { sanitizeBesSettings, sanitizeDividends, sanitizeRecurringTemplates } from "./recordSanitizers";
import { syncMarketPricesFromApi, type MarketSyncInfo } from "./marketPriceSync";
import { applyPortfolioTrade, deleteTradeFromHolding } from "./recordTrade";
import type { HoldingRecord, PortfolioTradeSubmitInput } from "./recordTypes";
import { useBudgetAndTrActions } from "./useBudgetAndTrActions";
import { useRecordActions } from "./useRecordActions";

export { convertTryToDisplay };
export type { BesSettings, DisplayCurrency, MarketSyncInfo, StoredAppState };

function generateDeviceId(): string {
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

export function usePortfolioStore() {
  const [state, setState] = useState<StoredAppState>(createDefaultState);
  const [hydrated, setHydrated] = useState(false);
  const [marketSyncInfo, setMarketSyncInfo] = useState<MarketSyncInfo>({
    lastUpdatedAt: null,
    updatedCount: 0,
    loading: false,
    statusMessage: "15 dk gecikmeli önbellek",
  });
  const initialSyncTriggeredRef = useRef(false);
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
        const parsed = JSON.parse(raw) as Partial<StoredAppState>;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.holdings) && Array.isArray(parsed.cashflows)) {
          const validId =
            isValidDeviceId(parsed.deviceId) && parsed.deviceId !== SSR_PLACEHOLDER_DEVICE_ID
              ? (parsed.deviceId as string)
              : generateDeviceId();
          setState((prev) => ({
            ...prev,
            ...parsed,
            deviceId: validId,
            vaultVersion: normalizeVaultVersion(parsed.vaultVersion, 0),
            syncedVaultDeviceId: isValidDeviceId(parsed.syncedVaultDeviceId)
              ? (parsed.syncedVaultDeviceId as string).toLowerCase()
              : undefined,
            recurringTemplates: sanitizeRecurringTemplates(parsed.recurringTemplates),
            dividends: sanitizeDividends(parsed.dividends),
            besSettings: sanitizeBesSettings(parsed.besSettings, prev.besSettings),
            netWorthSnapshots: sanitizeSnapshots(parsed.netWorthSnapshots),
            quickEntries: sanitizeQuickEntries(parsed.quickEntries),
          }));
        } else {
          setState((prev) => ({ ...prev, deviceId: generateDeviceId() }));
        }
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
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Depolama kotasi dolduysa sessizce devam et
    }
  }, [hydrated, state]);

  const refreshMarketPrices = useCallback(async (targetHoldings?: HoldingRecord[]) => {
    const sourceHoldings = targetHoldings ?? latestHoldingsRef.current;
    setMarketSyncInfo((prev) => ({
      ...prev,
      loading: true,
      statusMessage: "Güncelleniyor...",
    }));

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
        statusMessage: "Önbellek şu an erişilemiyor",
      }));
    }
  }, []);

  useEffect(() => {
    if (!hydrated || initialSyncTriggeredRef.current) {
      return;
    }
    initialSyncTriggeredRef.current = true;
    void refreshMarketPrices();
  }, [hydrated, refreshMarketPrices]);

  const records = useRecordActions(state, setState);
  const budgetTr = useBudgetAndTrActions(setState);

  const toggleCurrency = useCallback(() => {
    setState((prev) => ({
      ...prev,
      displayCurrency: prev.displayCurrency === "TRY" ? "USD" : "TRY",
    }));
  }, []);

  const addHolding = useCallback(
    (input: Omit<AssetHoldingInput, "id">) => {
      const id = `h-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
      const validated = createAssetHolding({ ...input, id });
      const nextRecord: HoldingRecord = {
        id: validated.id,
        symbol: validated.symbol,
        name: validated.name,
        assetClass: validated.assetClass,
        subType: validated.subType,
        currency: validated.currency,
        quantity: validated.quantity,
        marketValueTry: validated.marketValueTry,
        costTry: validated.costTry,
      };
      setState((prev) => ({
        ...prev,
        holdings: [...prev.holdings, nextRecord],
      }));
      void refreshMarketPrices([nextRecord]);
    },
    [refreshMarketPrices],
  );

  const recordTrade = useCallback(
    (input: PortfolioTradeSubmitInput) => {
      const stamp = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
      const result = applyPortfolioTrade(state, input, {
        tradeId: `tr-${stamp}`,
        holdingId: `h-${stamp}`,
      });
      setState(result.state);
      if (toDecimal(result.holding.quantity).gt(0)) {
        void refreshMarketPrices([result.holding]);
      }
      return result.holding;
    },
    [refreshMarketPrices, state],
  );

  const deleteTrade = useCallback(
    (holdingId: string, tradeId: string) => {
      const result = deleteTradeFromHolding(state, holdingId, tradeId);
      setState(result.state);
      if (result.holding && toDecimal(result.holding.quantity).gt(0)) {
        void refreshMarketPrices([result.holding]);
      }
    },
    [refreshMarketPrices, state],
  );

  const addCashflow = useCallback((input: Omit<CashflowEntryInput, "id">) => {
    const id = `cf-${Date.now().toString(36)}`;
    const validated = createCashflowEntry({ ...input, id });
    setState((prev) => ({
      ...prev,
      cashflows: [
        ...prev.cashflows,
        {
          id: validated.id,
          flowType: validated.flowType,
          category: validated.category,
          amount: validated.amount,
          currency: validated.currency,
          flowDate: validated.flowDate,
          isRecurring: validated.isRecurring,
          note: validated.note,
        },
      ],
    }));
  }, []);

  const addNetWorthSnapshot = useCallback((snapshot: NetWorthSnapshot): { skipped: boolean } => {
    let wasSkipped = false;
    setState((prev) => {
      const merged = mergeNetWorthSnapshot(prev.netWorthSnapshots, snapshot);
      wasSkipped = merged.skipped;
      if (merged.skipped) {
        return prev;
      }
      return {
        ...prev,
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
  }, []);

  const updateFireSettings = useCallback(
    (patch: Partial<StoredAppState["fireSettings"]>) => {
      setState((prev) => ({
        ...prev,
        fireSettings: { ...prev.fireSettings, ...patch },
      }));
    },
    [],
  );

  const resetToDemo = useCallback(() => {
    const fresh = createDefaultState();
    fresh.deviceId = state.deviceId;
    fresh.vaultVersion = state.vaultVersion;
    setState(fresh);
    records.dismissUndo();
  }, [records, state.deviceId, state.vaultVersion]);

  const clearAllData = useCallback(() => {
    setState((prev) => ({
      ...prev,
      holdings: [],
      cashflows: [],
      recurringTemplates: [],
      dividends: [],
      netWorthSnapshots: [],
      quickEntries: [],
    }));
    records.dismissUndo();
  }, [records]);

  const restoreState = useCallback((incoming: Partial<StoredAppState>) => {
    setState((prev) => restoreStoredRecords(prev, incoming));
    records.dismissUndo();
  }, [records]);

  const holdingModels: AssetHolding[] = state.holdings
    .filter((h) => {
      try {
        return toDecimal(h.quantity).gt(0);
      } catch {
        return false;
      }
    })
    .map((h) => createAssetHolding(h));
  const cashflowModels: CashflowEntry[] = state.cashflows.map((c) => createCashflowEntry(c));
  const recurringTemplates = state.recurringTemplates ?? [];
  const besSettings = state.besSettings ?? DEFAULT_BES_SETTINGS;

  const besNetWorth = calculateBesNetWorthBreakdown(
    holdingModels.map((h) => {
      const raw = state.holdings.find((item) => item.id === h.id);
      return { ...h, isBesStateContribution: raw?.isBesStateContribution };
    }),
    { tenureYears: besSettings.tenureYears, isRetired: besSettings.isRetired },
  );

  const totalPortfolioTry = besNetWorth.grossPortfolioTry;
  const netVestedPortfolioTry = besNetWorth.netVestedPortfolioTry;

  const activeMonth =
    cashflowModels.length > 0
      ? cashflowModels.map((c) => c.flowDate.slice(0, 7)).sort().slice(-1)[0]!
      : getTodayIsoDate().slice(0, 7);
  const latestMonthFlows = mergeManualAndRecurringCashflows(
    cashflowModels.filter((c) => c.flowDate.startsWith(activeMonth)),
    recurringTemplates,
    [activeMonth],
  );

  const totalIncomeTry = latestMonthFlows
    .filter((c) => c.flowType === "INCOME")
    .reduce((acc, item) => acc.plus(toDecimal(item.amount)), toDecimal("0"));
  const totalExpenseTry = latestMonthFlows
    .filter((c) => c.flowType !== "INCOME")
    .reduce((acc, item) => acc.plus(toDecimal(item.amount)), toDecimal("0"));
  const monthlySavingsTry = totalIncomeTry.minus(totalExpenseTry);

  const fireInput: FireProjectionInput = {
    annualExpense: state.fireSettings.annualExpense,
    currentPortfolio: netVestedPortfolioTry,
    monthlyContribution: monthlySavingsTry.gt(0) ? monthlySavingsTry.toFixed(2) : "0",
    monthlyIncome: totalIncomeTry.toFixed(2),
    withdrawalRate: state.fireSettings.withdrawalRate,
    expectedRealReturn: state.fireSettings.expectedRealReturn,
  };

  return {
    state,
    holdingModels,
    cashflowModels,
    recurringTemplates,
    besSettings,
    besNetWorth,
    totalPortfolioTry,
    netVestedPortfolioTry,
    fireInput,
    marketSyncInfo,
    refreshMarketPrices,
    toggleCurrency,
    addHolding,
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
    restoreState,
  };
}
