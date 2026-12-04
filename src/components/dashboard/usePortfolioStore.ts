"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createAssetHolding,
  createCashflowEntry,
  toDecimal,
  type AssetHolding,
  type AssetHoldingInput,
  type CashflowEntry,
  type CashflowEntryInput,
  type FireProjectionInput,
} from "@/core/finance";
import { createAnonymousSession, isValidDeviceId } from "@/core/finance/anonymousSession";

export type DisplayCurrency = "TRY" | "USD";

export interface StoredAppState {
  version: 1;
  deviceId: string;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  holdings: AssetHoldingInput[];
  cashflows: CashflowEntryInput[];
  fireSettings: {
    annualExpense: string;
    withdrawalRate: string;
    expectedRealReturn: string;
  };
}

const STORAGE_KEY = "kendi_rotan_state_v1";
const SSR_PLACEHOLDER_DEVICE_ID = "00000000-0000-4000-8000-000000000001";

function createDefaultState(): StoredAppState {
  return {
    version: 1,
    deviceId: SSR_PLACEHOLDER_DEVICE_ID,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    holdings: [
      {
        id: "h-1",
        symbol: "TRY-VADESIZ",
        name: "Vadesiz TL",
        assetClass: "TL_CASH",
        subType: "VADESIZ_MEVDUAT",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "120000",
        costTry: "120000",
      },
      {
        id: "h-2",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "1000",
        marketValueTry: "320000",
        costTry: "250000",
      },
      {
        id: "h-3",
        symbol: "AFT",
        name: "Ak Portföy Yeni Teknolojiler",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        currency: "TRY",
        quantity: "500",
        marketValueTry: "210000",
        costTry: "180000",
      },
      {
        id: "h-4",
        symbol: "VOO",
        name: "Vanguard S&P 500 ETF",
        assetClass: "US_EQUITY",
        currency: "USD",
        quantity: "12",
        marketValueTry: "600000",
        costTry: "510000",
      },
    ],
    cashflows: [
      {
        id: "cf-1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "85000",
        currency: "TRY",
        flowDate: "2026-01-15",
        isRecurring: true,
      },
      {
        id: "cf-2",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "22000",
        currency: "TRY",
        flowDate: "2026-01-05",
        isRecurring: true,
      },
      {
        id: "cf-3",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "13000",
        currency: "TRY",
        flowDate: "2026-01-20",
      },
    ],
    fireSettings: {
      annualExpense: "420000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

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
    const id = `h-${Date.now().toString(36)}`;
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
    setState(fresh);
  }, [state.deviceId]);

  const clearAllData = useCallback(() => {
    setState((prev) => ({
      ...prev,
      holdings: [],
      cashflows: [],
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

    setState((prev) => ({
      version: 1,
      deviceId: isValidDeviceId(incoming.deviceId) ? (incoming.deviceId as string) : prev.deviceId,
      displayCurrency: incoming.displayCurrency === "USD" ? "USD" : "TRY",
      usdTryRate:
        typeof incoming.usdTryRate === "string" && incoming.usdTryRate.length > 0
          ? incoming.usdTryRate
          : prev.usdTryRate,
      holdings: validatedHoldings,
      cashflows: validatedCashflows,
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
    updateFireSettings,
    resetToDemo,
    clearAllData,
    restoreState,
  };
}
