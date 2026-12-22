// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultPortfolio, DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { writeStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makeRealRaw(
  deviceId: string,
  holdingId: string,
  symbol: string,
  overrides?: Partial<StoredAppState>,
): string {
  const state: StoredAppState = {
    ...createDefaultState(),
    deviceId,
    holdings: [{
      id: holdingId, symbol, name: symbol, assetClass: "BIST", currency: "TRY",
      quantity: "100", marketValueTry: "50000", costTry: "40000", portfolioId: DEFAULT_PORTFOLIO_ID,
    }],
    cashflows: [],
    ...overrides,
  };
  return JSON.stringify(state);
}

function makeLegacyDemoRaw(): string {
  return JSON.stringify({
    version: 1,
    deviceId: "11111111-1111-4111-8111-111111111111",
    vaultVersion: 7,
    isDemoData: true,
    displayCurrency: "USD",
    usdTryRate: "36.00",
    portfolios: [createDefaultPortfolio()],
    holdings: [{
      id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH",
      subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1",
      marketValueTry: "120000", costTry: "120000", portfolioId: DEFAULT_PORTFOLIO_ID,
    }],
    cashflows: [{
      id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "85000",
      currency: "TRY", flowDate: "2026-12-15", isRecurring: true,
    }],
    recurringTemplates: [], customCashflowCategories: [], dividends: [],
    besContracts: [], besPendingContributions: [], termDeposits: [], debts: [],
    includeDebtsInNetWorth: true, netWorthSnapshots: [], quickEntries: [],
    fireSettings: { annualExpense: "500000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
  });
}

describe("KR-DEMO-KALDIR-01-EK3 · Sekmeler arası boş yazma ve benimseme korumaları (H1-H4)", () => {
  const roots: Root[] = [];

  function mountStore(opts?: {
    onDemoMigrated?: () => void;
    onUnadoptedWriteBlocked?: () => void;
  }) {
    let api!: ReturnType<typeof usePortfolioStore>;
    function Harness() {
      api = usePortfolioStore(opts);
      return null;
    }
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    roots.push(root);
    act(() => {
      root.render(React.createElement(Harness));
    });
    return {
      get store() {
        return api;
      },
      unmount: () => act(() => root.unmount()),
    };
  }

  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          usdTryRate: "36.00",
          eurTryRate: "39.00",
          updatedAt: "2026-12-22T12:00:00.000Z",
          prices: {},
        }),
      }),
    );
  });

  afterEach(() => {
    while (roots.length > 0) {
      try {
        act(() => roots.pop()?.unmount());
      } catch {
        /* unmounted */
      }
    }
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("H1: Boş sekme A eylemi ile efekt arasında sekme B gerçek kayıt yazarsa A boş durumunu yazmaz, B'yi benimser ve bildirir", () => {
    const onBlocked = vi.fn();
    const tabA = mountStore({ onUnadoptedWriteBlocked: onBlocked });
    expect(tabA.store.hydrated).toBe(true);
    expect(tabA.store.state.holdings).toEqual([]);

    const tabBRaw = makeRealRaw("22222222-2222-4222-8222-222222222222", "h-b-1", "ASELS.IS");

    act(() => {
      tabA.store.updateFireSettings({ annualExpense: "650000" });
      window.localStorage.setItem(STORAGE_KEY, tabBRaw);
    });

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(tabBRaw);
    expect(tabA.store.state.holdings).toHaveLength(1);
    expect(tabA.store.state.holdings[0]?.id).toBe("h-b-1");
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it("H1 karşı test: Depo değişmemişken kullanıcı son kaydını silebilir ve iptal bildirimi çıkmaz", () => {
    const initialRaw = makeRealRaw("33333333-3333-4333-8333-333333333333", "h-a-only", "THYAO.IS");
    window.localStorage.setItem(STORAGE_KEY, initialRaw);
    const onBlocked = vi.fn();
    const tabA = mountStore({ onUnadoptedWriteBlocked: onBlocked });

    expect(tabA.store.state.holdings).toHaveLength(1);
    act(() => {
      tabA.store.removeHolding("h-a-only");
    });

    expect(tabA.store.state.holdings).toEqual([]);
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    expect(persisted.holdings).toEqual([]);
    expect(onBlocked).not.toHaveBeenCalled();
  });

  it("H2: clearPortfolio sonrası B yeni varlık yazıp A benimseyince geri alma kaydı silinir ve undoLastDelete B'yi değiştirmez", () => {
    const initialRaw = makeRealRaw("44444444-4444-4444-8444-444444444444", "h-a-old", "SISE.IS");
    window.localStorage.setItem(STORAGE_KEY, initialRaw);
    const onBlocked = vi.fn();
    const tabA = mountStore({ onUnadoptedWriteBlocked: onBlocked });

    act(() => {
      tabA.store.clearPortfolio(DEFAULT_PORTFOLIO_ID);
    });
    expect(tabA.store.state.holdings).toEqual([]);
    expect(tabA.store.lastUndo).not.toBeNull();

    const tabBRaw = makeRealRaw("55555555-5555-4555-8555-555555555555", "h-b-new", "KCHOL.IS");
    window.localStorage.setItem(STORAGE_KEY, tabBRaw);

    act(() => {
      tabA.store.updateFireSettings({ annualExpense: "700000" });
    });

    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(tabA.store.state.holdings.map((h) => h.id)).toEqual(["h-b-new"]);
    expect(tabA.store.lastUndo).toBeNull();

    act(() => {
      tabA.store.undoLastDelete();
    });

    expect(tabA.store.state.holdings.map((h) => h.id)).toEqual(["h-b-new"]);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(tabBRaw);
  });

  it("H3: A göçü tamamlayıp kayıtsız durumu yazdıktan sonra B uyuşmazlık alırsa A'nın göç ettiği durumu benimser", () => {
    const demoRaw = makeLegacyDemoRaw();
    const migratedRawByA = JSON.stringify({
      ...createDefaultState(),
      deviceId: "11111111-1111-4111-8111-111111111111",
      vaultVersion: 7,
      displayCurrency: "USD",
      fireSettings: {
        annualExpense: "500000",
        withdrawalRate: "0.04",
        expectedRealReturn: "0.05",
      },
    });
    window.localStorage.setItem(STORAGE_KEY, migratedRawByA);

    const originalGetItem = window.localStorage.getItem.bind(window.localStorage);
    let firstReadReturnedDemo = false;
    vi.spyOn(window.localStorage, "getItem").mockImplementation((key: string) => {
      if (key === STORAGE_KEY && !firstReadReturnedDemo) {
        firstReadReturnedDemo = true;
        return demoRaw;
      }
      return originalGetItem(key);
    });

    const onMigratedB = vi.fn();
    const tabB = mountStore({ onDemoMigrated: onMigratedB });

    expect(firstReadReturnedDemo).toBe(true);
    expect(onMigratedB).not.toHaveBeenCalled();
    expect(originalGetItem(STORAGE_KEY)).toBe(migratedRawByA);
    expect(tabB.store.state.deviceId).toBe("11111111-1111-4111-8111-111111111111");
    expect(tabB.store.state.vaultVersion).toBe(7);
    expect(tabB.store.state.displayCurrency).toBe("USD");
    expect(tabB.store.state.fireSettings.annualExpense).toBe("500000");
  });

  it("H4: writeStoredAppState expectedRaw ile ayrıştırma sırasında depo değişirse setItem çağrılmaz ve blockedConcurrentChange döner", () => {
    const demoRaw = makeLegacyDemoRaw();
    const tabBRaw = makeRealRaw("66666666-6666-4666-8666-666666666666", "h-b-race", "BIMAS.IS");
    let currentValue: string | null = demoRaw;
    let readCount = 0;
    const setItemSpy = vi.fn((_key: string, val: string) => {
      currentValue = val;
    });

    const racingStorage: Storage = {
      get length() {
        return currentValue === null ? 0 : 1;
      },
      clear: () => {
        currentValue = null;
      },
      getItem: (key: string) => {
        if (key !== STORAGE_KEY) return null;
        readCount += 1;
        if (readCount === 1) {
          const snapshot = currentValue;
          // Ayrıştırma/serileştirme sırasında başka sekme depoyu günceller
          currentValue = tabBRaw;
          return snapshot;
        }
        return currentValue;
      },
      key: () => STORAGE_KEY,
      removeItem: () => {
        currentValue = null;
      },
      setItem: setItemSpy,
    };

    const result = writeStoredAppState(createDefaultState(), {
      storage: racingStorage,
      allowEmptyOverwrite: true,
      expectedRaw: demoRaw,
    });

    expect(result.written).toBe(false);
    expect(result.blockedConcurrentChange).toBe(true);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(currentValue).toBe(tabBRaw);
  });

  it("J1: Kota hatasiyla bellekte kalan gelir silinirken B benimsenirse lastUndo null kalir ve B bozulmaz", () => {
    const onBlocked = vi.fn();
    const tabA = mountStore({ onUnadoptedWriteBlocked: onBlocked });
    const quotaSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    act(() => {
      tabA.store.addCashflow({
        flowType: "INCOME", category: "SALARY", amount: "50000", currency: "TRY",
        flowDate: "2026-12-10", isRecurring: false,
      });
    });
    const memCfId = tabA.store.state.cashflows[0]!.id;
    quotaSpy.mockRestore();

    const tabBRaw = makeRealRaw("77777777-7777-4777-8777-777777777777", "h-b-j1", "GARAN.IS");
    window.localStorage.setItem(STORAGE_KEY, tabBRaw);

    act(() => { tabA.store.deleteCashflow(memCfId); });
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(tabA.store.lastUndo).toBeNull();
    expect(tabA.store.state.holdings.map((h) => h.id)).toEqual(["h-b-j1"]);

    act(() => { tabA.store.undoLastDelete(); });
    expect(tabA.store.state.holdings.map((h) => h.id)).toEqual(["h-b-j1"]);
    expect(tabA.store.state.cashflows).toEqual([]);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(tabBRaw);
  });

  it("J1 (deleteTrade & applyCorporateAction): Engellenen islem/sermaye hareketinde lastUndo null kalir ve B korunur", () => {
    const runBlockedTradeCheck = (mode: "deleteTrade" | "corporateAction") => {
      window.localStorage.clear();
      const onBlocked = vi.fn();
      const tabA = mountStore({ onUnadoptedWriteBlocked: onBlocked });
      const quotaSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });
      let holdingId = "";
      act(() => {
        holdingId = tabA.store.recordTrade({
          side: "buy", symbol: "TUPRS.IS", name: "Tupras", assetClass: "BIST",
          currency: "TRY", quantity: "10", unitPrice: "150", tradeDate: "2026-12-10", fxAtTradeDate: "36.00",
        }).id;
      });
      const tradeId = tabA.store.state.holdings[0]!.trades![0]!.id;
      quotaSpy.mockRestore();

      const tabBRaw = makeRealRaw("88888888-8888-4888-8888-888888888888", "h-b-j1t", "AKBNK.IS");
      window.localStorage.setItem(STORAGE_KEY, tabBRaw);

      act(() => {
        if (mode === "corporateAction") {
          tabA.store.applyCorporateAction(holdingId, {
            kind: "split", effectiveDate: "2026-12-15", ratioNumerator: "2", ratioDenominator: "1",
          });
        } else {
          tabA.store.deleteTrade(holdingId, tradeId);
        }
      });
      expect(onBlocked).toHaveBeenCalledTimes(1);
      expect(tabA.store.lastUndo).toBeNull();
      act(() => { tabA.store.undoLastDelete(); });
      expect(tabA.store.state.holdings.map((h) => h.id)).toEqual(["h-b-j1t"]);
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(tabBRaw);
      tabA.unmount();
    };
    runBlockedTradeCheck("corporateAction");
    runBlockedTradeCheck("deleteTrade");
  });

  it("J1 karsi test: Engelsiz silmede geri alma kaydi olusur ve kaydi geri getirir", () => {
    const tabA = mountStore();
    act(() => {
      tabA.store.addCashflow({
        flowType: "INCOME", category: "SALARY", amount: "42000", currency: "TRY",
        flowDate: "2026-12-12", isRecurring: false,
      });
    });
    const cfId = tabA.store.state.cashflows[0]!.id;
    act(() => { tabA.store.deleteCashflow(cfId); });
    expect(tabA.store.state.cashflows).toEqual([]);
    expect(tabA.store.lastUndo).not.toBeNull();
    act(() => { tabA.store.undoLastDelete(); });
    expect(tabA.store.state.cashflows.map((c) => c.id)).toEqual([cfId]);
  });

  it("J2: Bos A ve B'de B FIRE ayarini degistirince A'nin ayari engellenir, B benimsenir ve toggleCurrency B'yi ezmez", () => {
    const onBlocked = vi.fn();
    const tabA = mountStore({ onUnadoptedWriteBlocked: onBlocked });
    const tabBEmptyWithFire = JSON.stringify({
      ...createDefaultState(),
      deviceId: "99999999-9999-4999-8999-999999999999",
      fireSettings: { annualExpense: "777000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    });
    window.localStorage.setItem(STORAGE_KEY, tabBEmptyWithFire);

    act(() => { tabA.store.updateFireSettings({ withdrawalRate: "0.035" }); });
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(tabA.store.state.fireSettings.annualExpense).toBe("777000");

    act(() => { tabA.store.toggleCurrency(); });
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    expect(persisted.fireSettings.annualExpense).toBe("777000");
    expect(persisted.fireSettings.withdrawalRate).toBe("0.04");
  });

  it("J2 karsi test: Bos depoda ilk updateFireSettings ve ilk addCashflow yazilir, iptal bildirimi cikmaz", () => {
    const onBlocked = vi.fn();
    const tabA = mountStore({ onUnadoptedWriteBlocked: onBlocked });
    act(() => { tabA.store.updateFireSettings({ annualExpense: "610000" }); });
    act(() => {
      tabA.store.addCashflow({
        flowType: "INCOME", category: "SALARY", amount: "90000", currency: "TRY",
        flowDate: "2026-12-18", isRecurring: false,
      });
    });
    expect(onBlocked).not.toHaveBeenCalled();
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    expect(persisted.fireSettings.annualExpense).toBe("610000");
    expect(persisted.cashflows).toHaveLength(1);
  });
});
