// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VERSION_STALE_BLOCK_MESSAGE, markVersionStale, resetVersionSignalForTests,
} from "@/components/pwa/versionStaleSignal";
import { ActionToastProvider, useActionToast, type ActionToastItem } from "@/components/ui/ActionToastProvider";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import * as localImportVault from "@/components/entry/localImportVault";
import * as historicalFxClient from "@/components/dashboard/historicalFxClient";
import { BesContractsSection } from "@/components/portfolio/BesContractsSection";
import { TradeEntryBesTab } from "@/components/portfolio/TradeEntryBesTab";
import { createBesContract } from "@/core/finance";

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

describe("KR-PWA-SURUM-01-EK4 kabul testleri: T05-CSV ve BES-FORM-LOCK-2", () => {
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

  it("T05-CSV: Gercek ActionToastProvider ile CSV normal/demo kaydinda tek basari bildirimi, tekli kayitta gerileme yok", async () => {
    vi.spyOn(historicalFxClient, "fetchHistoricalUsdTryRates").mockResolvedValue({
      ratesByDate: new Map([["2026-12-10", "36.00"]]), failedDates: [], fetchedCount: 1,
    });
    vi.spyOn(localImportVault, "sealVaultImportPlan").mockResolvedValue({} as never);

    const toastRef: { current: ActionToastItem | null } = { current: null };
    let api: ReturnType<typeof useDashboardFeedbackActions> | null = null;
    let storeApi: ReturnType<typeof usePortfolioStore> | null = null;

    function CsvHarness({ viaQuickEntry = false }: { viaQuickEntry?: boolean }) {
      const store = usePortfolioStore();
      const { toast, showToast } = useActionToast();
      const fb = useDashboardFeedbackActions(store, showToast);
      toastRef.current = toast;
      storeApi = store;
      api = fb;
      if (viaQuickEntry) {
        return React.createElement(QuickEntryPanel, { onCommitBulkAssets: fb.addBulkAssets });
      }
      return React.createElement(SimpleCsvImportPanel, {
        deviceId: "11111111-1111-4111-8111-111111111111",
        initialCsvText: CSV_ROW,
        onCommitImportedTransactions: (_txs, items, options) => fb.addBulkAssets(items, options),
      });
    }

    // 1) CSV demo onayi -> tam 1 basari bildirimi (toast-1) ve panel metni ("CSV'den aktarıldı")
    const hostDemo = mount(React.createElement(ActionToastProvider, null, React.createElement(CsvHarness)));
    expect(storeApi!.isDemoData).toBe(true);
    await act(async () => {
      hostDemo.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click();
      await Promise.resolve();
    });
    expect(api!.demoConfirmOpen).toBe(true);
    await act(async () => { api!.confirmCleanStart(); await Promise.resolve(); });
    expect(toastRef.current?.id).toBe("toast-1");
    expect(toastRef.current?.tone).toBe("success");
    expect(toastRef.current?.message).toContain("CSV'den aktarıldı");
    expect(document.body.querySelector('[data-testid="action-toast-message"]')?.textContent).toContain("CSV'den aktarıldı");

    // 2) CSV normal kayit (demo kapali) -> tam 1 basari bildirimi (yeni provider -> toast-1)
    const hostNormal = mount(React.createElement(ActionToastProvider, null, React.createElement(CsvHarness)));
    expect(storeApi!.isDemoData).toBe(false);
    await act(async () => {
      hostNormal.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click();
      await Promise.resolve();
    });
    expect(toastRef.current?.id).toBe("toast-1");
    expect(toastRef.current?.tone).toBe("success");
    expect(toastRef.current?.message).toContain("CSV'den aktarıldı");

    // 3) QuickEntryPanel uzerinden CSV normal kayit -> tam 1 basari bildirimi (toast-1)
    const hostQuick = mount(React.createElement(ActionToastProvider, null, React.createElement(CsvHarness, { viaQuickEntry: true })));
    act(() => { hostQuick.querySelector<HTMLButtonElement>('[data-testid="quick-kind-csv"]')!.click(); });
    setInputVal(hostQuick.querySelector<HTMLTextAreaElement>('[data-testid="csv-textarea"]')!, CSV_ROW);
    await act(async () => {
      hostQuick.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!.click();
      await Promise.resolve();
    });
    expect(toastRef.current?.id).toBe("toast-1");
    expect(toastRef.current?.tone).toBe("success");
    expect(toastRef.current?.message).toContain("CSV'den aktarıldı");

    // 4) Tekli varlik kaydi (gerileme) -> dashboard bildirimi tam 1 kez uretilir (toast-1)
    mount(React.createElement(ActionToastProvider, null, React.createElement(CsvHarness)));
    act(() => {
      api!.addBulkAssets([{
        symbol: "ASELS.IS",
        quantity: "10",
        unitPrice: "75",
        currency: "TRY",
        tradeDate: "2026-12-10",
        portfolioId: "portfolio-default",
        portfolioName: "Genel Portföy",
      }]);
    });
    expect(toastRef.current?.id).toBe("toast-1");
    expect(toastRef.current?.tone).toBe("success");
    expect(toastRef.current?.message).toContain("ASELS.IS");
  });

  it("BES-FORM-LOCK-2: Eski sekmede BES olustur ve duzenle ret metni acik modalin icinde gorunur, form acik ve Kaydet etkin", () => {
    markVersionStale("build-v2");
    const actions = {
      addBesContract: vi.fn(),
      updateBesContract: vi.fn(),
      removeBesContract: vi.fn(),
      toggleBesContractPause: vi.fn(),
      applyBesContractOpeningBalance: vi.fn(),
      updateBesContractStateContribution: vi.fn(),
      addExtraBesContribution: vi.fn(),
      changeBesContractAllocation: vi.fn(),
      settlePendingBesContribution: vi.fn(),
    };

    // 1) Olustur modali (BesContractsSection icinden)
    mount(React.createElement(ActionToastProvider, null, React.createElement(BesContractsSection, {
      contracts: [SAMPLE_CONTRACT], pendingContributions: [], holdings: [], actions: actions as never,
    })));
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-add-contract-button"]')!.click(); });
    const createModal = document.body.querySelector<HTMLElement>('[data-testid="bes-modal-create"]')!;
    expect(createModal).not.toBeNull();
    setInputVal(createModal.querySelector<HTMLInputElement>('[data-testid="bes-contract-label"]')!, "Yeni BES");
    setInputVal(createModal.querySelector<HTMLInputElement>('[data-testid="bes-contract-fund-symbol-0"]')!, "AET");
    setInputVal(createModal.querySelector<HTMLInputElement>('[data-testid="bes-contract-recurring-amount"]')!, "4500");
    act(() => {
      createModal.querySelector<HTMLFormElement>('[data-testid="bes-contract-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(actions.addBesContract).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-modal-create"]')).not.toBeNull();
    expect(createModal.querySelector<HTMLButtonElement>('[data-testid="bes-contract-submit"]')!.disabled).toBe(false);
    expect(createModal.querySelector('[role="alert"]')?.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
    expect(document.body.querySelector('[data-testid="bes-section-feedback"]')).toBeNull();

    // 2) Duzenle modali (BesContractsSection icinden)
    mount(React.createElement(ActionToastProvider, null, React.createElement(BesContractsSection, {
      contracts: [SAMPLE_CONTRACT], pendingContributions: [], holdings: [], actions: actions as never,
    })));
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-contract-open-bes-1"]')!.click(); });
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-edit-bes-1"]')!.click(); });
    const editModal = document.body.querySelector<HTMLElement>('[data-testid="bes-modal-edit"]')!;
    expect(editModal).not.toBeNull();
    act(() => {
      editModal.querySelector<HTMLFormElement>('[data-testid="bes-contract-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(actions.updateBesContract).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-modal-edit"]')).not.toBeNull();
    expect(editModal.querySelector<HTMLButtonElement>('[data-testid="bes-contract-submit"]')!.disabled).toBe(false);
    expect(editModal.querySelector('[role="alert"]')?.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
    expect(document.body.querySelector('[data-testid="bes-section-feedback"]')).toBeNull();

    // 3) TradeEntryBesTab olustur -> form icinde alert gorunur, Kaydet etkin
    mount(React.createElement(ActionToastProvider, null, React.createElement(TradeEntryBesTab, {
      contracts: [], actions: actions as never, onClose: vi.fn(),
    })));
    const tradeView = document.body.querySelector<HTMLElement>('[data-testid="trade-bes-create-view"]')!;
    setInputVal(tradeView.querySelector<HTMLInputElement>('[data-testid="bes-contract-label"]')!, "Trade BES");
    setInputVal(tradeView.querySelector<HTMLInputElement>('[data-testid="bes-contract-fund-symbol-0"]')!, "AET");
    setInputVal(tradeView.querySelector<HTMLInputElement>('[data-testid="bes-contract-recurring-amount"]')!, "2500");
    act(() => {
      tradeView.querySelector<HTMLFormElement>('[data-testid="bes-contract-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(actions.addBesContract).not.toHaveBeenCalled();
    expect(tradeView.querySelector<HTMLButtonElement>('[data-testid="bes-contract-submit"]')!.disabled).toBe(false);
    expect(tradeView.querySelector('[role="alert"]')?.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });
});
