// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VERSION_STALE_BLOCK_MESSAGE, markVersionChecking, markVersionStale,
  resetVersionSignalForTests, resolveVersionCurrent,
} from "@/components/pwa/versionStaleSignal";
import { isVersionBusy, resetVersionBusyForTests } from "@/components/pwa/versionBusyGuard";
import { createVersionMonitor } from "@/components/pwa/versionMonitor";
import { useDeferredOnCurrentVersion } from "@/components/pwa/useDeferredOnCurrentVersion";
import { createDefaultState, getTodayIsoDate, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveRedirectCallback } from "@/components/backup/useDriveRedirectCallback";
import * as driveBackupFlowHelpers from "@/components/backup/driveBackupFlowHelpers";
import * as driveManualBackupActions from "@/components/backup/driveManualBackupActions";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";
import { RecurringTemplateSheet } from "@/components/fire/RecurringTemplateSheet";
import { createBesContract, createDebtRecord, createRecurringTemplate } from "@/core/finance";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; }, clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null, key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => { map.delete(k); }, setItem: (k, v) => { map.set(k, String(v)); },
  };
}

function setInputVal(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("KR-PWA-SURUM-01-EK2 kabul testleri: F10 (Drive), F05-REV, Yol Envanteri, T03", () => {
  let mounted: { root: Root; host: HTMLDivElement } | null = null;
  const unmount = () => {
    if (!mounted) return;
    act(() => mounted!.root.unmount());
    mounted.host.remove();
    mounted = null;
  };
  const mount = (node: React.ReactElement) => {
    unmount();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted = { root, host };
    act(() => { root.render(node); });
    return host;
  };

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.pushState({}, "", "/");
    resetVersionSignalForTests("build-v1");
    resetVersionBusyForTests();
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  });
  afterEach(() => { unmount(); vi.restoreAllMocks(); });

  it("F10 (a, c, d): Popup yetkilendirmesi beklerken reload yok, bitince bir kez; AUTH_FAILED ve redirecting sayaci 0 birakir", async () => {
    const reload = vi.fn();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: vi.fn(async () => new Response(JSON.stringify({ buildId: "build-v2" }), { status: 200 })),
      now: () => 1_700_000_000_000, localStorage: makeMemoryStorage(), sessionStorage: makeMemoryStorage(),
      reload, hasOpenUi: () => false, isBackupInFlight: () => false, getVisibilityState: () => "hidden",
    });

    const tokenDef = createDeferred<string | null>();
    vi.spyOn(driveBackupFlowHelpers, "resolveDriveAccessToken").mockImplementationOnce(() => tokenDef.promise);
    vi.spyOn(driveBackupFlowHelpers, "validateManualDriveBackupPreflight").mockReturnValue(null);
    vi.spyOn(driveManualBackupActions, "runManualDriveBackupWithToken").mockResolvedValue(undefined);

    let api: ReturnType<typeof useDriveAndFileBackup> | null = null;
    const dummyAutoSync = {
      remoteActionBusy: false, cancelPendingPush: vi.fn(), flushPendingPushNow: vi.fn(),
      triggerSmartPullCheck: vi.fn(), notifyManualSyncComplete: vi.fn(),
    } as never;

    function Harness() {
      api = useDriveAndFileBackup(createDefaultState(), vi.fn(), dummyAutoSync, false);
      return null;
    }

    mount(React.createElement(Harness));
    // (a) Popup beklerken gizlenip eskime -> reload yok
    act(() => { api!.handleDriveBackup(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(true); });
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).not.toHaveBeenCalled();

    // Popup tamamlaninca sayac 0 -> sonraki gorunur geciste 1 kez reload
    await act(async () => { tokenDef.resolve("tok-ok"); await Promise.resolve(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(false); });
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).toHaveBeenCalledTimes(1);

    // (c) AUTH_FAILED hatasinda sayac 0 (temiz mount: submit guard sifir)
    resetVersionSignalForTests("build-v1");
    mount(React.createElement(Harness));
    const errDef = createDeferred<string | null>();
    const errTokenSpy = vi.spyOn(driveBackupFlowHelpers, "resolveDriveAccessToken").mockImplementationOnce(() => errDef.promise);
    act(() => { api!.handleDriveRestore(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(true); expect(errTokenSpy).toHaveBeenCalledTimes(1); });
    await act(async () => {
      errDef.reject(new googleDriveBackup.GoogleDriveError("AUTH_FAILED", "Popup kapandi"));
      await Promise.resolve();
    });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(false); });

    // (d) switch -> redirecting donusu -> sayac sizmaz
    mount(React.createElement(Harness));
    const swDef = createDeferred<{ status: "redirecting" }>();
    vi.spyOn(driveBackupFlowHelpers, "performDriveSwitchAccount").mockImplementationOnce(() => swDef.promise as never);
    act(() => { api!.handleDriveSwitchAccount(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(true); });
    await act(async () => { swDef.resolve({ status: "redirecting" }); await Promise.resolve(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(false); });
  });

  it("F10 (b): Yonlendirme donusunde kod degisimi beklerken reload yok; bitince sonraki gorunur geciste bir kez yeniler", async () => {
    window.history.pushState({}, "", "/?code=cb-code&state=cb-st");
    const reload = vi.fn();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: vi.fn(async () => new Response(JSON.stringify({ buildId: "build-v2" }), { status: 200 })),
      now: () => 1_700_000_000_000, localStorage: makeMemoryStorage(), sessionStorage: makeMemoryStorage(),
      reload, hasOpenUi: () => false, isBackupInFlight: () => false, getVisibilityState: () => "hidden",
    });

    const cbDef = createDeferred<string | null>();
    vi.spyOn(googleDriveBackup, "handleRedirectAuthCallback").mockImplementationOnce(() => cbDef.promise);

    function Harness() {
      useDriveRedirectCallback({
        stateRef: { current: createDefaultState() },
        autoSyncRef: { current: { flushPendingPushNow: vi.fn(), triggerSmartPullCheck: vi.fn() } as never },
        executeDriveBackupWithToken: vi.fn(async () => undefined),
        executeDriveRestoreWithToken: vi.fn(async () => undefined),
        setErrorMsg: vi.fn(), showToast: vi.fn(),
      });
      return null;
    }

    mount(React.createElement(Harness));
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(true); });
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).not.toHaveBeenCalled();

    await act(async () => { cbDef.resolve(null); await Promise.resolve(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(false); });
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("F05-REV: RecurringTemplateSheet revize yolu guncel surumde kapanir; eski sekmede acik kalir, alanlar ve depo korunur", () => {
    const tpl = createRecurringTemplate({
      id: "tpl-1", title: "Kira", flowType: "FIXED_EXPENSE", category: "HOUSING",
      amount: "20000.00", currency: "TRY", dayOfMonth: 5, startMonth: "2026-01",
    });
    const toasts: string[] = [];
    let fb: ReturnType<typeof useDashboardFeedbackActions> | null = null;
    let storeApi: ReturnType<typeof usePortfolioStore> | null = null;

    function StoreHarness() {
      const store = usePortfolioStore();
      storeApi = store;
      fb = useDashboardFeedbackActions(store, (m) => toasts.push(m));
      return null;
    }

    mount(React.createElement(StoreHarness));
    act(() => { storeApi!.addRecurringTemplate({ title: "Kira", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "20000", currency: "TRY", dayOfMonth: 5, startMonth: "2026-01" }); });
    const realTpl = storeApi!.state.recurringTemplates![0]!;

    // 1) Eski sekmede revize -> form acik, alanlar ayni, ret bilgisi var, depo ayni
    markVersionStale("build-v2");
    const onCloseStale = vi.fn();
    const sheetHost = document.createElement("div");
    document.body.appendChild(sheetHost);
    const sheetRoot = createRoot(sheetHost);
    act(() => {
      sheetRoot.render(React.createElement(RecurringTemplateSheet, {
        mode: "revise", template: realTpl, selectedMonth: "2026-12",
        onReviseTemplate: fb!.reviseRecurringTemplate, onClose: onCloseStale,
      }));
    });
    const amtInput = document.body.querySelector<HTMLInputElement>(`[data-testid="recurring-rev-amount-${realTpl.id}"]`)!;
    expect(amtInput).not.toBeNull();
    setInputVal(amtInput, "26000");
    act(() => {
      document.body.querySelector<HTMLFormElement>('[data-testid="recurring-revise-sheet"] form')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onCloseStale).not.toHaveBeenCalled();
    expect(amtInput.value).toBe("26000");
    expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE);
    expect(storeApi!.state.recurringTemplates![0]!.revisions).toHaveLength(1);
    act(() => sheetRoot.unmount()); sheetHost.remove();

    // 2) Guncel surumde revize -> kapanir ve revizyon eklenir
    resetVersionSignalForTests("build-v1");
    const onCloseOk = vi.fn();
    const sheetHost2 = document.createElement("div");
    document.body.appendChild(sheetHost2);
    const sheetRoot2 = createRoot(sheetHost2);
    act(() => {
      sheetRoot2.render(React.createElement(RecurringTemplateSheet, {
        mode: "revise", template: realTpl ?? tpl, selectedMonth: "2026-12",
        onReviseTemplate: fb!.reviseRecurringTemplate, onClose: onCloseOk,
      }));
    });
    const amtInput2 = document.body.querySelector<HTMLInputElement>(`[data-testid="recurring-rev-amount-${realTpl.id}"]`)!;
    setInputVal(amtInput2, "26000");
    act(() => {
      document.body.querySelector<HTMLFormElement>('[data-testid="recurring-revise-sheet"] form')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onCloseOk).toHaveBeenCalledTimes(1);
    expect(storeApi!.state.recurringTemplates![0]!.revisions.some((r) => r.amount === "26000.00")).toBe(true);
    act(() => sheetRoot2.unmount()); sheetHost2.remove();
  });

  it("Yol envanteri: Faz3Dashboard'daki 7 eski dogrudan store.* yolu eski sekmede engellenir ve ret bildirir", () => {
    const toasts: string[] = [];
    let fb: ReturnType<typeof useDashboardFeedbackActions> | null = null;
    let storeApi: ReturnType<typeof usePortfolioStore> | null = null;

    function Harness() {
      const store = usePortfolioStore();
      storeApi = store;
      fb = useDashboardFeedbackActions(store, (m) => toasts.push(m));
      return null;
    }

    mount(React.createElement(Harness));
    // Once guncel surumde bir sablon ve bir silme (undo) hazirla
    act(() => {
      storeApi!.addRecurringTemplate({ title: "Aidat", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "1500", currency: "TRY", dayOfMonth: 1, startMonth: "2026-01" });
    });
    const tplId = storeApi!.state.recurringTemplates![0]!.id;
    const holdingId = storeApi!.state.holdings[0]?.id;
    if (holdingId) {
      act(() => { storeApi!.removeHolding(holdingId); });
    }
    const beforeState = storeApi!.state;
    const beforeUndo = storeApi!.lastUndo;

    markVersionStale("build-v2");
    toasts.length = 0;

    act(() => {
      expect(fb!.addCustomCashflowCategory("Evcil Hayvan", "EXPENSE")).toBeUndefined();
      fb!.updateFireSettings({ annualExpense: "999999" });
      expect(fb!.reviseRecurringTemplate(tplId, "2026-12", "2000")).toBe(false);
      fb!.toggleRecurringTemplate(tplId);
      fb!.resetToDemo();
      fb!.clearAllData();
      fb!.undoLastDelete();
    });

    expect(storeApi!.state.customCashflowCategories ?? []).toEqual(beforeState.customCashflowCategories ?? []);
    expect(storeApi!.state.fireSettings.annualExpense).toBe(beforeState.fireSettings.annualExpense);
    expect(storeApi!.state.recurringTemplates![0]!.active).toBe(beforeState.recurringTemplates![0]!.active);
    expect(storeApi!.lastUndo).toEqual(beforeUndo);
    expect(toasts.filter((m) => m === VERSION_STALE_BLOCK_MESSAGE)).toHaveLength(7);
  });

  it("T03: Gercek depo ile vadesi gelmis BES katkisi ve otomatik borc odemesi checking->0, current->1, tekrar->0, stale->0", () => {
    const todayIso = getTodayIsoDate();
    const todayDay = Math.min(28, Number(todayIso.slice(8, 10)) || 1);
    const dueBes = createBesContract({
      id: "bes-due", provider: "Garanti", label: "Plan", startDate: `${todayIso.slice(0, 7)}-01`,
      funds: [{ symbol: "AET", weightPercent: "100.00" }],
      recurringPlan: { enabled: true, paused: false, amountTry: "3000.00", dayOfMonth: 1, paymentMethod: "BANK_ACCOUNT", settlementDays: 2 },
    });
    const dueDebt = createDebtRecord({
      id: "debt-due", title: "Kredi", kind: "loan", currency: "TRY",
      remainingAmount: "10000.00", monthlyPayment: "2500.00", dueDay: todayDay,
      autoPayEnabled: true, autoPostToCashflow: false, firstDueDate: todayIso,
    });
    const seedState: StoredAppState = {
      ...createDefaultState(), isDemoData: false,
      besContracts: [dueBes], besPendingContributions: [], debts: [dueDebt],
    };

    // 1) checking -> 0 yazma, sonra current -> tam 1 kez (elle hesap: 10000 - 2500 = 7500.00), tekrar render -> 0 ek yazma
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(seedState));
    resetVersionSignalForTests("build-v1", { initialCheckCompleted: false });
    markVersionChecking("build-old");

    let storeRef: ReturnType<typeof usePortfolioStore> | null = null;
    let besSyncCalls = 0;
    function DeferredHarness({ status }: { status: "checking" | "current" | "stale" }) {
      const store = usePortfolioStore();
      storeRef = store;
      useDeferredOnCurrentVersion(store.hydrated, status, () => {
        besSyncCalls += 1;
        store.syncDueBesContributions(todayIso);
      });
      return null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted = { root, host };
    act(() => { root.render(React.createElement(DeferredHarness, { status: "checking" })); });
    expect(besSyncCalls).toBe(0);
    expect(storeRef!.state.besPendingContributions ?? []).toHaveLength(0);
    expect(storeRef!.state.debts![0]!.remainingAmount).toBe("10000.00");

    // current -> tam 1 kez
    act(() => {
      resolveVersionCurrent();
      root.render(React.createElement(DeferredHarness, { status: "current" }));
    });
    expect(besSyncCalls).toBe(1);
    const pendingAfterFirst = storeRef!.state.besPendingContributions ?? [];
    expect(pendingAfterFirst).toHaveLength(1);
    expect(pendingAfterFirst[0]!.amountTry).toBe("3000.00");
    expect(storeRef!.state.debts![0]!.remainingAmount).toBe("7500.00");

    // yeniden boyama ve ikinci current -> tekrar yok
    act(() => { root.render(React.createElement(DeferredHarness, { status: "checking" })); });
    act(() => { root.render(React.createElement(DeferredHarness, { status: "current" })); });
    expect(besSyncCalls).toBe(1);
    expect(storeRef!.state.besPendingContributions).toHaveLength(1);
    expect(storeRef!.state.debts![0]!.remainingAmount).toBe("7500.00");
    unmount();

    // 2) stale -> hic yazilmaz
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(seedState));
    resetVersionSignalForTests("build-v1", { initialCheckCompleted: false });
    markVersionStale("build-v2");
    let staleStore: ReturnType<typeof usePortfolioStore> | null = null;
    function StaleHarness() {
      const store = usePortfolioStore();
      staleStore = store;
      useDeferredOnCurrentVersion(store.hydrated, "stale", () => {
        store.syncDueBesContributions(todayIso);
      });
      return null;
    }
    mount(React.createElement(StaleHarness));
    expect(staleStore!.state.besPendingContributions ?? []).toHaveLength(0);
    expect(staleStore!.state.debts![0]!.remainingAmount).toBe("10000.00");
  });
});
