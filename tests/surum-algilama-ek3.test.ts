// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VERSION_CHECKING_BLOCK_MESSAGE, VERSION_STALE_BLOCK_MESSAGE, getVersionSignalSnapshot,
  markVersionChecking, markVersionStale, resetVersionSignalForTests, resolveVersionCurrent, subscribeVersionSignal,
} from "@/components/pwa/versionStaleSignal";
import { isVersionBusy, resetVersionBusyForTests } from "@/components/pwa/versionBusyGuard";
import { createVersionMonitor } from "@/components/pwa/versionMonitor";
import { VersionUpdateBanner } from "@/components/pwa/VersionUpdateBanner";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { bumpExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { ToolsDataImportGroup } from "@/components/dashboard/ToolsTabSections";
import { BulkAssetEntryForm } from "@/components/entry/BulkAssetEntryForm";
import { QuickAssetAddSheet } from "@/components/entry/QuickAssetAddSheet";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { BesContractModal } from "@/components/portfolio/BesContractModal";
import { BesContractsSection } from "@/components/portfolio/BesContractsSection";
import { BesContractDetailSheet } from "@/components/portfolio/BesContractDetailSheet";
import { TradeEntryBesTab } from "@/components/portfolio/TradeEntryBesTab";
import * as besUiHelpers from "@/components/portfolio/besUiHelpers";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import * as redirectFingerprint from "@/components/backup/redirectRestoreFingerprint";
import * as driveFlowHelpers from "@/components/backup/driveBackupFlowHelpers";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";
import { updateDriveSyncMeta } from "@/components/backup/driveAutoSyncState";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBesContract } from "@/core/finance";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; }, clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null, key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => { map.delete(k); }, setItem: (k, v) => { map.set(k, String(v)); },
  };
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
  id: "bes-1", provider: "Anadolu Hayat", label: "Emeklilik", startDate: "2024-01-01",
  funds: [{ symbol: "AET", weightPercent: "100.00" }], stateSymbol: "AED",
  recurringPlan: { enabled: true, paused: false, amountTry: "3000.00", dayOfMonth: 15, paymentMethod: "BANK_ACCOUNT", settlementDays: 2 },
});

const SAMPLE_PENDING = {
  id: "pend-1", contractId: "bes-1", kind: "RECURRING" as const, idempotencyKey: "bes-1:2026-12",
  amountTry: "3000.00", paymentDate: "2026-12-15", expectedSettlementDate: "2026-12-17",
  paymentMethod: "BANK_ACCOUNT" as const, settlementDays: 2, status: "PENDING" as const,
};

const makeBesActions = () => ({
  addBesContract: vi.fn(), updateBesContract: vi.fn(), removeBesContract: vi.fn(),
  toggleBesContractPause: vi.fn(), changeBesContractAllocation: vi.fn(),
  applyBesContractOpeningBalance: vi.fn(), updateBesContractStateContribution: vi.fn(),
  addExtraBesContribution: vi.fn(), settlePendingBesContribution: vi.fn(),
});

