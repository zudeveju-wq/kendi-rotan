// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("lightweight-charts", () => ({
  AreaSeries: "AreaSeries",
  CandlestickSeries: "CandlestickSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineSeries: "LineSeries",
  createChart: () => ({
    addSeries: () => ({ applyOptions: vi.fn(), setData: vi.fn() }),
    applyOptions: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(),
    subscribeCrosshairMove: vi.fn(),
    timeScale: () => ({
      fitContent: vi.fn(),
      getVisibleLogicalRange: () => null,
      setVisibleLogicalRange: vi.fn(),
    }),
  }),
}));

import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { publishCrossTabMessage } from "@/components/dashboard/crossTabSync";
import {
  TAB_STORAGE_KEY,
  parseWidgetNavigationIntent,
  readSavedTab,
  writeSavedTab,
} from "@/components/dashboard/dashboardTab";
import {
  STORAGE_KEY,
  createDefaultState,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import {
  PRE_RESTORE_BACKUP_STORAGE_KEY,
  readPreRestoreEmergencySnapshot,
  writeStoredAppState,
} from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountEl(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => {
    root.render(element);
  });
  return { host, root };
}

async function flushAsync(ms = 10) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function makeRichUserState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "22222222-2222-4222-8222-222222222222",
    usdTryRate: "38.50",
    portfolios: [
      ...(base.portfolios ?? []),
      { id: "pf-uzun", name: "Uzun Vade", createdAt: "2026-01-10T10:00:00.000Z" },
    ],
    holdings: [
      {
        id: "h-real-asels",
        symbol: "ASELS.IS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "250",
        marketValueTry: "185000.00",
        costTry: "120000.00",
        portfolioId: "pf-uzun",
        updatedAt: "2026-12-01T09:00:00.000Z",
      },
    ],
    cashflows: [
      {
        id: "cf-real-1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "95000.00",
        currency: "TRY",
        flowDate: "2026-12-01",
        isRecurring: true,
        updatedAt: "2026-12-01T09:05:00.000Z",
      },
    ],
    recurringTemplates: [
      {
        id: "tpl-real-1",
        title: "Kira",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        currency: "TRY",
        dayOfMonth: 5,
        startMonth: "2026-01",
        endMonth: null,
        note: "",
        active: true,
        revisions: [{ effectiveFromMonth: "2026-01", amount: "25000.00" }],
      },
    ],
    besContracts: [
      {
        id: "besc-real-1",
        provider: "Anadolu Hayat",
        label: "Ana BES",
        startDate: "2024-01-15",
        funds: [{ symbol: "AH5", weightPercent: "100" }],
        stateContributionMode: "FUND_UNIT",
        stateSymbol: "AGK",
        retirementEligible: false,
        recurringPlan: {
          enabled: true,
          paused: false,
          amountTry: "5000.00",
          dayOfMonth: 15,
          paymentMethod: "BANK_ACCOUNT",
          settlementDays: 2,
          processedMonths: [],
        },
      },
    ],
    netWorthSnapshots: [
      { month: "2026-11", netWorth: "175000.00", currency: "TRY", fingerprint: "2026-11|TRY|175000.00" },
    ],
    quickEntries: [
      {
        id: "qe-real-1",
        holdingId: "h-real-asels",
        kind: "ASSET_BUY",
        amount: "185000.00",
        tradeDate: "2026-11-15",
        quantity: "250",
        unitPrice: "480",
        fxAtTradeDate: "38.50",
        costTry: "120000.00",
        costUsdHistorical: "3116.88",
        updatedAt: "2026-11-15T12:00:00.000Z",
      },
    ],
    deletedRecords: { "holding:h-old-deleted": "2026-11-20T10:00:00.000Z" },
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ rate: "38.50", items: [], quotes: [], prices: [] }), { status: 200 })),
  );
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("Portföy Kalıcılık Zırhı ve Widget Yönlendirmesi", () => {
  it("restoreState tüm veri alanlarını senkron olarak localStorage'a yazar, acil durum yedeği alır ve sayfa yenilendiğinde sıfırlanmaz", async () => {
    const existingReal = makeRichUserState({
      holdings: [
        {
          id: "h-existing-before-restore",
          symbol: "GARAN.IS",
          name: "Garanti BBVA",
          assetClass: "BIST",
          currency: "TRY",
          quantity: "100",
          marketValueTry: "12000.00",
          costTry: "10000.00",
        },
      ],
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(existingReal));

    let storeRef!: ReturnType<typeof usePortfolioStore>;
    function StoreProbe() {
      storeRef = usePortfolioStore();
      return null;
    }

    const firstMount = mountEl(createElement(StoreProbe));
    await flushAsync();
    expect(storeRef.hydrated).toBe(true);
    expect("isDemoData" in storeRef.state).toBe(false);

    // Cross-tab olayinin hemen ardindan bile restoreState skipNextPersistRef tarafindan yutulmamali
    publishCrossTabMessage("STATE_UPDATED");

    const restoredPayload = makeRichUserState();
    act(() => {
      storeRef.restoreState(restoredPayload);
    });

    // 1. Senkron yazim dogrulamasi (yeniden render / effect beklemeden localStorage guncel!)
    const rawImmediately = window.localStorage.getItem(STORAGE_KEY);
    expect(rawImmediately).not.toBeNull();
    const persisted = JSON.parse(rawImmediately!) as StoredAppState;
    expect("isDemoData" in persisted).toBe(false);
    expect(persisted.holdings.map((h) => h.symbol)).toEqual(["ASELS.IS"]);
    expect(persisted.portfolios?.some((p) => p.id === "pf-uzun")).toBe(true);
    expect(persisted.cashflows).toHaveLength(1);
    expect(persisted.recurringTemplates).toHaveLength(1);
    expect(persisted.besContracts).toHaveLength(1);
    expect(persisted.netWorthSnapshots).toHaveLength(1);
    expect(persisted.quickEntries).toHaveLength(1);
    expect(persisted.deletedRecords?.["holding:h-old-deleted"]).toBe("2026-11-20T10:00:00.000Z");

    // 2. Geri yukleme oncesi acil durum anlik kopyasi saklanmis olmali
    expect(window.localStorage.getItem(PRE_RESTORE_BACKUP_STORAGE_KEY)).not.toBeNull();
    const emergency = readPreRestoreEmergencySnapshot();
    expect(emergency).not.toBeNull();
    expect(emergency?.state.holdings[0]?.symbol).toBe("GARAN.IS");

    // 3. Boş varsayılan durum kazara gercek verinin ustune yazilamamali
    const blocked = writeStoredAppState(createDefaultState(), { allowEmptyOverwrite: false });
    expect(blocked.blockedEmptyOverwrite).toBe(true);
    expect(blocked.written).toBe(false);

    // 4. Sayfa yeniden acildiginda (unmount + remount) ve on plana donuldugunde veri korunmali
    act(() => {
      firstMount.root.unmount();
    });
    firstMount.host.remove();
    mounted.pop();

    mountEl(createElement(StoreProbe));
    await flushAsync();
    expect(storeRef.hydrated).toBe(true);
    expect("isDemoData" in storeRef.state).toBe(false);
    expect(storeRef.state.holdings.map((h) => h.symbol)).toEqual(["ASELS.IS"]);
    expect(storeRef.state.besContracts).toHaveLength(1);
    expect(storeRef.state.recurringTemplates).toHaveLength(1);
    expect(storeRef.state.deletedRecords?.["holding:h-old-deleted"]).toBe("2026-11-20T10:00:00.000Z");

    // On plana donus (visibilitychange / pageshow) gercek veriyi bozmamali
    act(() => {
      window.dispatchEvent(new Event("pageshow"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await flushAsync();
    expect("isDemoData" in storeRef.state).toBe(false);
    expect(storeRef.state.holdings[0]?.symbol).toBe("ASELS.IS");
  });

  it("aktif sekme araclar iken ?quick=expense widget açılışında zorunlu olarak ozet sekmesine geçip gider çekmecesini açar, URL'i temizler ve gerçek veriyi korur", async () => {
    const realState = makeRichUserState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(realState));
    writeSavedTab("araclar");
    window.history.replaceState(null, "", "/?quick=expense");

    const { host } = mountEl(createElement(Faz3Dashboard));
    await flushAsync(20);
    await flushAsync(20);

    // Aktif sekme zorunlu olarak ozet olmali ve localStorage'a yazilmali
    expect(readSavedTab()).toBe("ozet");
    expect(host.querySelector('button.kr-nav-item[data-active="true"]')?.textContent?.trim()).toBe("Özet");
    // Gider cekmecesi dogrudan acik olmali
    expect(document.querySelector('[data-testid="cashflow-amount-input"]')).not.toBeNull();
    // Tek seferlik URL parametresi temizlenmis olmali
    expect(window.location.search).toBe("");
    // Gercek kullanici verisi sifirlanmamis olmali
    expect(host.querySelector('[data-testid="demo-data-banner"]')).toBeNull();
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect("isDemoData" in persisted).toBe(false);
    expect(persisted.holdings[0]?.symbol).toBe("ASELS.IS");
  });

  it("aktif sekme portfoy iken ?quick=income ve ?tab=portfoy/?tab=hedef yönlendirmeleri doğrudan hedef ekranı açar ve URL parametrelerini temizler", async () => {
    const realState = makeRichUserState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(realState));
    writeSavedTab("portfoy");
    window.history.replaceState(null, "", "/?quick=income");

    const incomeMount = mountEl(createElement(Faz3Dashboard));
    await flushAsync(20);
    await flushAsync(20);

    expect(readSavedTab()).toBe("ozet");
    expect(incomeMount.host.querySelector('button.kr-nav-item[data-active="true"]')?.textContent?.trim()).toBe("Özet");
    expect(document.querySelector('[data-testid="cashflow-amount-input"]')).not.toBeNull();
    expect(window.location.search).toBe("");

    act(() => {
      incomeMount.root.unmount();
    });
    incomeMount.host.remove();
    mounted.pop();

    // Simdi kayitli sekme araclar iken ?tab=portfoy ile acilis
    writeSavedTab("araclar");
    window.history.replaceState(null, "", "/?tab=portfoy");
    const portfolioMount = mountEl(createElement(Faz3Dashboard));
    await flushAsync(20);
    await flushAsync(20);

    expect(readSavedTab()).toBe("portfoy");
    expect(portfolioMount.host.querySelector('button.kr-nav-item[data-active="true"]')?.textContent?.trim()).toBe("Varlıklarım");
    expect(window.location.search).toBe("");
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect("isDemoData" in saved).toBe(false);
    expect(saved.holdings[0]?.symbol).toBe("ASELS.IS");

    // Ek parser dogrulamalari (?action=... ve ?tab=hedef / ?tab=araclar)
    expect(parseWidgetNavigationIntent("?action=expense")).toMatchObject({ tab: "ozet", sheet: "cashflow" });
    expect(parseWidgetNavigationIntent("?action=income")).toMatchObject({ tab: "ozet", sheet: "cashflow_income" });
    expect(parseWidgetNavigationIntent("?tab=hedef")).toMatchObject({ tab: "fire", sheet: null });
    expect(parseWidgetNavigationIntent("?tab=araclar")).toMatchObject({ tab: "araclar", sheet: null });
    expect(parseWidgetNavigationIntent("?tab=araclar&quick=expense")).toMatchObject({ tab: "ozet", sheet: "cashflow" });
    expect(window.localStorage.getItem(TAB_STORAGE_KEY)).toBe("portfoy");
  });
});
