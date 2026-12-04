"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createAssetHolding,
  createCashflowEntry,
  createNetWorthSnapshot,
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
  createDefaultState,
  SSR_PLACEHOLDER_DEVICE_ID,
  STORAGE_KEY,
  type DisplayCurrency,
  type StoredAppState,
} from "./portfolioStoreDefaults";

export type { DisplayCurrency, StoredAppState };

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

function sanitizeSnapshots(raw: unknown): NetWorthSnapshot[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  let acc: NetWorthSnapshot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Partial<NetWorthSnapshot>;
    if (typeof rec.month !== "string" || typeof rec.netWorth !== "string") {
      continue;
    }
    try {
      const valid = createNetWorthSnapshot(rec.month, rec.netWorth, rec.currency ?? "TRY");
      acc = mergeNetWorthSnapshot(acc, valid).snapshots;
    } catch {
      // Gecersiz snapshot kaydi atlanir
    }
  }
  return acc;
}

function normalizeVaultVersion(raw: unknown, fallback = 0): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) {
    return raw;
  }
  return fallback;
}

export function convertTryToDisplay(
  amountTry: string,
  displayCurrency: DisplayCurrency,
  usdTryRate: string,
): string {
  const tryDec = toDecimal(amountTry);
  if (displayCurrency === "TRY") {
    return tryDec.toFixed(2);
  }
  const rateDec = toDecimal(usdTryRate);
  if (rateDec.lte(0)) {
    return tryDec.toFixed(2);
  }
  return tryDec.div(rateDec).toFixed(2);
}

export function usePortfolioStore() {
  const [state, setState] = useState<StoredAppState>(createDefaultState);
  const [hydrated, setHydrated] = useState(false);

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
            netWorthSnapshots: sanitizeSnapshots(parsed.netWorthSnapshots),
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

  const toggleCurrency = useCallback(() => {
    setState((prev) => ({
      ...prev,
      displayCurrency: prev.displayCurrency === "TRY" ? "USD" : "TRY",
    }));
  }, []);

  const addHolding = useCallback((input: Omit<AssetHoldingInput, "id">) => {
    const id = `h-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
    const validated = createAssetHolding({ ...input, id });
    setState((prev) => ({
      ...prev,
      holdings: [
        ...prev.holdings,
        {
          id: validated.id,
          symbol: validated.symbol,
          name: validated.name,
          assetClass: validated.assetClass,
          subType: validated.subType,
          currency: validated.currency,
          quantity: validated.quantity,
          marketValueTry: validated.marketValueTry,
          costTry: validated.costTry,
        },
      ],
    }));
  }, []);

  const removeHolding = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      holdings: prev.holdings.filter((item) => item.id !== id),
    }));
  }, []);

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

  const removeCashflow = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      cashflows: prev.cashflows.filter((item) => item.id !== id),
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

  const setVaultVersion = useCallback((nextVersion: number) => {
    if (!Number.isInteger(nextVersion) || nextVersion < 0) {
      return;
    }
    setState((prev) => ({
      ...prev,
      vaultVersion: nextVersion,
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
  }, [state.deviceId, state.vaultVersion]);

  const clearAllData = useCallback(() => {
    setState((prev) => ({
      ...prev,
      holdings: [],
      cashflows: [],
      netWorthSnapshots: [],
    }));
  }, []);

  const restoreState = useCallback((incoming: Partial<StoredAppState>) => {
    const rawHoldings = Array.isArray(incoming.holdings) ? incoming.holdings : [];
    const rawCashflows = Array.isArray(incoming.cashflows) ? incoming.cashflows : [];

    const validatedHoldings: AssetHoldingInput[] = rawHoldings.map((item) => {
      const model = createAssetHolding(item);
      return {
        id: model.id,
        symbol: model.symbol,
        name: model.name,
        assetClass: model.assetClass,
        subType: model.subType,
        currency: model.currency,
        quantity: model.quantity,
        marketValueTry: model.marketValueTry,
        costTry: model.costTry,
      };
    });

    const validatedCashflows: CashflowEntryInput[] = rawCashflows.map((item) => {
      const model = createCashflowEntry(item);
      return {
        id: model.id,
        flowType: model.flowType,
        category: model.category,
        amount: model.amount,
        currency: model.currency,
        flowDate: model.flowDate,
        isRecurring: model.isRecurring,
        note: model.note,
      };
    });

    const validatedSnapshots = sanitizeSnapshots(incoming.netWorthSnapshots);

    setState((prev) => ({
      version: 1,
      deviceId: isValidDeviceId(incoming.deviceId) ? (incoming.deviceId as string) : prev.deviceId,
      vaultVersion: normalizeVaultVersion(incoming.vaultVersion, prev.vaultVersion),
      displayCurrency: incoming.displayCurrency === "USD" ? "USD" : "TRY",
      usdTryRate:
        typeof incoming.usdTryRate === "string" && incoming.usdTryRate.length > 0
          ? incoming.usdTryRate
          : prev.usdTryRate,
      holdings: validatedHoldings,
      cashflows: validatedCashflows,
      netWorthSnapshots: validatedSnapshots,
      fireSettings: {
        annualExpense: incoming.fireSettings?.annualExpense ?? prev.fireSettings.annualExpense,
        withdrawalRate: incoming.fireSettings?.withdrawalRate ?? prev.fireSettings.withdrawalRate,
        expectedRealReturn:
          incoming.fireSettings?.expectedRealReturn ?? prev.fireSettings.expectedRealReturn,
      },
    }));
  }, []);

  const holdingModels: AssetHolding[] = state.holdings.map((h) => createAssetHolding(h));
  const cashflowModels: CashflowEntry[] = state.cashflows.map((c) => createCashflowEntry(c));

  const totalPortfolioTry = holdingModels
    .reduce((acc, item) => acc.plus(toDecimal(item.marketValueTry)), toDecimal("0"))
    .toFixed(2);

  const totalIncomeTry = cashflowModels
    .filter((c) => c.flowType === "INCOME")
    .reduce((acc, item) => acc.plus(toDecimal(item.amount)), toDecimal("0"));
  const totalExpenseTry = cashflowModels
    .filter((c) => c.flowType !== "INCOME")
    .reduce((acc, item) => acc.plus(toDecimal(item.amount)), toDecimal("0"));
  const monthlySavingsTry = totalIncomeTry.minus(totalExpenseTry);

  const fireInput: FireProjectionInput = {
    annualExpense: state.fireSettings.annualExpense,
    currentPortfolio: totalPortfolioTry,
    monthlyContribution: monthlySavingsTry.gt(0) ? monthlySavingsTry.toFixed(2) : "0",
    monthlyIncome: totalIncomeTry.toFixed(2),
    withdrawalRate: state.fireSettings.withdrawalRate,
    expectedRealReturn: state.fireSettings.expectedRealReturn,
  };

  return {
    state,
    holdingModels,
    cashflowModels,
    totalPortfolioTry,
    fireInput,
    toggleCurrency,
    addHolding,
    removeHolding,
    addCashflow,
    removeCashflow,
    addNetWorthSnapshot,
    setVaultVersion,
    updateFireSettings,
    resetToDemo,
    clearAllData,
    restoreState,
  };
}
