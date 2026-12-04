import type { CashflowEntryInput, NetWorthSnapshot } from "@/core/finance";
import type { HoldingRecord, QuickEntryRecord } from "./recordTypes";

export type DisplayCurrency = "TRY" | "USD";

export interface StoredAppState {
  version: 1;
  deviceId: string;
  vaultVersion: number;
  syncedVaultDeviceId?: string;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  holdings: HoldingRecord[];
  cashflows: CashflowEntryInput[];
  netWorthSnapshots: NetWorthSnapshot[];
  quickEntries?: QuickEntryRecord[];
  fireSettings: {
    annualExpense: string;
    withdrawalRate: string;
    expectedRealReturn: string;
  };
}

export const STORAGE_KEY = "kendi_rotan_state_v1";
export const SSR_PLACEHOLDER_DEVICE_ID = "00000000-0000-4000-8000-000000000001";

export function createDefaultState(): StoredAppState {
  return {
    version: 1,
    deviceId: SSR_PLACEHOLDER_DEVICE_ID,
    vaultVersion: 0,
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
    netWorthSnapshots: [],
    quickEntries: [],
    fireSettings: {
      annualExpense: "420000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}