describe("KR-PWA-SURUM-01-EK3 kabul testleri (F11, F12, BES-FORM-LOCK, T05, KURTARMA-1)", () => {
  let mounted: { root: Root; host: HTMLDivElement } | null = null;
  const unmount = () => {
    if (!mounted) return;
    act(() => mounted!.root.unmount());
    mounted.host.remove();
    mounted = null;
  };
  const mount = (node: React.ReactElement) => {
    unmount(); const host = document.createElement("div"); document.body.appendChild(host);
    const root = createRoot(host); mounted = { root, host }; act(() => { root.render(node); }); return host;
  };
  beforeEach(() => {
    window.localStorage.clear(); window.sessionStorage.clear();
    resetVersionSignalForTests("build-v1"); resetVersionBusyForTests(); vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  });
  afterEach(() => { unmount(); vi.restoreAllMocks(); });

  it("F11: Demo onayinda uc toplu varlik yolu (tekli, liste, yapistirma) onayda bir kez temizler; vazgec/rette alanlar korunur ve onay metni kalkar", () => {
    let storeApi: ReturnType<typeof usePortfolioStore> | null = null;
    let fbApi: ReturnType<typeof useDashboardFeedbackActions> | null = null;

    function BulkHarness({ mode }: { mode: "form" | "quick" | "trade" }) {
      const store = usePortfolioStore();
      const fb = useDashboardFeedbackActions(store, vi.fn());
      storeApi = store; fbApi = fb;
      const portfolios = store.state.portfolios ?? [];
      if (mode === "quick") {
        return React.createElement(QuickAssetAddSheet, {
          portfolios, snapshots: [], onClose: vi.fn(),
          onAddSnapshot: () => ({ skipped: false }), onUpdateSnapshot: vi.fn(), onDeleteSnapshot: vi.fn(),
          onAddQuickEntry: vi.fn(), onUpdateQuickEntry: vi.fn(), onDeleteQuickEntry: vi.fn(),
          onCommitBulkAssets: fb.addBulkAssets,
        });
      }
      if (mode === "trade") {
        return React.createElement(TradeEntrySheet, {
          holdings: store.state.holdings, usdTryRate: store.state.usdTryRate, portfolios,
          initialSheetMode: "bulk", onClose: vi.fn(), onSubmitTrade: vi.fn(), onCommitBulkAssets: fb.addBulkAssets,
        });
      }
      return React.createElement(BulkAssetEntryForm, {
        portfolios, selectedPortfolioId: portfolios[0]!.id,
        onSelectPortfolio: vi.fn(), onCommitAssets: fb.addBulkAssets,
      });
    }

    // 1) Liste yolu (QuickAssetAddSheet)
    mount(React.createElement(BulkHarness, { mode: "quick" }));
    const addDraft = (sym: string, qty: string, prc: string) => {
      setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bulk-input-symbol"]')!, sym);
      setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bulk-input-quantity"]')!, qty);
      setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bulk-input-price"]')!, prc);
      act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-add-to-list"]')!.click(); });
    };
    addDraft("ASELS.IS", "10", "50");
    addDraft("SISE.IS", "20", "40");
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-save-all"]')!.click(); });
    expect(fbApi!.demoConfirmOpen).toBe(true);
    expect(document.body.querySelector('[data-testid="bulk-entry-status"]')?.textContent).toContain("onayı bekleniyor");

    act(() => { fbApi!.cancelDemoConfirm(); });
    expect(document.body.querySelectorAll('[data-testid^="bulk-draft-row-"]')).toHaveLength(2);
    expect(document.body.querySelector('[data-testid="bulk-entry-status"]')).toBeNull();

    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-save-all"]')!.click(); });
    expect(fbApi!.demoConfirmOpen).toBe(true);
    act(() => { fbApi!.confirmCleanStart(); });
    expect(document.body.querySelector('[data-testid="bulk-draft-list"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="bulk-entry-status"]')?.textContent).toContain("2 varlık kaydedildi");
    expect(storeApi!.state.holdings).toHaveLength(2);
    expect(document.body.querySelector('[data-testid="bulk-save-all"]')).toBeNull();

    // 2) Yapistirma yolu (TradeEntrySheet)
    window.localStorage.clear();
    mount(React.createElement(BulkHarness, { mode: "trade" }));
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-mode-paste"]')!.click(); });
    const ta = document.body.querySelector<HTMLTextAreaElement>('[data-testid="bulk-paste-textarea"]')!;
    setInputVal(ta, "EREGL.IS 15 45\nBIMAS.IS 5 500");
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-paste-save-all"]')!.click(); });
    markVersionStale("build-v2");
    act(() => { fbApi!.confirmCleanStart(); });
    expect(ta.value).toContain("EREGL.IS");
    expect(document.body.querySelector('[data-testid="bulk-entry-status"]')).toBeNull();

    resetVersionSignalForTests("build-v1");
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-paste-save-all"]')!.click(); });
    act(() => { fbApi!.confirmCleanStart(); });
    expect(ta.value).toBe("");
    expect(document.body.querySelector('[data-testid="bulk-entry-status"]')?.textContent).toContain("2 yapıştırılan varlık kaydedildi");
    expect(storeApi!.state.holdings).toHaveLength(2);
    expect(document.body.querySelector('[data-testid="bulk-paste-save-all"]')).toBeNull();

    // 3) Tekli yol
    window.localStorage.clear();
    mount(React.createElement(BulkHarness, { mode: "form" }));
    const symEl = document.body.querySelector<HTMLInputElement>('[data-testid="bulk-input-symbol"]')!;
    const qtyEl = document.body.querySelector<HTMLInputElement>('[data-testid="bulk-input-quantity"]')!;
    const prcEl = document.body.querySelector<HTMLInputElement>('[data-testid="bulk-input-price"]')!;
    setInputVal(symEl, "TUPRS.IS"); setInputVal(qtyEl, "8"); setInputVal(prcEl, "160");
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-single-save"]')!.click(); });
    act(() => { fbApi!.cancelDemoConfirm(); });
    expect(symEl.value).toBe("TUPRS.IS");
    expect(document.body.querySelector('[data-testid="bulk-entry-status"]')).toBeNull();

    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-single-save"]')!.click(); });
    act(() => { fbApi!.confirmCleanStart(); });
    expect(symEl.value).toBe(""); expect(qtyEl.value).toBe("");
    expect(document.body.querySelector('[data-testid="bulk-entry-status"]')?.textContent).toContain("TUPRS.IS kaydedildi");
    expect(storeApi!.state.holdings).toHaveLength(1);
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bulk-single-save"]')!.click(); });
    expect(storeApi!.state.holdings).toHaveLength(1);
  });

  it("F12: Geri yukleme parmak izi await'i mesguliyet sayaci icindedir; erken return yollarinda sayac 0'a doner", async () => {
    vi.spyOn(googleDriveBackup, "isGoogleDriveConfigured").mockReturnValue(true);
    vi.spyOn(googleDriveBackup, "isEmbeddedWebView").mockReturnValue(false);
    vi.spyOn(googleDriveBackup, "loadGoogleIdentityScript").mockResolvedValue(undefined);
    vi.spyOn(driveFlowHelpers, "resolveDriveAccessToken").mockResolvedValue(null);

    let backupApi: ReturnType<typeof useDriveAndFileBackup> | null = null;
    function DriveHarness() {
      backupApi = useDriveAndFileBackup(createDefaultState(), vi.fn());
      return null;
    }

    const fpDeferred = createDeferred<string>();
    vi.spyOn(redirectFingerprint, "computeSemanticStateFingerprint").mockImplementationOnce(() => fpDeferred.promise);
    const reload = vi.fn();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: vi.fn(async () => new Response(JSON.stringify({ buildId: "build-v2" }), { status: 200 })),
      now: () => 1_700_000_000_000, localStorage: makeMemoryStorage(), sessionStorage: makeMemoryStorage(),
      reload, hasOpenUi: () => false, isBackupInFlight: () => false, getVisibilityState: () => "hidden",
    });

    mount(React.createElement(DriveHarness));
    act(() => { backupApi!.handleDriveRestore(); });
    expect(isVersionBusy()).toBe(true);
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).not.toHaveBeenCalled();

    await act(async () => { fpDeferred.resolve("fp-1"); await Promise.resolve(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(false); });
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(reload).toHaveBeenCalledTimes(1);

    // On kontrol hatasi -> sayac 0
    resetVersionSignalForTests("build-v1");
    updateDriveSyncMeta({ e2eeEnabled: true });
    mount(React.createElement(DriveHarness));
    await act(async () => { backupApi!.handleDriveBackup(); await Promise.resolve(); });
    expect(isVersionBusy()).toBe(false);

    // Benimseme iptali -> sayac 0
    const fpDeferred2 = createDeferred<string>();
    vi.spyOn(redirectFingerprint, "computeSemanticStateFingerprint").mockImplementationOnce(() => fpDeferred2.promise);
    mount(React.createElement(DriveHarness));
    act(() => { backupApi!.handleDriveRestore(); });
    expect(isVersionBusy()).toBe(true);
    bumpExternalAdoptionSeq();
    await act(async () => { fpDeferred2.resolve("fp-2"); await Promise.resolve(); });
    await vi.waitFor(() => { expect(isVersionBusy()).toBe(false); });
  });

  it("BES-FORM-LOCK: Eski sekmede BES sozlesme olusturma ve duzenlemede form acik, Kaydet etkin, ret bilgisi var, depo ayni", () => {
    markVersionStale("build-v2");
    const submitForm = () => {
      act(() => {
        document.body.querySelector<HTMLFormElement>('[data-testid="bes-contract-form"]')!
          .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
    };

    const a1 = makeBesActions(); const close1 = vi.fn(); const notify1 = vi.fn();
    mount(React.createElement(BesContractModal, { mode: { type: "create" }, contracts: [], participantBalancesById: {}, actions: a1 as never, onClose: close1, onNotify: notify1 }));
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bes-contract-label"]')!, "Yeni BES");
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bes-contract-fund-symbol-0"]')!, "AET");
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bes-contract-recurring-amount"]')!, "4500");
    const btn1 = document.body.querySelector<HTMLButtonElement>('[data-testid="bes-contract-submit"]')!;
    submitForm();
    expect(a1.addBesContract).not.toHaveBeenCalled(); expect(close1).not.toHaveBeenCalled(); expect(btn1.disabled).toBe(false); expect(notify1).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-modal-create"] [role="alert"]')?.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
    expect(document.body.querySelector<HTMLInputElement>('[data-testid="bes-contract-label"]')!.value).toBe("Yeni BES");

    const a2 = makeBesActions(); const close2 = vi.fn(); const notify2 = vi.fn();
    mount(React.createElement(BesContractModal, { mode: { type: "edit", contractId: "bes-1" }, contracts: [SAMPLE_CONTRACT], participantBalancesById: { "bes-1": "10000.00" }, actions: a2 as never, onClose: close2, onNotify: notify2 }));
    const btn2 = document.body.querySelector<HTMLButtonElement>('[data-testid="bes-contract-submit"]')!;
    submitForm();
    expect(a2.updateBesContract).not.toHaveBeenCalled(); expect(close2).not.toHaveBeenCalled(); expect(btn2.disabled).toBe(false); expect(notify2).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-modal-edit"] [role="alert"]')?.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    const a3 = makeBesActions(); const close3 = vi.fn();
    mount(React.createElement(ActionToastProvider, null, React.createElement(TradeEntryBesTab, { contracts: [], actions: a3 as never, onClose: close3 })));
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bes-contract-label"]')!, "Trade BES");
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bes-contract-fund-symbol-0"]')!, "AET");
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bes-contract-recurring-amount"]')!, "2500");
    const btn3 = document.body.querySelector<HTMLButtonElement>('[data-testid="bes-contract-submit"]')!;
    submitForm();
    expect(a3.addBesContract).not.toHaveBeenCalled(); expect(close3).not.toHaveBeenCalled(); expect(btn3.disabled).toBe(false);
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });

  it("T05: Eski sekmede BesContractsSection silme/duraklatma/bekleyen katki, DetailSheet ve TradeEntryBesTab extra cagrilmaz, ret bilgisi gorunur", async () => {
    vi.spyOn(besUiHelpers, "collectUnitPricesForSymbols").mockResolvedValue({ AET: "2.50", AED: "1.50" });
    markVersionStale("build-v2");
    const actions = makeBesActions();

    // 1) BesContractsSection: her eylem ayri montajla (once bes-section-feedback yoklugu dogrulanir)
    const mountBesSection = () => {
      mount(React.createElement(ActionToastProvider, null, React.createElement(BesContractsSection, { contracts: [SAMPLE_CONTRACT], pendingContributions: [SAMPLE_PENDING], holdings: [], actions: actions as never })));
      expect(document.body.querySelector('[data-testid="bes-section-feedback"]')).toBeNull();
      act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-contract-open-bes-1"]')!.click(); });
    };
    mountBesSection();
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-toggle-pause-bes-1"]')!.click(); });
    expect(actions.toggleBesContractPause).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-section-feedback"]')?.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    mountBesSection();
    await act(async () => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-settle-pend-1"]')!.click(); await Promise.resolve(); });
    expect(actions.settlePendingBesContribution).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    mountBesSection();
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-delete-bes-1"]')!.click(); });
    act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-delete-confirm-bes-1"]')!.click(); });
    expect(actions.removeBesContract).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="bes-section-feedback"]')?.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    // 2) BesContractDetailSheet dogrudan + 3) TradeEntryBesTab extra
    const onSettleDirect = vi.fn();
    mount(React.createElement(ActionToastProvider, null, React.createElement(BesContractDetailSheet, {
      contract: SAMPLE_CONTRACT, asOfDate: "2026-12-20", balances: { participantTry: "10000.00", stateTry: "2000.00", totalTry: "12000.00" },
      pendingItems: [SAMPLE_PENDING], onClose: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onTogglePause: vi.fn(),
      onOpenOpening: vi.fn(), onOpenExtra: vi.fn(), onOpenAllocation: vi.fn(), onSettlePending: onSettleDirect,
    })));
    await act(async () => { document.body.querySelector<HTMLButtonElement>('[data-testid="bes-settle-pend-1"]')!.click(); await Promise.resolve(); });
    expect(onSettleDirect).not.toHaveBeenCalled(); expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);

    mount(React.createElement(ActionToastProvider, null, React.createElement(TradeEntryBesTab, { contracts: [SAMPLE_CONTRACT], actions: actions as never, onClose: vi.fn() })));
    setInputVal(document.body.querySelector<HTMLInputElement>('[data-testid="bes-extra-amount"]')!, "1500");
    await act(async () => { document.body.querySelector<HTMLFormElement>('[data-testid="bes-extra-form"]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); await Promise.resolve(); });
    expect(actions.addExtraBesContribution).not.toHaveBeenCalled(); expect(document.body.textContent).toContain(VERSION_STALE_BLOCK_MESSAGE);
  });

  it("KURTARMA-1: Bozuk kayit koruma kilidi + checking->red/kilit surer, current->temizler/kilit kalkar, stale->kapali/bant gorunur", () => {
    const CORRUPT_RAW = "{corrupt-json-payload";
    window.localStorage.setItem("kendi_rotan_state_v1", CORRUPT_RAW);
    resetVersionSignalForTests("build-v1", { initialCheckCompleted: false });
    markVersionChecking("build-old");

    let storeApi: ReturnType<typeof usePortfolioStore> | null = null;
    const toasts: string[] = [];
    function RecoveryHarness() {
      const store = usePortfolioStore();
      const fb = useDashboardFeedbackActions(store, (m) => toasts.push(m));
      const [sig, setSig] = React.useState(getVersionSignalSnapshot);
      React.useEffect(() => subscribeVersionSignal(setSig), []);
      storeApi = store;
      return React.createElement(React.Fragment, null,
        sig.status === "stale" ? React.createElement(VersionUpdateBanner, { hasOpenDraft: false, onReload: vi.fn() }) : null,
        React.createElement(ToolsDataImportGroup, { state: store.state, onCommitBulkAssets: fb.addBulkAssets, onResetToDemo: fb.resetToDemo, onClearAll: fb.clearAllData }),
      );
    }
    const clickClear = () => {
      act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-btn"]')!.click(); });
      act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="tools-clear-all-confirm"]')!.click(); });
    };

    mount(React.createElement(RecoveryHarness));
    expect(storeApi!.storageProtectionLocked).toBe(true); expect(document.body.querySelector('[data-testid="version-update-banner"]')).toBeNull();
    clickClear();
    expect(toasts).toContain(VERSION_CHECKING_BLOCK_MESSAGE); expect(storeApi!.storageProtectionLocked).toBe(true);
    expect(window.localStorage.getItem("kendi_rotan_state_v1")).toBe(CORRUPT_RAW);

    act(() => { resolveVersionCurrent(); });
    expect(document.body.querySelector('[data-testid="version-update-banner"]')).toBeNull();
    clickClear();
    expect(storeApi!.storageProtectionLocked).toBe(false); expect(window.localStorage.getItem("kendi_rotan_state_v1")).not.toBe(CORRUPT_RAW);

    unmount();
    window.localStorage.setItem("kendi_rotan_state_v1", CORRUPT_RAW);
    resetVersionSignalForTests("build-v1", { initialCheckCompleted: false });
    markVersionStale("build-v2");
    toasts.length = 0;
    mount(React.createElement(RecoveryHarness));
    expect(storeApi!.storageProtectionLocked).toBe(true); expect(document.body.querySelector('[data-testid="version-update-banner"]')).not.toBeNull();
    clickClear();
    expect(toasts).toContain(VERSION_STALE_BLOCK_MESSAGE); expect(storeApi!.storageProtectionLocked).toBe(true);
    expect(window.localStorage.getItem("kendi_rotan_state_v1")).toBe(CORRUPT_RAW);
  });
});
