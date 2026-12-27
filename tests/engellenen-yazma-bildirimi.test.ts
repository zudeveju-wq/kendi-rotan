// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebtRecord, DEFAULT_PORTFOLIO_ID, DEFAULT_PORTFOLIO_NAME } from "@/core/finance";
import { canAutoPushState } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE } from "@/components/dashboard/externalAdoptionSignal";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface CapturedToast {
  message: string;
  tone?: ActionToastTone;
}

const SAMPLE_CASHFLOW = { flowType: "VARIABLE_EXPENSE" as const, category: "FOOD" as const, amount: "250", currency: "TRY" as const, flowDate: "2026-12-22" };
const SAMPLE_RECURRING_CF = { flowType: "FIXED_EXPENSE" as const, category: "HOUSING" as const, amount: "15000", currency: "TRY" as const, flowDate: "2026-12-22" };
const SAMPLE_RECURRING_TPL = { flowType: "FIXED_EXPENSE" as const, category: "HOUSING" as const, title: "Kira", amount: "15000", currency: "TRY" as const, dayOfMonth: 22, startMonth: "2026-12" };
const SAMPLE_HOLDING = { symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST" as const, currency: "TRY" as const, quantity: "10", marketValueTry: "3000", costTry: "2800" };
const SAMPLE_TRADE = { side: "buy" as const, symbol: "GARAN.IS", name: "Garanti", assetClass: "BIST" as const, currency: "TRY" as const, quantity: "20", unitPrice: "120", fxAtTradeDate: "36.00", tradeDate: "2026-12-22" };
const SAMPLE_DEBT = { title: "Kart Taksidi", kind: "installment" as const, currency: "TRY" as const, remainingAmount: "6000", monthlyPayment: "1000", totalInstallments: 6, remainingInstallments: 6 };
const SAMPLE_BULK_ITEMS = [{ symbol: "SISE.IS", name: "Şişecam", assetClass: "BIST" as const, currency: "TRY" as const, quantity: "100", unitPrice: "50", tradeDate: "2026-12-22", portfolioId: DEFAULT_PORTFOLIO_ID, portfolioName: DEFAULT_PORTFOLIO_NAME }];

function makeOtherTabRealState(): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    holdings: [
      {
        id: "h-tab-b-1",
        symbol: "ASELS.IS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "50",
        marketValueTry: "45000",
        costTry: "40000",
        portfolioId: DEFAULT_PORTFOLIO_ID,
      },
    ],
    cashflows: [],
  };
}

function makeDebtAndHoldingState(): StoredAppState {
  const debt = createDebtRecord({
    id: "debt-f2-1",
    title: "Taşıt Kredisi",
    kind: "installment",
    currency: "TRY",
    remainingAmount: "30000",
    monthlyPayment: "5000",
    totalInstallments: 6,
    remainingInstallments: 6,
  });
  return { ...makeOtherTabRealState(), debts: [debt] };
}

