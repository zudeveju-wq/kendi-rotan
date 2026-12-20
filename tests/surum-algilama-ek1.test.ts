// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LATEST_BUILD_STORAGE_KEY, VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate,
  markVersionChecking, markVersionStale, resetVersionSignalForTests, resolveVersionCurrent,
} from "@/components/pwa/versionStaleSignal";
import { createVersionMonitor } from "@/components/pwa/versionMonitor";
import { VersionUpdateBanner } from "@/components/pwa/VersionUpdateBanner";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { useDemoConfirmGuard } from "@/components/dashboard/useDemoConfirmGuard";
import { useTradeActions } from "@/components/dashboard/useTradeActions";
import { useDriveRedirectCallback } from "@/components/backup/useDriveRedirectCallback";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import { TradeEntrySingleForm } from "@/components/portfolio/TradeEntrySingleForm";
import { RecurringTemplateSheet } from "@/components/fire/RecurringTemplateSheet";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { uploadBackupToDrive } from "@/lib/backup/googleDriveBackup";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";
import { OAUTH_STATE_STORAGE_KEY } from "@/lib/backup/googleDriveRedirect";
import { savePendingDriveIntent } from "@/components/backup/backupUiHelpers";
import * as backupEnvelope from "@/lib/backup/backupEnvelope";
import * as historicalFxClient from "@/components/dashboard/historicalFxClient";
import { guardFeedbackActions } from "@/components/dashboard/feedbackVersionGuard";
import { beginVersionBusy, endVersionBusy, resetVersionBusyForTests } from "@/components/pwa/versionBusyGuard";
import { useDeferredOnCurrentVersion } from "@/components/pwa/useDeferredOnCurrentVersion";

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

