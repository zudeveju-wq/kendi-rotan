// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { clearDriveSyncTracking, clearDriveWriteBrake, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { BesContractDetailSheet } from "@/components/portfolio/BesContractDetailSheet";
import { BesExtraContributionForm } from "@/components/portfolio/BesExtraContributionForm";
import { BesOpeningBalanceForm } from "@/components/portfolio/BesOpeningBalanceForm";
import { BesStateContributionUpdateForm } from "@/components/portfolio/BesStateContributionUpdateForm";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import type { BesContract, BesPendingContribution } from "@/core/finance";

vi.mock("@/components/portfolio/besUiHelpers", async () => {
  const actual = await vi.importActual<typeof import("@/components/portfolio/besUiHelpers")>("@/components/portfolio/besUiHelpers");
  return { ...actual, collectUnitPricesForSymbols: vi.fn(async () => ({ AFA: "10.00", AGK: "2.50" })) };
});
vi.mock("@/components/portfolio/besFundPrice", async () => {
  const actual = await vi.importActual<typeof import("@/components/portfolio/besFundPrice")>("@/components/portfolio/besFundPrice");
  return { ...actual, useBesFundPriceAutofill: vi.fn() };
});
vi.mock("@/components/dashboard/historicalFxClient", () => ({
  fetchHistoricalUsdTryRates: vi.fn(async () => ({ ratesByDate: new Map([["2026-12-01", "35.00"]]), failedDates: [], fetchedCount: 1 })),
}));
vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  trySilentAccessToken: vi.fn(async () => "mock-token"),
  generateDriveBackupFileId: vi.fn(async () => "gen-f28-id"),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  uploadBackupToDrive: vi.fn(async () => ({ id: "up-f28", modifiedTime: "2026-12-20T08:00:00.000Z" })),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

import * as historicalFxClient from "@/components/dashboard/historicalFxClient";
import * as besUiHelpers from "@/components/portfolio/besUiHelpers";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const CANCEL_TEXT = "Veriler başka bir sekmede güncellendi; işlem iptal edildi.";

const TEST_CONTRACT: BesContract = {
  id: "bes-1", provider: "Anadolu Hayat", label: "Emeklilik", startDate: "2022-01-01",
  retirementEligible: false, funds: [{ symbol: "AFA", weightPercent: "100.00" }],
  stateContributionMode: "FUND_UNIT", stateSymbol: "AGK",
  recurringPlan: {
    enabled: true, paused: false, amountTry: "5000.00", dayOfMonth: 10,
    paymentMethod: "BANK_ACCOUNT", settlementDays: 2, processedMonths: [],
  },
  portfolioId: "default",
};

const TEST_PENDING: BesPendingContribution = {
  id: "pend-1", contractId: "bes-1", kind: "EXTRA", idempotencyKey: "k-pend-1",
  amountTry: "3000.00", paymentDate: "2026-12-10", expectedSettlementDate: "2026-12-12",
  paymentMethod: "BANK_ACCOUNT", settlementDays: 2, status: "PENDING",
};

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

const WAIT_OPTS = { timeout: 2000 };

function simulateTabBUpdate(nextState: StoredAppState): void {
  const raw = JSON.stringify(nextState);
  window.localStorage.setItem(STORAGE_KEY, raw);
  window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: raw }));
}

function buildStateWithBesBalance(balanceTry: string): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
    besContracts: [{ ...TEST_CONTRACT, participantPrincipalTry: balanceTry }],
    holdings: [{
      id: "h-bes-1", symbol: "AFA", name: "BES AFA", assetClass: "FUND", subType: "EMEKLILIK", currency: "TRY",
      quantity: "6250", marketValueTry: balanceTry, costTry: balanceTry, portfolioId: "default", besContractId: "bes-1",
    }],
    cashflows: [], recurringTemplates: [],
  };
}