describe("KR-DEMO-KALDIR-01-EK2 · Engellenen yazma bildirimi (F1) ve clearAllData Drive işareti (F2)", () => {
  const roots: Root[] = [];

  function mountTab() {
    const toasts: CapturedToast[] = [];
    const showToast = (message: string, tone?: ActionToastTone) => {
      toasts.push({ message, tone });
    };
    let storeApi!: ReturnType<typeof usePortfolioStore>;
    let feedbackApi!: ReturnType<typeof useDashboardFeedbackActions>;

    function Harness() {
      storeApi = usePortfolioStore({
        onUnadoptedWriteBlocked: () => showToast(EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, "info"),
      });
      feedbackApi = useDashboardFeedbackActions(storeApi, showToast);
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
      get store() { return storeApi; },
      get feedback() { return feedbackApi; },
      toasts,
      clearToasts: () => { toasts.length = 0; },
    };
  }

  beforeEach(() => {
    window.localStorage.clear();
    clearDriveSyncTracking();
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
        act(() => { roots.pop()?.unmount(); });
      } catch {
        // Zaten kaldırılmış
      }
    }
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("F1: Yazma engellendiğinde addCashflow, addCashflowWithRecurringTemplate, addHolding, recordTrade ve addDebt yalnız iptal tostu gösterir", () => {
    const expected = [{ message: EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, tone: "info" }];
    const cases: Array<{ name: string; run: (fb: ReturnType<typeof useDashboardFeedbackActions>) => void }> = [
      { name: "addCashflow", run: (fb) => { fb.addCashflow(SAMPLE_CASHFLOW); } },
      { name: "addCashflowWithRecurringTemplate", run: (fb) => { fb.addCashflowWithRecurringTemplate(SAMPLE_RECURRING_CF, SAMPLE_RECURRING_TPL); } },
      { name: "addHolding", run: (fb) => { fb.addHolding(SAMPLE_HOLDING); } },
      { name: "recordTrade", run: (fb) => { fb.recordTrade(SAMPLE_TRADE); } },
      { name: "addDebt", run: (fb) => { fb.addDebt(SAMPLE_DEBT); } },
    ];

    for (const testCase of cases) {
      window.localStorage.clear();
      const tabA = mountTab();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeOtherTabRealState()));
      act(() => { testCase.run(tabA.feedback); });
      expect(tabA.toasts, testCase.name).toEqual(expected);
      expect(tabA.store.state.holdings.map((h) => h.id), testCase.name).toEqual(["h-tab-b-1"]);
    }
  });

  it("F1: Yazma engellendiğinde addBulkAssets 'rejected' döner, onCommitted 0, onCancelled 1 çağrılır ve yalnız iptal tostu görünür", () => {
    const tabA = mountTab();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeOtherTabRealState()));
    const onCommitted = vi.fn();
    const onCancelled = vi.fn();
    let status: string | undefined;

    act(() => {
      status = tabA.feedback.addBulkAssets(SAMPLE_BULK_ITEMS, { onCommitted, onCancelled });
    });

    expect(status).toBe("rejected");
    expect(onCommitted).toHaveBeenCalledTimes(0);
    expect(onCancelled).toHaveBeenCalledTimes(1);
    expect(tabA.toasts).toEqual([{ message: EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, tone: "info" }]);
    expect(tabA.store.state.holdings.map((h) => h.id)).toEqual(["h-tab-b-1"]);
  });

  it("F1 karşı test: Engel yokken aynı eylemler tek success tostu verir ve addBulkAssets 'written' döner", () => {
    const tab = mountTab();
    const singleChecks: Array<{ run: () => void; message: string }> = [
      { run: () => tab.feedback.addCashflow(SAMPLE_CASHFLOW), message: "Gider kaydı eklendi." },
      { run: () => tab.feedback.addCashflowWithRecurringTemplate(SAMPLE_RECURRING_CF, SAMPLE_RECURRING_TPL), message: "Düzenli gider kaydı ve şablonu eklendi." },
      { run: () => tab.feedback.addHolding(SAMPLE_HOLDING), message: "THYAO.IS portföye eklendi." },
      { run: () => tab.feedback.recordTrade(SAMPLE_TRADE), message: "GARAN.IS alış işlemi kaydedildi." },
      { run: () => tab.feedback.addDebt(SAMPLE_DEBT), message: "Borç / taksit kaydedildi." },
    ];

    for (const check of singleChecks) {
      act(() => { check.run(); });
      expect(tab.toasts).toEqual([{ message: check.message, tone: "success" }]);
      tab.clearToasts();
    }

    const onCommitted = vi.fn();
    const onCancelled = vi.fn();
    let status: string | undefined;
    act(() => {
      status = tab.feedback.addBulkAssets(SAMPLE_BULK_ITEMS, { onCommitted, onCancelled });
    });
    expect(status).toBe("written");
    expect(onCommitted).toHaveBeenCalledTimes(1);
    expect(onCancelled).toHaveBeenCalledTimes(0);
    expect(tab.toasts).toHaveLength(1);
    expect(tab.toasts[0]?.tone).toBe("success");
  });

  it("F2: clearAllData borcu da siler; silme kaydı kalsa bile gönderim işareti (dirtyAt, pendingChangeSeq, userMutationSeq) oluşmaz (27.12 kararı)", () => {
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...makeDebtAndHoldingState(),
      deletedRecords: { "holding:h-silinen": "2026-12-20T09:00:00.000Z" },
    }));
    const tab = mountTab();
    const metaBefore = readDriveSyncMeta();
    const seqBefore = tab.store.userMutationSeq;

    act(() => { tab.store.clearAllData(); });

    const metaAfter = readDriveSyncMeta();
    expect(tab.store.state.holdings).toEqual([]);
    expect(tab.store.state.debts).toEqual([]);
    expect(Object.keys(tab.store.state.deletedRecords ?? {})).toEqual(["holding:h-silinen"]);
    expect(metaAfter.dirtyAt).toBeNull();
    expect(metaAfter.pendingChangeSeq).toBe(metaBefore.pendingChangeSeq ?? 0);
    expect(metaAfter.syncSessionEpoch).toBe((metaBefore.syncSessionEpoch ?? 0) + 1);
    expect(tab.store.userMutationSeq).toBe(seqBefore);
  });

  it("F2: clearAllData sonrası hiç kayıt kalmıyorsa dirtyAt null kalır ve boş durum buluta gönderilmez", () => {
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeOtherTabRealState()));
    const tab = mountTab();
    const metaBefore = readDriveSyncMeta();
    const seqBefore = tab.store.userMutationSeq;

    act(() => { tab.store.clearAllData(); });

    const metaAfter = readDriveSyncMeta();
    expect(tab.store.state.holdings).toEqual([]);
    expect(metaAfter.dirtyAt).toBeNull();
    expect(metaAfter.pendingChangeSeq).toBe(metaBefore.pendingChangeSeq ?? 0);
    expect(metaAfter.syncSessionEpoch).toBe((metaBefore.syncSessionEpoch ?? 0) + 1);
    expect(tab.store.userMutationSeq).toBe(seqBefore);
    expect(canAutoPushState(tab.store.state)).toBe(false);
  });
});