describe("KR-PWA-SURUM-01-EK1 kabul testleri (F01-F05, CSV-1, BES-1, BM-1, FX-1, PRE-1)", () => {
  let mounted: { root: Root; host: HTMLDivElement } | null = null;
  const unmountCurrent = () => { if (!mounted) return; act(() => mounted!.root.unmount()); mounted.host.remove(); mounted = null; };
  function mount(node: React.ReactElement) {
    const host = document.createElement("div"); document.body.appendChild(host);
    const root = createRoot(host); mounted = { root, host };
    act(() => { root.render(node); }); return host;
  }
  const setVal = (el: HTMLInputElement | HTMLTextAreaElement, val: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    act(() => { Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); });
  };
  beforeEach(() => {
    window.localStorage.clear(); window.sessionStorage.clear();
    resetVersionSignalForTests("build-v1"); resetVersionBusyForTests(); vi.restoreAllMocks();
  });
  afterEach(() => { unmountCurrent(); vi.restoreAllMocks(); });

  it("F01: uploadBackupToDrive icinde dogrulama await'inde eskiyen sekme POST fetch atmaz", async () => {
    const env = await createBackupEnvelope({ ...createDefaultState(), isDemoData: false });
    const origValidate = backupEnvelope.parseAndValidateBackupEnvelope;
    vi.spyOn(backupEnvelope, "parseAndValidateBackupEnvelope").mockImplementation(async (raw) => {
      const res = await origValidate(raw);
      markVersionStale("build-v2");
      return res;
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ files: [] }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    await expect(uploadBackupToDrive("tok-1", env)).rejects.toThrow(VERSION_STALE_BLOCK_MESSAGE);
    const postCalls = fetchSpy.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");
    expect(postCalls).toHaveLength(0);
  });

  it("F02/T01: OAuth donusunde eski sekme PKCE ve URL korur; guncel surumle yeniden montajda bir kez isler", async () => {
    window.history.pushState({}, "", "/?code=oauth-code&state=st-1");
    const pkceBefore = JSON.stringify({ state: "st-1", codeVerifier: "v1", redirectUri: "http://localhost/ayarlar", createdAt: Date.now() });
    window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, pkceBefore);
    savePendingDriveIntent("backup");
    markVersionStale("build-v2");
    const callbackSpy = vi.spyOn(googleDriveBackup, "handleRedirectAuthCallback").mockResolvedValue("tok-1");
    const backupSpy = vi.fn(async () => undefined);
    const toasts: string[] = [];
    function Harness() {
      useDriveRedirectCallback({
        stateRef: { current: createDefaultState() },
        autoSyncRef: { current: { flushPendingPushNow: vi.fn(), triggerSmartPullCheck: vi.fn() } as never },
        executeDriveBackupWithToken: backupSpy, executeDriveRestoreWithToken: vi.fn(),
        setErrorMsg: vi.fn(), showToast: (m) => toasts.push(m),
      });
      return null;
    }
    mount(React.createElement(Harness));
    await vi.waitFor(() => { expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE); });
    expect(callbackSpy).not.toHaveBeenCalled();
    expect(backupSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?code=oauth-code&state=st-1");
    expect(window.sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY)).toBe(pkceBefore);
    act(() => mounted!.root.unmount()); mounted!.host.remove(); mounted = null;

    resetVersionSignalForTests("build-v2");
    mount(React.createElement(Harness));
    await vi.waitFor(() => { expect(backupSpy).toHaveBeenCalledTimes(1); });
    expect(callbackSpy).toHaveBeenCalledTimes(1);
  });

  it("F03: React disi mesguliyet sayaci aktifken otomatik yenileme olmaz; bitince sonraki gorunur geciste yeniler", async () => {
    const localStore = makeMemoryStorage();
    const sessionStore = makeMemoryStorage();
    const reload = vi.fn();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1", fetchFn: vi.fn(async () => new Response(JSON.stringify({ buildId: "build-v2" }), { status: 200 })),
      now: () => 1_700_000_000_000, localStorage: localStore, sessionStorage: sessionStore,
      reload, hasOpenUi: () => false, isBackupInFlight: () => false, getVisibilityState: () => "hidden",
    });

    beginVersionBusy();
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).not.toHaveBeenCalled();

    endVersionBusy();
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("F04: Demo onayi (cleanStart & keepDemo) eskimeden sonra islemi atlar, basari toasti cikmaz", () => {
    const toasts: Array<{ msg: string; tone?: string }> = [];
    const commitSpy = vi.fn();
    let api: ReturnType<typeof useDemoConfirmGuard> | null = null;

    function Harness() {
      api = useDemoConfirmGuard({
        externalAdoptSeq: 0, isDemoDataNow: () => true,
        clearDemoData: vi.fn(), exitDemoMode: vi.fn(),
        showToast: (msg, tone) => toasts.push({ msg, tone }),
      });
      return null;
    }

    mount(React.createElement(Harness));
    act(() => { api!.setPendingDemoCommit(() => commitSpy); });
    markVersionStale("build-v2");
    act(() => { api!.confirmCleanStart(); });
    expect(commitSpy).not.toHaveBeenCalled();
    expect(toasts.some((t) => t.msg === VERSION_STALE_BLOCK_MESSAGE)).toBe(true);

    toasts.length = 0;
    act(() => { api!.setPendingDemoCommit(() => commitSpy); });
    act(() => { api!.confirmKeepDemo(); });
    expect(commitSpy).not.toHaveBeenCalled();
    expect(toasts.some((t) => t.msg === VERSION_STALE_BLOCK_MESSAGE)).toBe(true);
  });

  it("F05: CashflowEditSheet, TradeEntrySingleForm ve RecurringTemplateSheet eski sekmede kapanmaz", () => {
    markVersionStale("build-v2");
    const toasts: string[] = [];
    const guarded = guardFeedbackActions(
      {
        saveCashflow: vi.fn(),
        submitTrade: vi.fn(),
        addTemplate: vi.fn(),
      },
      (m) => toasts.push(m),
    );

    const onClose1 = vi.fn();
    mount(React.createElement(CashflowEditSheet, {
      entry: { id: "cf-1", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "100.00", currency: "TRY", flowDate: "2026-12-20", isRecurring: false, note: "Kahve" },
      onSave: guarded.saveCashflow, onClose: onClose1,
    }));
    act(() => { document.body.querySelector<HTMLFormElement>("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(onClose1).not.toHaveBeenCalled();
    expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE);
    unmountCurrent();

    const onClose2 = vi.fn();
    mount(React.createElement(RecurringTemplateSheet, { mode: "create", selectedMonth: "2026-12", onAddTemplate: guarded.addTemplate, onClose: onClose2 }));
    const titleEl = document.body.querySelector<HTMLInputElement>('[data-testid="recurring-title-input"]');
    const amountEl = document.body.querySelector<HTMLInputElement>('[data-testid="recurring-amount-input"]');
    expect(titleEl).not.toBeNull(); expect(amountEl).not.toBeNull();
    setVal(titleEl!, "Kira"); setVal(amountEl!, "5000");
    act(() => { document.body.querySelector<HTMLFormElement>("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(onClose2).not.toHaveBeenCalled();
    unmountCurrent();

    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const fillTrade = (host: HTMLElement) => {
      const sym = host.querySelector<HTMLInputElement>('input[placeholder*="THYAO.IS"]');
      const qty = host.querySelector<HTMLInputElement>('[data-testid="trade-entry-qty"]');
      const prc = host.querySelector<HTMLInputElement>('[data-testid="trade-entry-price"]');
      expect(sym).not.toBeNull(); expect(qty).not.toBeNull(); expect(prc).not.toBeNull();
      setVal(sym!, "THYAO.IS"); setVal(qty!, "10"); setVal(prc!, "100");
      return { sym: sym!, qty: qty!, prc: prc! };
    };
    resetVersionSignalForTests("build-v1");
    const onCloseOk = vi.fn();
    const hOk = mount(React.createElement(TradeEntrySingleForm, {
      holdings: [], usdTryRate: "36.00", portfolios: [{ id: "portfolio-default", name: "Genel Portföy", portfolioType: "genel" }],
      defaultPortfolioId: "portfolio-default", onSubmitTrade: guarded.submitTrade, onClose: onCloseOk,
    }));
    fillTrade(hOk);
    act(() => { hOk.querySelector<HTMLFormElement>("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(onCloseOk).toHaveBeenCalledTimes(1);
    unmountCurrent();

    markVersionStale("build-v2"); toasts.length = 0;
    const onClose3 = vi.fn();
    const h3 = mount(React.createElement(TradeEntrySingleForm, {
      holdings: [], usdTryRate: "36.00", portfolios: [{ id: "portfolio-default", name: "Genel Portföy", portfolioType: "genel" }],
      defaultPortfolioId: "portfolio-default", onSubmitTrade: guarded.submitTrade, onClose: onClose3,
    }));
    const fields = fillTrade(h3);
    act(() => { h3.querySelector<HTMLFormElement>("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(onClose3).not.toHaveBeenCalled();
    expect(fields.sym.value).toBe("THYAO.IS"); expect(fields.qty.value).toBe("10"); expect(fields.prc.value).toBe("100");
    expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });

  it("CSV-1: Kur cekimi await'i sirasinda eskiyince depo degismez ve eklendi metni cikmaz", async () => {
    const fxDeferred = createDeferred<{ ratesByDate: Map<string, string>; failedDates: string[]; fetchedCount: number }>();
    vi.spyOn(historicalFxClient, "fetchHistoricalUsdTryRates").mockImplementation(() => fxDeferred.promise);
    const onCommit = vi.fn();
    const host = mount(
      React.createElement(SimpleCsvImportPanel, {
        deviceId: "11111111-1111-4111-8111-111111111111",
        onCommitImportedTransactions: onCommit,
      }),
    );
    const textarea = host.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        textarea,
        "date,symbol,side,quantity,price,currency\n2026-12-10,AAPL,buy,2,200,USD",
      );
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const commitBtn = host.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!;
    act(() => { commitBtn.click(); });

    markVersionStale("build-v2");
    await act(async () => {
      fxDeferred.resolve({ ratesByDate: new Map([["2026-12-10", "36.00"]]), failedDates: [], fetchedCount: 1 });
      await Promise.resolve();
    });

    expect(onCommit).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("eklendi");
    expect(host.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });

  it("BM-1: Izleyici baslamadan farkli kayitla kapi cagrilirsa checking kalir; sunucu=kendi gelince current olur", async () => {
    resetVersionSignalForTests("build-v1", { initialCheckCompleted: false });
    const localStore = makeMemoryStorage();
    localStore.setItem(
      LATEST_BUILD_STORAGE_KEY,
      JSON.stringify({ buildId: "build-old", requestedAt: 1_700_000_000_000 }),
    );
    // Izleyici baslamadan once karantina gibi bir kapi cagrilir
    const earlyGate = evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v1" });
    expect(earlyGate.status).toBe("checking");
    expect(earlyGate.blocked).toBe(true);

    const monitor = createVersionMonitor({
      ownBuildId: "build-v1", fetchFn: vi.fn(async () => new Response(JSON.stringify({ buildId: "build-v1" }), { status: 200 })),
      now: () => 1_700_000_010_000, localStorage: localStore, sessionStorage: makeMemoryStorage(), reload: vi.fn(),
    });
    await monitor.startInitialCheck();
    expect(evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v1" }).status).toBe("current");
  });

  it("FX-1: Kur yenileme await ortasinda eski olunca stateRef guncellenmez", async () => {
    const fxDeferred = createDeferred<{ ratesByDate: Map<string, string>; failedDates: string[]; fetchedCount: number }>();
    vi.spyOn(historicalFxClient, "fetchHistoricalUsdTryRates").mockImplementation(() => fxDeferred.promise);

    const initial = {
      ...createDefaultState(), isDemoData: false,
      holdings: [{
        id: "h-us", symbol: "AAPL", name: "Apple", assetClass: "US_EQUITY" as const,
        currency: "USD" as const, quantity: "1", marketValueTry: "3600", costTry: "3500",
        trades: [{ id: "t-1", side: "buy" as const, quantity: "1", unitPrice: "100", feeAmount: "0", fxAtTradeDate: "35.00", costTry: "3500", costUsdHistorical: "100", currency: "USD" as const, tradeDate: "2026-12-10" }],
      }],
    };
    const stateRef = { current: initial };
    const setUserState = vi.fn();
    let api: ReturnType<typeof useTradeActions> | null = null;

    function Harness() {
      api = useTradeActions(stateRef, setUserState, vi.fn(), vi.fn());
      return null;
    }

    mount(React.createElement(Harness));
    const refreshPromise = api!.refreshHistoricalFx();
    markVersionStale("build-v2");
    fxDeferred.resolve({ ratesByDate: new Map([["2026-12-10", "38.00"]]), failedDates: [], fetchedCount: 1 });
    const summary = await refreshPromise;

    expect(stateRef.current).toBe(initial);
    expect(setUserState).not.toHaveBeenCalled();
    expect(summary.updatedTradeCount).toBe(0);
  });

  it("PRE-1: DOM'da geri yukleme onizleme diyalogu acikken Yenile ilk dokunusta yenilemez, uyari gosterir", () => {
    const onReload = vi.fn();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-testid", "backup-restore-preview");
    document.body.appendChild(dialog);
    try {
      const host = mount(React.createElement(VersionUpdateBanner, { hasOpenDraft: false, onReload }));
      const btn = host.querySelector<HTMLButtonElement>('[data-testid="version-update-reload-btn"]')!;
      act(() => btn.click());
      expect(onReload).not.toHaveBeenCalled();
      expect(host.querySelector('[data-testid="version-update-draft-warning"]')).not.toBeNull();
    } finally {
      dialog.remove();
    }
  });

  it("BES-1 / I2: Acilista checking iken ertelenen otomatik is current olunca bir kez calisir, stale olunca calismaz", () => {
    resetVersionSignalForTests("build-v1", { initialCheckCompleted: false });
    markVersionChecking("build-old");
    const syncSpy = vi.fn();

    function BesSyncHarness({ status }: { status: "checking" | "current" | "stale" }) {
      useDeferredOnCurrentVersion(true, status, syncSpy);
      return null;
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted = { root, host };
    act(() => { root.render(React.createElement(BesSyncHarness, { status: "checking" })); });
    expect(syncSpy).not.toHaveBeenCalled();
    resolveVersionCurrent();
    act(() => { root.render(React.createElement(BesSyncHarness, { status: "current" })); });
    expect(syncSpy).toHaveBeenCalledTimes(1);
    act(() => { root.render(React.createElement(BesSyncHarness, { status: "current" })); });
    expect(syncSpy).toHaveBeenCalledTimes(1);
    const staleSpy = vi.fn();
    act(() => { root.render(React.createElement(() => { useDeferredOnCurrentVersion(true, "stale", staleSpy); return null; })); });
    expect(staleSpy).not.toHaveBeenCalled();
  });
});