describe("KR-FIN-AY-02-EK · Bekleme Sonrası Yazma (F25-EK, F29) ve Otomatik Drive Gönderimi (F28)", () => {
  const roots: Root[] = [];

  const cleanups: Array<() => void> = [];
  function renderInStore(node: React.ReactElement) {
    let hydrated = false;
    function Listener() { hydrated = usePortfolioStore().hydrated; return null; }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(React.createElement(ActionToastProvider, null, React.createElement(Listener), node));
    });
    return { container, root, isHydrated: () => hydrated };
  }

  beforeEach(() => {
    window.localStorage.clear(); window.sessionStorage.clear();
    clearDriveSyncTracking(); clearDriveWriteBrake(); writeDriveAutoSyncEnabled(true);
    vi.clearAllMocks();
  });

  afterEach(async () => {
    for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) act(() => root.unmount());
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("T-F25-EK-1 (BesOpeningBalanceForm): fiyat beklerken B 62.500,00 yapar ve form kapanır; onSaveOpening çağrılmaz, depo 62.500,00 kalır", async () => {
    const stateA = buildStateWithBesBalance("40000.00");
    const stateB = buildStateWithBesBalance("62500.00");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    let resolvePrices!: (v: Record<string, string>) => void;
    vi.mocked(besUiHelpers.collectUnitPricesForSymbols).mockImplementationOnce(
      async () => new Promise<Record<string, string>>((res) => { resolvePrices = res; }),
    );
    cleanups.push(() => resolvePrices?.({ AFA: "10.00" }));
    const onSaveOpening = vi.fn();
    let setShowForm!: (v: boolean) => void;
    function Host() {
      const [open, setOpen] = React.useState(true);
      setShowForm = setOpen;
      return open ? React.createElement(BesOpeningBalanceForm, { contract: TEST_CONTRACT, onSaveOpening }) : null;
    }
    const { container, isHydrated } = renderInStore(React.createElement(Host));
    await vi.waitFor(() => expect(isHydrated()).toBe(true), WAIT_OPTS);
    const input = container.querySelector('[data-testid="bes-opening-participant-total"]') as HTMLInputElement;
    act(() => { setNativeInputValue(input, "50000"); });
    const form = container.querySelector('[data-testid="bes-opening-form"]') as HTMLFormElement;
    act(() => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await vi.waitFor(() => expect(besUiHelpers.collectUnitPricesForSymbols).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); setShowForm(false); });

    resolvePrices({ AFA: "10.00" });
    await vi.waitFor(() => expect(container.textContent).toContain(CANCEL_TEXT), WAIT_OPTS);

    expect(onSaveOpening).not.toHaveBeenCalled();
    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect(persisted.holdings[0]?.marketValueTry).toBe("62500.00");
  });

  it("T-F25-EK-2 (BesContractDetailSheet): bekleyen katkı onayı fiyat beklerken benimseme; onSettlePending çağrılmaz", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildStateWithBesBalance("40000.00")));
    const stateB = buildStateWithBesBalance("62500.00");
    let resolvePrices!: (v: Record<string, string>) => void;
    vi.mocked(besUiHelpers.collectUnitPricesForSymbols).mockImplementationOnce(
      async () => new Promise<Record<string, string>>((res) => { resolvePrices = res; }),
    );
    cleanups.push(() => resolvePrices?.({ AFA: "10.00", AGK: "2.50" }));
    const onSettlePending = vi.fn();
    let setShowSheet!: (v: boolean) => void;
    function Host() {
      const [open, setOpen] = React.useState(true);
      setShowSheet = setOpen;
      return open
        ? React.createElement(BesContractDetailSheet, {
            contract: TEST_CONTRACT, asOfDate: "2026-12-20",
            balances: { participantTry: "50000.00", stateTry: "10000.00", totalTry: "60000.00" },
            pendingItems: [TEST_PENDING], onClose: () => setOpen(false),
            onEdit: vi.fn(), onDelete: vi.fn(), onTogglePause: vi.fn(),
            onOpenOpening: vi.fn(), onOpenExtra: vi.fn(), onOpenAllocation: vi.fn(), onSettlePending,
          })
        : null;
    }
    const { container, isHydrated } = renderInStore(React.createElement(Host));
    await vi.waitFor(() => expect(isHydrated()).toBe(true), WAIT_OPTS);
    const settleBtn = document.querySelector('[data-testid="bes-settle-pend-1"]') as HTMLButtonElement;
    act(() => { settleBtn.click(); });
    await vi.waitFor(() => expect(besUiHelpers.collectUnitPricesForSymbols).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); setShowSheet(false); });

    resolvePrices({ AFA: "10.00", AGK: "2.50" });
    await vi.waitFor(() => expect(container.textContent).toContain(CANCEL_TEXT), WAIT_OPTS);

    expect(onSettlePending).not.toHaveBeenCalled();
  });

  it("T-F25-EK-3 (BesStateContributionUpdateForm): devlet katkısı fiyat beklerken benimseme; onSaveStateUpdate çağrılmaz", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildStateWithBesBalance("40000.00")));
    const stateB = buildStateWithBesBalance("62500.00");
    let resolvePrices!: (v: Record<string, string>) => void;
    vi.mocked(besUiHelpers.collectUnitPricesForSymbols).mockImplementationOnce(
      async () => new Promise<Record<string, string>>((res) => { resolvePrices = res; }),
    );
    cleanups.push(() => resolvePrices?.({ AGK: "2.50" }));
    const onSaveStateUpdate = vi.fn();
    const { container, isHydrated } = renderInStore(
      React.createElement(BesStateContributionUpdateForm, {
        contract: TEST_CONTRACT, currentStateTry: "12000.00", onSaveStateUpdate,
      }),
    );
    await vi.waitFor(() => expect(isHydrated()).toBe(true), WAIT_OPTS);
    const trackCheckbox = container.querySelector('[data-testid="bes-state-update-include-state"]') as HTMLInputElement;
    act(() => { trackCheckbox.click(); });
    const form = container.querySelector('[data-testid="bes-state-update-form"]') as HTMLFormElement;
    act(() => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await vi.waitFor(() => expect(besUiHelpers.collectUnitPricesForSymbols).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });

    resolvePrices({ AGK: "2.50" });
    await vi.waitFor(() => expect(container.textContent).toContain(CANCEL_TEXT), WAIT_OPTS);

    expect(onSaveStateUpdate).not.toHaveBeenCalled();
  });

  it("T-F25-EK-4 (BesExtraContributionForm): anında ek katkı fiyat beklerken benimseme; onSubmitExtra çağrılmaz", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildStateWithBesBalance("40000.00")));
    const stateB = buildStateWithBesBalance("62500.00");
    let resolvePrices!: (v: Record<string, string>) => void;
    vi.mocked(besUiHelpers.collectUnitPricesForSymbols).mockImplementationOnce(
      async () => new Promise<Record<string, string>>((res) => { resolvePrices = res; }),
    );
    cleanups.push(() => resolvePrices?.({ AFA: "10.00", AGK: "2.50" }));
    const onSubmitExtra = vi.fn();
    const { container, isHydrated } = renderInStore(
      React.createElement(BesExtraContributionForm, {
        contracts: [TEST_CONTRACT], lockedContractId: TEST_CONTRACT.id, onSubmitExtra,
      }),
    );
    await vi.waitFor(() => expect(isHydrated()).toBe(true), WAIT_OPTS);
    const amountInput = container.querySelector('[data-testid="bes-extra-amount"]') as HTMLInputElement;
    act(() => { setNativeInputValue(amountInput, "4000"); });
    const settleCheckbox = container.querySelector('[data-testid="bes-extra-settle-now"]') as HTMLInputElement;
    act(() => { settleCheckbox.click(); });
    const submitBtn = container.querySelector('[data-testid="bes-extra-submit"]') as HTMLButtonElement;
    act(() => { submitBtn.click(); });
    await vi.waitFor(() => expect(besUiHelpers.collectUnitPricesForSymbols).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });

    resolvePrices({ AFA: "10.00", AGK: "2.50" });
    await vi.waitFor(() => expect(container.textContent).toContain(CANCEL_TEXT), WAIT_OPTS);

    expect(onSubmitExtra).not.toHaveBeenCalled();
  });

  it("T-F28 (runDriveAutoPush): hazırlık beklerken benimseme → uploadBackupToDrive çağrılmaz; sonraki tur yeni durumu gönderir", async () => {
    const stateA: StoredAppState = {
      ...createDefaultState(),
      version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
      holdings: [], recurringTemplates: [],
      cashflows: [{ id: "cf-a-f28", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "1000.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "A" }],
    };
    const stateB: StoredAppState = {
      ...stateA,
      cashflows: [{ id: "cf-b-f28", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "7700.00", currency: "TRY", flowDate: "2026-12-02", isRecurring: false, note: "B" }],
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));
    const { isHydrated } = renderInStore(React.createElement("div"));
    await vi.waitFor(() => expect(isHydrated()).toBe(true), WAIT_OPTS);

    let resolveInspect!: (v: unknown) => void;
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockImplementationOnce(
      async () => new Promise((res) => { resolveInspect = res; }) as never,
    );
    cleanups.push(() => resolveInspect?.({ kind: "empty" }));

    const firstPush = runDriveAutoPush(stateA, "mock-token");
    await vi.waitFor(() => expect(googleDriveBackup.inspectRemoteDriveBackupState).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });
    resolveInspect({ kind: "empty" });
    const firstResult = await firstPush;

    expect(firstResult.pushed).toBe(false);
    expect(firstResult.needsFollowUpPush).toBe(true);
    expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValueOnce({ kind: "empty" } as never);
    const secondResult = await runDriveAutoPush(stateB, "mock-token");
    expect(secondResult.pushed).toBe(true);
    expect(googleDriveBackup.uploadBackupToDrive).toHaveBeenCalledTimes(1);
    const uploadedPkg = vi.mocked(googleDriveBackup.uploadBackupToDrive).mock.calls[0]?.[1] as { payload?: StoredAppState };
    expect(uploadedPkg?.payload?.cashflows.map((c) => c.id)).toEqual(["cf-b-f28"]);
  });

  it("T-F29 (SimpleCsvImportPanel): kur beklerken benimseme → onCommitImportedTransactions çağrılmaz, depo B, önizleme açık kalır", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildStateWithBesBalance("40000.00")));
    const stateB = buildStateWithBesBalance("62500.00");

    let resolveFx!: (v: { ratesByDate: Map<string, string>; failedDates: string[]; fetchedCount: number }) => void;
    vi.mocked(historicalFxClient.fetchHistoricalUsdTryRates).mockImplementationOnce(
      async () => new Promise((res) => { resolveFx = res; }),
    );
    cleanups.push(() => resolveFx?.({ ratesByDate: new Map([["2026-12-01", "35.20"]]), failedDates: [], fetchedCount: 1 }));

    const onCommitImportedTransactions = vi.fn();
    const { container, isHydrated } = renderInStore(
      React.createElement(SimpleCsvImportPanel, {
        initialCsvText: "Sembol;Adet;Birim Fiyat;Tarih\nTHYAO;10;300;2026-12-01",
        onCommitImportedTransactions,
      }),
    );
    await vi.waitFor(() => expect(isHydrated()).toBe(true), WAIT_OPTS);

    const commitBtn = container.querySelector('[data-testid="csv-commit-button"]') as HTMLButtonElement;
    expect(commitBtn.disabled).toBe(false);
    act(() => { commitBtn.click(); });
    await vi.waitFor(() => expect(historicalFxClient.fetchHistoricalUsdTryRates).toHaveBeenCalledTimes(1), WAIT_OPTS);

    act(() => { simulateTabBUpdate(stateB); });

    resolveFx({ ratesByDate: new Map([["2026-12-01", "35.20"]]), failedDates: [], fetchedCount: 1 });
    await vi.waitFor(() => expect(container.textContent).toContain(CANCEL_TEXT), WAIT_OPTS);

    expect(onCommitImportedTransactions).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="csv-live-preview"]')).not.toBeNull();
    const rawPersisted = window.localStorage.getItem(STORAGE_KEY);
    expect(rawPersisted).not.toBeNull();
    expect(rawPersisted).not.toContain("THYAO");
    const persisted = parseStoredAppState(rawPersisted!, createDefaultState());
    const expectedB = parseStoredAppState(JSON.stringify(stateB), createDefaultState());
    expect(persisted).toEqual(expectedB);
    expect(persisted?.holdings.some((h) => h.symbol === "THYAO")).toBe(false);
    expect(persisted?.holdings.map((h) => h.symbol)).toEqual(["AFA"]);
  });
});
