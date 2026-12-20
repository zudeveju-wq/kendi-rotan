// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VERSION_STALE_BLOCK_MESSAGE, markVersionStale, resetVersionSignalForTests,
} from "@/components/pwa/versionStaleSignal";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { BesContractModal } from "@/components/portfolio/BesContractModal";
import * as besUiHelpers from "@/components/portfolio/besUiHelpers";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import * as localImportVault from "@/components/entry/localImportVault";
import * as historicalFxClient from "@/components/dashboard/historicalFxClient";
import { ToolsDataImportGroup } from "@/components/dashboard/ToolsTabSections";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { ActionToastProvider, useActionToast, type ActionToastItem } from "@/components/ui/ActionToastProvider";
import { createBesContract } from "@/core/finance";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function setInputVal(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const SAMPLE_CONTRACT = createBesContract({
  id: "bes-1",
  provider: "Anadolu Hayat",
  label: "Emeklilik",
  startDate: "2024-01-01",
  funds: [{ symbol: "AET", weightPercent: "100.00" }],
  stateSymbol: "AED",
  recurringPlan: { enabled: true, paused: false, amountTry: "3000.00", dayOfMonth: 15, paymentMethod: "BANK_ACCOUNT", settlementDays: 2 },
});

const CSV_ROW = "date,symbol,side,quantity,price,currency\n2026-12-10,THYAO.IS,buy,5,250,TRY";

describe("KR-PWA-SURUM-01-EK2 kabul testleri: F08 (BES) ve F09 (CSV)", () => {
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
    resetVersionSignalForTests("build-v1");
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  });
  afterEach(() => { unmount(); vi.restoreAllMocks(); });

  function makeBesActions() {
    return {
      addBesContract: vi.fn(),
      updateBesContract: vi.fn(),
      removeBesContract: vi.fn(),
      toggleBesContractPause: vi.fn(),
      changeBesContractAllocation: vi.fn(),
      applyBesContractOpeningBalance: vi.fn(),
      updateBesContractStateContribution: vi.fn(),
      addExtraBesContribution: vi.fn(),
      settlePendingBesContribution: vi.fn(),
    };
  }

  it("F08-a: BES 4 yol (opening, stateUpdate, extra, allocation) Kaydet oncesi eskimede yazmaz, basari bildirmez, alanlari korur", async () => {
    vi.spyOn(besUiHelpers, "collectUnitPricesForSymbols").mockResolvedValue({ AET: "2.50", AED: "1.50" });
    markVersionStale("build-v2");

    // 1) Opening
    const actions1 = makeBesActions();
    const notify1 = vi.fn();
    const close1 = vi.fn();
    mount(React.createElement(BesContractModal, {
      mode: { type: "opening", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT],
      participantBalancesById: { "bes-1": "10000.00" }, actions: actions1 as never, onClose: close1, onNotify: notify1,
    }));
    const openInput = document.body.querySelector<HTMLInputElement>('[data-testid="bes-opening-participant-total"]')!;
    expect(openInput).not.toBeNull();
    setInputVal(openInput, "45000");
    await act(async () => {
      document.body.querySelector<HTMLFormElement>('[data-testid="bes-opening-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(actions1.applyBesContractOpeningBalance).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-opening-success"]')).toBeNull();
    expect(openInput.value).toBe("45000");
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
    expect(close1).not.toHaveBeenCalled();

    // 2) State update
    const actions2 = makeBesActions();
    mount(React.createElement(BesContractModal, {
      mode: { type: "stateUpdate", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT],
      participantBalancesById: { "bes-1": "10000.00" }, stateBalancesById: { "bes-1": "2000.00" },
      actions: actions2 as never, onClose: vi.fn(), onNotify: vi.fn(),
    }));
    await act(async () => {
      document.body.querySelector<HTMLFormElement>('[data-testid="bes-state-update-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(actions2.updateBesContractStateContribution).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-state-update-success"]')).toBeNull();
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    // 3) Extra contribution
    const actions3 = makeBesActions();
    mount(React.createElement(BesContractModal, {
      mode: { type: "extra", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT],
      participantBalancesById: { "bes-1": "10000.00" }, actions: actions3 as never, onClose: vi.fn(), onNotify: vi.fn(),
    }));
    const extraAmt = document.body.querySelector<HTMLInputElement>('[data-testid="bes-extra-amount"]')!;
    setInputVal(extraAmt, "5000");
    await act(async () => {
      document.body.querySelector<HTMLFormElement>('[data-testid="bes-extra-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(actions3.addExtraBesContribution).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-extra-success"]')).toBeNull();
    expect(extraAmt.value).toBe("5000");
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    // 4) Allocation change
    const actions4 = makeBesActions();
    mount(React.createElement(BesContractModal, {
      mode: { type: "allocation", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT],
      participantBalancesById: { "bes-1": "10000.00" }, actions: actions4 as never, onClose: vi.fn(), onNotify: vi.fn(),
    }));
    act(() => {
      document.body.querySelector<HTMLFormElement>('[data-testid="bes-allocation-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(actions4.changeBesContractAllocation).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-allocation-success"]')).toBeNull();
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });

  it("F08-b: Uc await'li BES formunda (extra, opening, stateUpdate) fiyat cekimi beklerken eskiyince yazmaz ve alanlari korur", async () => {
    // 1) Extra with settleImmediately (triggers collectUnitPricesForSymbols await)
    const d1 = createDeferred<Record<string, string>>();
    vi.spyOn(besUiHelpers, "collectUnitPricesForSymbols").mockImplementationOnce(() => d1.promise);
    const a1 = makeBesActions();
    mount(React.createElement(BesContractModal, {
      mode: { type: "extra", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT],
      participantBalancesById: { "bes-1": "10000.00" }, actions: a1 as never, onClose: vi.fn(), onNotify: vi.fn(),
    }));
    const amt1 = document.body.querySelector<HTMLInputElement>('[data-testid="bes-extra-amount"]')!;
    const chk1 = document.body.querySelector<HTMLInputElement>('[data-testid="bes-extra-settle-now"]')!;
    setInputVal(amt1, "7500");
    act(() => { chk1.click(); });
    act(() => {
      document.body.querySelector<HTMLFormElement>('[data-testid="bes-extra-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    markVersionStale("build-v2");
    await act(async () => { d1.resolve({ AET: "2.50" }); await Promise.resolve(); });
    expect(a1.addExtraBesContribution).not.toHaveBeenCalled();
    expect(amt1.value).toBe("7500");
    expect(document.body.querySelector('[data-testid="bes-extra-success"]')).toBeNull();
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    // 2) Opening with missing fund price await
    resetVersionSignalForTests("build-v1");
    const d2 = createDeferred<Record<string, string>>();
    vi.spyOn(besUiHelpers, "collectUnitPricesForSymbols").mockImplementationOnce(() => d2.promise);
    const a2 = makeBesActions();
    mount(React.createElement(BesContractModal, {
      mode: { type: "opening", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT],
      participantBalancesById: { "bes-1": "10000.00" }, actions: a2 as never, onClose: vi.fn(), onNotify: vi.fn(),
    }));
    const openAmt = document.body.querySelector<HTMLInputElement>('[data-testid="bes-opening-participant-total"]')!;
    setInputVal(openAmt, "32000");
    act(() => {
      document.body.querySelector<HTMLFormElement>('[data-testid="bes-opening-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    markVersionStale("build-v2");
    await act(async () => { d2.resolve({ AET: "2.50" }); await Promise.resolve(); });
    expect(a2.applyBesContractOpeningBalance).not.toHaveBeenCalled();
    expect(openAmt.value).toBe("32000");
    expect(document.body.querySelector('[data-testid="bes-opening-success"]')).toBeNull();
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    // 3) State update with trackWithBefas await
    resetVersionSignalForTests("build-v1");
    const d3 = createDeferred<Record<string, string>>();
    vi.spyOn(besUiHelpers, "collectUnitPricesForSymbols").mockImplementationOnce(() => d3.promise);
    const a3 = makeBesActions();
    mount(React.createElement(BesContractModal, {
      mode: { type: "stateUpdate", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT],
      participantBalancesById: { "bes-1": "10000.00" }, stateBalancesById: { "bes-1": "2000.00" },
      actions: a3 as never, onClose: vi.fn(), onNotify: vi.fn(),
    }));
    const trackBox = document.body.querySelector<HTMLInputElement>('[data-testid="bes-state-update-include-state"]')!;
    expect(trackBox).not.toBeNull();
    act(() => { trackBox.click(); });
    act(() => {
      document.body.querySelector<HTMLFormElement>('[data-testid="bes-state-update-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    markVersionStale("build-v2");
    await act(async () => { d3.resolve({ AED: "1.50" }); await Promise.resolve(); });
    expect(a3.updateBesContractStateContribution).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-state-update-success"]')).toBeNull();
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });

  it("F09 (a-d): CSV demo onayi beklerken basari/parmak-izi/kasa olmaz; onayda bir kez olur; vazgec ve eskimede hicbiri olmaz", async () => {
    vi.spyOn(historicalFxClient, "fetchHistoricalUsdTryRates").mockResolvedValue({
      ratesByDate: new Map([["2026-12-10", "36.00"]]), failedDates: [], fetchedCount: 1,
    });
    const sealSpy = vi.spyOn(localImportVault, "sealVaultImportPlan").mockResolvedValue({} as never);
    const toasts: Array<{ msg: string; tone?: string }> = [];
    const toastRef: { current: ActionToastItem | null } = { current: null };
    let api: ReturnType<typeof useDashboardFeedbackActions> | null = null;
    let storeApi: ReturnType<typeof usePortfolioStore> | null = null;

    function Harness() {
      const store = usePortfolioStore();
      const { toast, showToast } = useActionToast();
      const fb = useDashboardFeedbackActions(store, (msg, tone) => {
        toasts.push({ msg, tone });
        showToast(msg, tone);
      });
      toastRef.current = toast;
      storeApi = store;
      api = fb;
      return React.createElement(SimpleCsvImportPanel, {
        deviceId: "11111111-1111-4111-8111-111111111111",
        initialCsvText: CSV_ROW,
        onCommitImportedTransactions: (_txs, items, options) => fb.addBulkAssets(items, options),
      });
    }
    const renderHarness = () => mount(React.createElement(ActionToastProvider, null, React.createElement(Harness)));

    // (a) Demo + onay bekliyor -> basari yok, parmak izi yok, kasa cagrisi yok; (c) Vazgec -> hicbiri olmaz
    const host = renderHarness();
    expect(storeApi!.isDemoData).toBe(true);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click();
      await Promise.resolve();
    });
    expect(api!.demoConfirmOpen).toBe(true);
    expect(sealSpy).not.toHaveBeenCalled();
    expect(toasts.some((t) => t.tone === "success")).toBe(false);
    expect(toastRef.current).toBeNull();
    expect(host.textContent).toContain("(0)");

    act(() => { api!.cancelDemoConfirm(); });
    expect(api!.demoConfirmOpen).toBe(false);
    expect(sealSpy).not.toHaveBeenCalled();
    expect(host.textContent).toContain("(0)");

    // (d) Eskime sonrasi onay -> depo ayni, basari yok, ret bilgisi var (temiz mount: submit guard sifir)
    const host2 = renderHarness();
    await act(async () => {
      host2.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click();
      await Promise.resolve();
    });
    expect(api!.demoConfirmOpen).toBe(true);
    const holdingsBefore = storeApi!.state.holdings.length;
    markVersionStale("build-v2");
    await act(async () => { api!.confirmKeepDemo(); await Promise.resolve(); });
    expect(storeApi!.state.holdings.length).toBe(holdingsBefore);
    expect(sealSpy).not.toHaveBeenCalled();
    expect(toasts.some((t) => t.msg === VERSION_STALE_BLOCK_MESSAGE)).toBe(true);
    expect(toasts.some((t) => t.tone === "success")).toBe(false);

    // (b) Guncel surumde demo onayi -> yazma, bildirim (panelden tek), parmak izi ve kasa birer kez
    resetVersionSignalForTests("build-v1");
    toasts.length = 0;
    const host3 = renderHarness();
    await act(async () => {
      host3.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click();
      await Promise.resolve();
    });
    await act(async () => { api!.confirmCleanStart(); await Promise.resolve(); });
    expect(sealSpy).toHaveBeenCalledTimes(1);
    expect(toasts.filter((t) => t.tone === "success")).toHaveLength(0);
    expect(toastRef.current?.id).toBe("toast-1");
    expect(toastRef.current?.tone).toBe("success");
    expect(toastRef.current?.message).toContain("CSV'den aktarıldı");
    expect(storeApi!.state.holdings.some((h) => h.symbol === "THYAO.IS")).toBe(true);
    expect(host3.textContent).toContain("(1)");
  });

  it("F09-callers: ToolsDataImportGroup, QuickEntryPanel ve TrCalculatorsPanel commit sonucunu iletir", async () => {
    vi.spyOn(historicalFxClient, "fetchHistoricalUsdTryRates").mockResolvedValue({
      ratesByDate: new Map([["2026-12-10", "36.00"]]), failedDates: [], fetchedCount: 1,
    });
    const sealSpy = vi.spyOn(localImportVault, "sealVaultImportPlan").mockResolvedValue({} as never);
    const state: StoredAppState = createDefaultState();

    // 1) ToolsDataImportGroup -> pending_confirmation iletilir, kasa cagrilmaz
    const onBulk1 = vi.fn(() => "pending_confirmation" as const);
    const h1 = mount(React.createElement(ToolsDataImportGroup, {
      state, onCommitBulkAssets: onBulk1, onResetToDemo: vi.fn(), onClearAll: vi.fn(),
    }));
    const ta1 = h1.querySelector<HTMLTextAreaElement>('[data-testid="csv-textarea"]')!;
    setInputVal(ta1, CSV_ROW);
    await act(async () => { h1.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click(); await Promise.resolve(); });
    expect(onBulk1).toHaveBeenCalledTimes(1);
    expect(sealSpy).not.toHaveBeenCalled();

    // 2) QuickEntryPanel -> pending_confirmation iletilir, "aktarıldı" statusu cikmaz
    const onBulk2 = vi.fn(() => "pending_confirmation" as const);
    const h2 = mount(React.createElement(QuickEntryPanel, { onCommitBulkAssets: onBulk2 }));
    act(() => { h2.querySelector<HTMLButtonElement>('[data-testid="quick-kind-csv"]')!.click(); });
    setInputVal(h2.querySelector<HTMLTextAreaElement>('[data-testid="csv-textarea"]')!, CSV_ROW);
    await act(async () => { h2.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click(); await Promise.resolve(); });
    expect(onBulk2).toHaveBeenCalledTimes(1);
    expect(h2.querySelector('[data-testid="quick-entry-status"]')).toBeNull();
    expect(sealSpy).not.toHaveBeenCalled();

    // 3) TrCalculatorsPanel -> pending_confirmation iletilir, kasa cagrilmaz
    const onBulk3 = vi.fn(() => "pending_confirmation" as const);
    const h3 = mount(React.createElement(TrCalculatorsPanel, { initialTab: "CSV", onCommitBulkAssets: onBulk3 }));
    await act(async () => { h3.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click(); await Promise.resolve(); });
    expect(onBulk3).toHaveBeenCalledTimes(1);
    expect(sealSpy).not.toHaveBeenCalled();
  });
});
