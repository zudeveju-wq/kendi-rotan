// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDashboardDerivedData } from "@/components/dashboard/useDashboardDerivedData";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import type { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import {
  createAssetHolding,
  createCashflowEntry,
} from "@/core/finance";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function mountDerivedHook(store: ReturnType<typeof usePortfolioStore>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let latest!: ReturnType<typeof useDashboardDerivedData>;
  function Harness() {
    latest = useDashboardDerivedData(store);
    return null;
  }
  let root!: Root;
  act(() => {
    root = createRoot(container);
    root.render(React.createElement(Harness));
  });
  return {
    getCurrent: () => latest,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function createSyntheticStore(displayCurrency: "TRY" | "USD"): ReturnType<typeof usePortfolioStore> {
  const usdTryRate = "40.00";
  const baseState = createDefaultState();

  const fundHolding = createAssetHolding({
    id: "h-fund",
    symbol: "AFT",
    name: "Ak Portföy Teknoloji",
    assetClass: "FUND",
    subType: "MENKUL_KIYMET",
    currency: "TRY",
    quantity: "100",
    marketValueTry: "5000.00",
    costTry: "4000.00",
  });

  const usHolding = createAssetHolding({
    id: "h-us",
    symbol: "AAPL",
    name: "Apple Inc.",
    assetClass: "US_EQUITY",
    currency: "USD",
    quantity: "10",
    marketValueTry: "40000.00",
    costTry: "32000.00",
  });

  const besHolding = createAssetHolding({
    id: "h-bes",
    symbol: "BES-ANADOLU",
    name: "Anadolu Hayat BES",
    assetClass: "TL_CASH",
    subType: "BES",
    currency: "TRY",
    quantity: "1",
    marketValueTry: "10000.00",
    costTry: "8000.00",
  });

  const holdingModels = [fundHolding, usHolding, besHolding];
  const cashflowModels = [
    createCashflowEntry({
      id: "cf-inc",
      flowType: "INCOME",
      category: "MAAS",
      amount: "1000.00",
      currency: "TRY",
      flowDate: "2026-12-05",
      note: "Aralik maas",
    }),
    createCashflowEntry({
      id: "cf-exp",
      flowType: "VARIABLE_EXPENSE",
      category: "FATURA",
      amount: "123.45",
      currency: "TRY",
      flowDate: "2026-12-10",
      note: "Aralik gider",
    }),
  ];

  const reconciledHoldings = [
    { ...fundHolding, costUsdHistorical: "100.00" },
    { ...usHolding, costUsdHistorical: "800.00" },
    besHolding,
  ];

  const state: StoredAppState = {
    ...baseState,
    displayCurrency,
    usdTryRate,
    includeDebtsInNetWorth: true,
    holdings: [
      {
        id: "h-fund",
        symbol: "AFT",
        name: "Ak Portföy Teknoloji",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "5000.00",
        costTry: "4000.00",
        costUsdHistorical: "100.00",
        portfolioId: "ana",
      },
      {
        id: "h-us",
        symbol: "AAPL",
        name: "Apple Inc.",
        assetClass: "US_EQUITY",
        currency: "USD",
        quantity: "10",
        marketValueTry: "40000.00",
        costTry: "32000.00",
        costUsdHistorical: "800.00",
        portfolioId: "ana",
      },
      {
        id: "h-bes",
        symbol: "BES-ANADOLU",
        name: "Anadolu Hayat BES",
        assetClass: "TL_CASH",
        subType: "BES",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "10000.00",
        costTry: "8000.00",
        portfolioId: "ana",
        isBesStateContribution: false,
      },
    ],
    cashflows: [
      {
        id: "cf-inc",
        flowType: "INCOME",
        category: "MAAS",
        amount: "1000.00",
        currency: "TRY",
        flowDate: "2026-12-05",
        note: "Aralik maas",
      },
      {
        id: "cf-exp",
        flowType: "VARIABLE_EXPENSE",
        category: "FATURA",
        amount: "123.45",
        currency: "TRY",
        flowDate: "2026-12-10",
        note: "Aralik gider",
      },
    ],
    termDeposits: [
      {
        id: "td-1",
        bankName: "Test Bank",
        principal: "20000.00",
        currency: "TRY",
        annualGrossRate: "45.00",
        withholdingTaxRate: "10.00",
        startDate: "2026-12-17",
        maturityDate: "2027-01-16",
        status: "active",
        updatedAt: "2026-12-17T09:00:00.000Z",
      },
    ],
    fireSettings: {
      annualExpense: "120000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };

  const fireInput = {
    annualExpense: "120000",
    currentPortfolio: "55000.00",
    monthlyContribution: "876.55",
    monthlyIncome: "1000.00",
    withdrawalRate: "0.04",
    expectedRealReturn: "0.05",
  };

  return {
    state,
    hydrated: true,
    pricesReady: true,
    holdingModels,
    reconciledHoldings,
    cashflowModels,
    recurringTemplates: [],
    besSettings: baseState.besSettings,
    netVestedPortfolioTry: "55000.00",
    fireInput,
    marketSyncInfo: {
      loading: false,
      lastUpdatedAt: "2026-12-17T12:00:00.000Z",
      statusMessage: "Guncel",
      eurTryRate: "42.00",
    },
    portfolios: state.portfolios,
    userMutationSeq: 0,
    isDemoData: false,
    toggleCurrency: () => {},
    refreshMarketPrices: async () => {},
    syncDueBesContributions: () => {},
  } as unknown as ReturnType<typeof usePortfolioStore>;
}

describe("KR03-A-01-R3 Taşıma Eşdeğerliği — useDashboardDerivedData", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T12:00:00.000Z"));
    localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            assets: [
              { symbol: "AFT", market: "FUND", currency: "TRY", price: "50.00", changePct: "25.00" },
              { symbol: "AAPL", market: "US", currency: "USD", price: "100.00", changePct: "25.00" },
              { symbol: "USDTRY=X", market: "FX", currency: "TRY", price: "40.00", changePct: "0.00" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("1) TRY modunda net varlık, maliyetler, günlük değişim, FIRE, dağılım ve vadeli mevduat elle hesapla eşleşir", async () => {
    const store = createSyntheticStore("TRY");
    const mounted = mountDerivedHook(store);
    try {
      await vi.waitFor(() => {
        expect(mounted.getCurrent().dailyPerformance.summary?.coveredCount).toBe(2);
      });

      const { financialXRay, allocation, displayNetCashflow, vestedPortfolioTry, dailyPerformance } = mounted.getCurrent();

      expect(vestedPortfolioTry).toBe("55000.00");
      expect(financialXRay.netWorthTry).toBe("75000.00");
      expect(financialXRay.netWorthUsd).toBe("1875.00");
      expect(financialXRay.ownContributionTry).toBe("64000.00");
      expect(financialXRay.marketGrowthTry).toBe("11000.00");
      expect(financialXRay.usdRealReturnPct).toBe("108.33");
      expect(dailyPerformance.summary?.dailyDelta).toBe("9000.00");
      expect(dailyPerformance.summary?.dailyChangePct).toBe("25.00");
      expect(financialXRay.fireProgressPct).toBe("1.83");
      expect(financialXRay.termDepositActiveCount).toBe(1);
      expect(financialXRay.termDepositTotalTry).toBe("20000.00");
      expect(financialXRay.termDepositMaturityNetInterestTry).toBe("665.75");
      expect(displayNetCashflow).toBe("876.55");

      expect(allocation.totalValueTry).toBe("75000.00");
      expect(allocation.items.map((i) => ({ assetClass: i.assetClass, valueTry: i.valueTry, allocationPct: i.allocationPct }))).toEqual([
        { assetClass: "TL_CASH", valueTry: "10000.00", allocationPct: "13.33" },
        { assetClass: "FUND", valueTry: "5000.00", allocationPct: "6.67" },
        { assetClass: "US_EQUITY", valueTry: "40000.00", allocationPct: "53.33" },
        { assetClass: "TERM_DEPOSIT", valueTry: "20000.00", allocationPct: "26.67" },
      ]);
    } finally {
      mounted.unmount();
    }
  });

  it("2) USD görüntüleme para biriminde dönüşüm ve günlük değişim tutarlı kalır", async () => {
    const store = createSyntheticStore("USD");
    const mounted = mountDerivedHook(store);
    try {
      await vi.waitFor(() => {
        expect(mounted.getCurrent().dailyPerformance.summary?.coveredCount).toBe(2);
      });

      const current = mounted.getCurrent();
      expect(current.displayCurrency).toBe("USD");
      expect(current.displayNetCashflow).toBe("21.91");
      expect(current.dailyPerformance.summary?.dailyDelta).toBe("225.00");
      expect(current.financialXRay.netWorthTry).toBe("75000.00");
    } finally {
      mounted.unmount();
    }
  });
});
