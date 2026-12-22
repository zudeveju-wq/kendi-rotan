import {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  calculateBesNetWorthBreakdown,
  createAssetHolding,
  createCashflowEntry,
  createDefaultPortfolio,
  reconcileOpenCost,
  summarizeMonthCashflow,
  toDecimal,
  type AssetHolding,
  type BesContract,
  type BesPendingContribution,
  type CashflowEntry,
  type CashflowEntryInput,
  type CustomPortfolio,
  type DebtRecord,
  type DividendRecordInput,
  type FireProjectionInput,
  type NetWorthSnapshot,
  type RecurringCashflowTemplate,
  type TermDepositRecord,
} from "@/core/finance";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import type { HoldingRecord, QuickEntryRecord } from "./recordTypes";

export type DisplayCurrency = "TRY" | "USD";

export interface BesSettings {
  tenureYears: string;
  isRetired: boolean;
  annualGrossMinimumWage: string;
}

export const DEFAULT_BES_SETTINGS: BesSettings = {
  tenureYears: "4",
  isRetired: false,
  annualGrossMinimumWage: BES_2026_ANNUAL_GROSS_MIN_WAGE,
};

/** Son geçerli BES fon dağılımı. Birim fiyat saklanmaz; açılışta güncel BEFAS fiyatı çekilir. */
export interface BesBasketFundTemplate {
  symbol: string;
  weightPercent: string;
}

export interface BesBasketTemplate {
  funds: BesBasketFundTemplate[];
  includeStateContribution: boolean;
  stateSymbol: string;
}

export interface StoredAppState {
  version: 1;
  deviceId: string;
  vaultVersion: number;
  syncedVaultDeviceId?: string;
  displayCurrency: DisplayCurrency;
  usdTryRate: string;
  portfolios?: CustomPortfolio[];
  holdings: HoldingRecord[];
  cashflows: CashflowEntryInput[];
  customCashflowCategories?: CustomCashflowCategory[];
  recurringTemplates?: RecurringCashflowTemplate[];
  dividends?: DividendRecordInput[];
  besSettings?: BesSettings;
  /** Eski kasalarda alan yoktur; yoksa null kabul edilir. */
  besBasketTemplate?: BesBasketTemplate | null;
  besContracts?: BesContract[];
  besPendingContributions?: BesPendingContribution[];
  termDeposits?: TermDepositRecord[];
  debts?: DebtRecord[];
  includeDebtsInNetWorth?: boolean;
  netWorthSnapshots: NetWorthSnapshot[];
  quickEntries?: QuickEntryRecord[];
  /** Cihazlar arasi senkronizasyonda silinen kayitlarin geri gelmesini onleyen silme kayitlari. */
  deletedRecords?: Record<string, string>;
  fireSettings: {
    annualExpense: string;
    withdrawalRate: string;
    expectedRealReturn: string;
  };
}

/**
 * Yerel saat dilimine gore bugunun tarihini YYYY-MM-DD biciminde dondurur.
 */
export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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

export const STORAGE_KEY = "kendi_rotan_state_v1";
export const SSR_PLACEHOLDER_DEVICE_ID = "00000000-0000-4000-8000-000000000001";

export function createDefaultState(): StoredAppState {
  return {
    version: 1,
    deviceId: SSR_PLACEHOLDER_DEVICE_ID,
    vaultVersion: 0,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    portfolios: [createDefaultPortfolio()],
    holdings: [],
    cashflows: [],
    recurringTemplates: [],
    customCashflowCategories: [],
    dividends: [],
    besSettings: { ...DEFAULT_BES_SETTINGS },
    besBasketTemplate: null,
    besContracts: [],
    besPendingContributions: [],
    termDeposits: [],
    debts: [],
    includeDebtsInNetWorth: true,
    netWorthSnapshots: [],
    quickEntries: [],
    fireSettings: {
      annualExpense: "420000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

export function derivePortfolioMetrics(state: StoredAppState) {
  const reconciledHoldings = state.holdings.map((h) => reconcileOpenCost(h, state.usdTryRate));
  const holdingModels: AssetHolding[] = reconciledHoldings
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

  const activeMonth = getTodayIsoDate().slice(0, 7);
  const activeMonthSummary = summarizeMonthCashflow(cashflowModels, recurringTemplates, activeMonth);
  const monthlySavingsTry = toDecimal(activeMonthSummary.netCashflow);

  const fireInput: FireProjectionInput = {
    annualExpense: state.fireSettings.annualExpense,
    currentPortfolio: netVestedPortfolioTry,
    monthlyContribution: monthlySavingsTry.gt(0) ? monthlySavingsTry.toFixed(2) : "0",
    monthlyIncome: activeMonthSummary.totalIncome,
    withdrawalRate: state.fireSettings.withdrawalRate,
    expectedRealReturn: state.fireSettings.expectedRealReturn,
  };

  return {
    holdingModels,
    reconciledHoldings,
    cashflowModels,
    recurringTemplates,
    besSettings,
    besNetWorth,
    totalPortfolioTry,
    netVestedPortfolioTry,
    fireInput,
  };
}
