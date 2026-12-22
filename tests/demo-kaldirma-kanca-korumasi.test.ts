// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createBesContract, createDebtRecord, createDefaultPortfolio,
  createTermDepositRecord, DEFAULT_PORTFOLIO_ID,
} from "@/core/finance";
import {
  createDefaultState, STORAGE_KEY, type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { isLocalDataNewerThanBackup } from "@/components/backup/driveSyncFreshness";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function buildRichStateForClearAll(): StoredAppState {
  const customPortfolio = {
    id: "pf-ozel-1",
    name: "Uzun Vade",
    portfolioType: "uzun_vade" as const,
    createdAt: "2026-01-10T10:00:00.000Z",
    updatedAt: "2026-01-10T10:00:00.000Z",
  };
  const termDeposit = createTermDepositRecord({
    id: "td-1",
    bankName: "Test Bank",
    currency: "TRY",
    principal: "100000",
    annualGrossRate: "42",
    withholdingTaxRate: "15",
    startDate: "2026-10-01",
    maturityDate: "2027-01-01",
  });
  const debt = createDebtRecord({
    id: "debt-1",
    title: "Konut Kredisi",
    kind: "installment",
    currency: "TRY",
    remainingAmount: "20000",
    monthlyPayment: "4000",
    totalInstallments: 6,
    remainingInstallments: 5,
  });
  const besContract = createBesContract({
    id: "bes-1",
    provider: "Anadolu Hayat",
    label: "Emeklilik",
    startDate: "2024-01-01",
    funds: [{ symbol: "AET", weightPercent: "100.00" }],
    stateSymbol: "AED",
    recurringPlan: {
      enabled: true,
      paused: false,
      amountTry: "3000.00",
      dayOfMonth: 15,
      paymentMethod: "BANK_ACCOUNT",
      settlementDays: 2,
    },
  });

  return {
    ...createDefaultState(),
    deviceId: "33333333-3333-4333-8333-333333333333",
    portfolios: [createDefaultPortfolio(), customPortfolio],
    customCashflowCategories: [{
      id: "cat-ozel-1",
      name: "Kira Geliri",
      flow: "INCOME",
      color: "oklch(0.60 0.16 292)",
      createdAt: "2026-01-10T10:00:00.000Z",
    }],
    termDeposits: [termDeposit],
    debts: [debt],
    deletedRecords: { "holding:h-silinen-1": "2026-12-20T09:00:00.000Z" },
    holdings: [{
      id: "h-real-1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST",
      currency: "TRY", quantity: "50", marketValueTry: "45000", costTry: "40000",
      portfolioId: DEFAULT_PORTFOLIO_ID,
    }],
    cashflows: [{
      id: "cf-real-1", flowType: "INCOME", category: "SALARY",
      amount: "75000", currency: "TRY", flowDate: "2026-12-01", isRecurring: false,
    }],
    recurringTemplates: [{
      id: "tpl-1", title: "Kira", flowType: "FIXED_EXPENSE", category: "HOUSING",
      currency: "TRY", dayOfMonth: 5, startMonth: "2026-01", endMonth: null,
      note: "", revisions: [{ effectiveFromMonth: "2026-01", amount: "18000.00" }], active: true,
    }],
    dividends: [{ id: "div-1", symbol: "ASELS.IS", payDate: "2026-06-15", grossAmount: "1200", currency: "TRY" }],
    netWorthSnapshots: [{
      month: "2026-12", netWorth: "500000.00", currency: "TRY", fingerprint: "fp-2026-12",
    }],
    quickEntries: [{
      id: "qe-1", holdingId: "h-real-1", kind: "CASH_ADD", amount: "5000",
      tradeDate: "2026-12-10", quantity: "1", unitPrice: "5000", fxAtTradeDate: "36.00",
      costTry: "5000.00", costUsdHistorical: "138.89",
    }],
    besBasketTemplate: {
      funds: [{ symbol: "AET", weightPercent: "100.00" }],
      includeStateContribution: true,
      stateSymbol: "AED",
    },
    besContracts: [besContract],
    besPendingContributions: [{
      id: "bpc-1", contractId: "bes-1", kind: "RECURRING", idempotencyKey: "bes-1:2026-12",
      amountTry: "3000.00", paymentDate: "2026-12-15", expectedSettlementDate: "2026-12-17",
      paymentMethod: "BANK_ACCOUNT", settlementDays: 2, status: "PENDING",
    }],
  };
}

function makeEditedH1Raw(): string {
  return JSON.stringify({
    ...createDefaultState(),
    deviceId: "44444444-4444-4444-8444-444444444444",
    holdings: [{
      id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH",
      subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "42",
      marketValueTry: "42000", costTry: "42000", portfolioId: DEFAULT_PORTFOLIO_ID,
      updatedAt: "2026-12-21T15:00:00.000Z",
    }],
    cashflows: [],
  });
}

describe("KR-DEMO-KALDIR-01-EK1 · E1 kapsam, E2 kanca koruması ve E4 tazelik testleri", () => {
  const roots: Root[] = [];

  function mountStore(opts?: { onDemoMigrated?: () => void; onUnadoptedWriteBlocked?: () => void }) {
    let api!: ReturnType<typeof usePortfolioStore>;
    function Harness() {
      api = usePortfolioStore(opts);
      return null;
    }
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    roots.push(root);
    act(() => { root.render(React.createElement(Harness)); });
    return { get store() { return api; } };
  }

  function mountPreHydrateAction(
    action: (store: ReturnType<typeof usePortfolioStore>) => void,
    opts?: { onUnadoptedWriteBlocked?: () => void },
  ) {
    let api!: ReturnType<typeof usePortfolioStore>;
    let fired = false;
    function PreHydrateHarness() {
      api = usePortfolioStore(opts);
      if (!fired) {
        fired = true;
        action(api);
      }
      return null;
    }
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    roots.push(root);
    act(() => { root.render(React.createElement(PreHydrateHarness)); });
    return { get store() { return api; } };
  }

  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true, usdTryRate: "36.00", eurTryRate: "39.00",
        updatedAt: "2026-12-21T12:00:00.000Z", prices: {},
      }),
    }));
  });

  afterEach(() => {
    while (roots.length > 0) {
      try { act(() => roots.pop()?.unmount()); } catch { /* unmounted */ }
    }
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("E1-a: clearAllData yalnız eski 9 alanı boşaltır; borç, vadeli, özel portföy, özel kategori ve silme kayıtları korunur", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildRichStateForClearAll()));
    const mounted = mountStore();
    act(() => { mounted.store.clearAllData(); });

    const next = mounted.store.state;
    expect(next.holdings).toEqual([]);
    expect(next.cashflows).toEqual([]);
    expect(next.recurringTemplates).toEqual([]);
    expect(next.dividends).toEqual([]);
    expect(next.netWorthSnapshots).toEqual([]);
    expect(next.quickEntries).toEqual([]);
    expect(next.besBasketTemplate).toBeNull();
    expect(next.besContracts).toEqual([]);
    expect(next.besPendingContributions).toEqual([]);

    expect(next.termDeposits).toHaveLength(1);
    expect(next.termDeposits?.[0]?.id).toBe("td-1");
    expect(next.debts).toHaveLength(1);
    expect(next.debts?.[0]?.id).toBe("debt-1");
    expect(next.customCashflowCategories).toHaveLength(1);
    expect(next.customCashflowCategories?.[0]?.id).toBe("cat-ozel-1");
    expect(next.portfolios).toHaveLength(2);
    expect(next.portfolios?.some((p) => p.id === "pf-ozel-1")).toBe(true);
    expect(next.deletedRecords).toEqual({ "holding:h-silinen-1": "2026-12-20T09:00:00.000Z" });

    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    expect(persisted.termDeposits).toHaveLength(1);
    expect(persisted.debts).toHaveLength(1);
    expect(persisted.customCashflowCategories).toHaveLength(1);
    expect(persisted.portfolios).toHaveLength(2);
    expect(persisted.deletedRecords).toEqual({ "holding:h-silinen-1": "2026-12-20T09:00:00.000Z" });
  });

  it("E1-b: Eski isDemoData:true göç (A) durumunda bu 5 alan zaten boş/varsayılan olduğu için temiz boş duruma göçer", () => {
    const legacyDemoRaw = JSON.stringify({
      ...createDefaultState(),
      deviceId: "11111111-1111-4111-8111-111111111111",
      isDemoData: true,
      holdings: [{
        id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH",
        subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1",
        marketValueTry: "120000", costTry: "120000", portfolioId: DEFAULT_PORTFOLIO_ID,
      }],
      cashflows: [{
        id: "cf-1", flowType: "INCOME", category: "SALARY",
        amount: "85000", currency: "TRY", flowDate: "2026-12-15", isRecurring: true,
      }],
    });
    window.localStorage.setItem(STORAGE_KEY, legacyDemoRaw);
    const onDemoMigrated = vi.fn();
    const mounted = mountStore({ onDemoMigrated });

    expect(onDemoMigrated).toHaveBeenCalledTimes(1);
    expect(mounted.store.state.holdings).toEqual([]);
    expect(mounted.store.state.cashflows).toEqual([]);
    expect(mounted.store.state.termDeposits).toEqual([]);
    expect(mounted.store.state.debts).toEqual([]);
    expect(mounted.store.state.customCashflowCategories).toEqual([]);
    expect(mounted.store.state.portfolios).toHaveLength(1);
    expect(mounted.store.state.deletedRecords).toBeUndefined();
  });

  it("E2-a: Depoda gerçek kayıt varken hidrasyon öncesi addCashflow depo baytını değiştirmez, kaydı benimser ve bildirir", () => {
    const realRaw = JSON.stringify({
      ...createDefaultState(),
      deviceId: "55555555-5555-4555-8555-555555555555",
      holdings: [{
        id: "h-real-9", symbol: "THYAO.IS", name: "THY", assetClass: "BIST",
        currency: "TRY", quantity: "100", marketValueTry: "30000", costTry: "25000",
        portfolioId: DEFAULT_PORTFOLIO_ID,
      }],
      cashflows: [],
    });
    window.localStorage.setItem(STORAGE_KEY, realRaw);
    const seqBefore = getExternalAdoptionSeq();
    const onBlocked = vi.fn();

    const mounted = mountPreHydrateAction(
      (store) => {
        store.addCashflow({
          flowType: "INCOME", category: "SALARY", amount: "5000", currency: "TRY", flowDate: "2026-12-21",
        });
      },
      { onUnadoptedWriteBlocked: onBlocked },
    );

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(realRaw);
    expect(mounted.store.state.holdings).toHaveLength(1);
    expect(mounted.store.state.holdings[0]?.id).toBe("h-real-9");
    expect(mounted.store.state.cashflows).toEqual([]);
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(getExternalAdoptionSeq()).toBeGreaterThan(seqBefore);
  });

  it("E2-b: Depoda yalnız düzenlenmiş h-1 varken hidrasyon öncesi addCashflow depo baytını değiştirmez, h-1'i benimser ve bildirir", () => {
    const editedH1Raw = makeEditedH1Raw();
    window.localStorage.setItem(STORAGE_KEY, editedH1Raw);
    const seqBefore = getExternalAdoptionSeq();
    const onBlocked = vi.fn();

    const mounted = mountPreHydrateAction(
      (store) => {
        store.addCashflow({
          flowType: "INCOME", category: "SALARY", amount: "5000", currency: "TRY", flowDate: "2026-12-21",
        });
      },
      { onUnadoptedWriteBlocked: onBlocked },
    );

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(editedH1Raw);
    expect(mounted.store.state.holdings).toHaveLength(1);
    expect(mounted.store.state.holdings[0]?.id).toBe("h-1");
    expect(mounted.store.state.holdings[0]?.quantity).toBe("42");
    expect(mounted.store.state.cashflows).toEqual([]);
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(getExternalAdoptionSeq()).toBeGreaterThan(seqBefore);
  });

  it("E2-c: Hidrasyon sonrası kullanıcı son kaydını silebilir ve depo kayıtsız duruma yazılır", () => {
    window.localStorage.setItem(STORAGE_KEY, makeEditedH1Raw());
    const onBlocked = vi.fn();
    const mounted = mountStore({ onUnadoptedWriteBlocked: onBlocked });

    expect(mounted.store.hydrated).toBe(true);
    expect(mounted.store.state.holdings).toHaveLength(1);
    act(() => { mounted.store.removeHolding("h-1"); });

    expect(mounted.store.state.holdings).toEqual([]);
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    expect(persisted.holdings).toEqual([]);
    expect(onBlocked).not.toHaveBeenCalled();
  });

  it("E2-d: Hidrasyon öncesi persistSynchronously yolu (requireAdoptedExisting) depodaki kaydı korur ve benimser", () => {
    const editedH1Raw = makeEditedH1Raw();
    window.localStorage.setItem(STORAGE_KEY, editedH1Raw);
    const seqBefore = getExternalAdoptionSeq();
    const onBlocked = vi.fn();
    let thrown: unknown = null;

    const mounted = mountPreHydrateAction(
      (store) => {
        try {
          store.addCashflowWithRecurringTemplate(
            { flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "15000", currency: "TRY", flowDate: "2026-12-21" },
            { flowType: "FIXED_EXPENSE", category: "HOUSING", title: "Kira", amount: "15000", currency: "TRY", dayOfMonth: 21, startMonth: "2026-12" },
          );
        } catch (err) {
          thrown = err;
        }
      },
      { onUnadoptedWriteBlocked: onBlocked },
    );

    expect(thrown).toBeInstanceOf(Error);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(editedH1Raw);
    expect(mounted.store.state.holdings).toHaveLength(1);
    expect(mounted.store.state.holdings[0]?.quantity).toBe("42");
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(getExternalAdoptionSeq()).toBeGreaterThan(seqBefore);
  });

  it("E4: isLocalDataNewerThanBackup düzenlenmiş h-1 + eski uzak yedekte true, tamamen boş durumda false döner", () => {
    const baseMeta = {
      dirtyAt: null,
      localUpdatedAt: "2026-12-21T15:00:00.000Z",
      lastAutoSyncAt: null,
      lastKnownRemoteModifiedAt: null,
      sessionNeedsRefresh: false,
    };
    const editedH1State = JSON.parse(makeEditedH1Raw()) as StoredAppState;
    const withEditedH1 = isLocalDataNewerThanBackup({
      backupExportedAt: "2026-12-21T10:00:00.000Z",
      state: editedH1State,
      meta: baseMeta,
    });
    expect(withEditedH1.isLocalNewer).toBe(true);

    const emptyState = createDefaultState();
    const withEmpty = isLocalDataNewerThanBackup({
      backupExportedAt: "2026-12-21T10:00:00.000Z",
      state: emptyState,
      meta: { ...baseMeta, dirtyAt: "2026-12-21T15:00:00.000Z" },
    });
    expect(withEmpty.isLocalNewer).toBe(false);
    expect(withEmpty.localTimestamp).toBeNull();
  });
});
