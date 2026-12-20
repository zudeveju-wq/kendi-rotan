// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRIVE_PENDING_INTENT_STORAGE_KEY, savePendingDriveIntent } from "@/components/backup/backupUiHelpers";
import { clearDriveSyncTracking, clearDriveWriteBrake, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { buildSemanticRestoreSignature, computeSemanticStateFingerprint } from "@/components/backup/redirectRestoreFingerprint";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";

vi.mock("@/lib/backup/googleDriveBackup", () => ({
  isGoogleDriveConfigured: vi.fn(() => true),
  isEmbeddedWebView: vi.fn(() => false),
  loadGoogleIdentityScript: vi.fn(async () => undefined),
  trySilentAccessToken: vi.fn(async () => null),
  authorizeGoogleDrive: vi.fn(async () => ({ status: "redirecting" })),
  handleRedirectAuthCallback: vi.fn(async () => "redirect-token"),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  downloadBackupFromDrive: vi.fn(),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const CANCEL_RESTORE_MSG = "Veriler başka bir sekmede güncellendi; önizleme iptal edildi. Yedeği yeniden açın.";
const CANCEL_REDIRECT_MSG = "Veriler başka bir sekmede güncellendi; geri yükleme iptal edildi. Yedeği yeniden açın.";

function buildState(cashflowId?: string, amount = "1500.00"): StoredAppState {
  return {
    ...createDefaultState(),
    version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
    holdings: [], recurringTemplates: [], netWorthSnapshots: [],
    cashflows: cashflowId
      ? [{ id: cashflowId, flowType: "FIXED_EXPENSE", category: "HOUSING", amount, currency: "TRY", flowDate: "2026-12-05", isRecurring: false, note: cashflowId }]
      : [],
  };
}

function buildSnapshotOnlyState(netWorth: string | null): StoredAppState {
  return { ...buildState(), netWorthSnapshots: netWorth ? [{ month: "2026-12", netWorth, currency: "TRY", fingerprint: `fp-${netWorth}` }] : [] };
}

function simulateTabBUpdate(nextState: StoredAppState): void {
  const raw = JSON.stringify(nextState);
  window.localStorage.setItem(STORAGE_KEY, raw);
  window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: raw }));
}

function readNormalizedStorage(): StoredAppState | null {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw ? parseStoredAppState(raw, createDefaultState()) : null;
}

const WAIT_OPTS = { timeout: 2000 };

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let settled = false;
  const promise = new Promise<T>((res) => { resolve = (v) => { settled = true; res(v); }; });
  return { promise, resolve, get settled() { return settled; } };
}

describe("KR-FIN-AY-02-EK3 · F34/F35/F36/F37 ve İmza Koruma Testi (T-SIG-GUARD)", () => {
  const roots: Root[] = [];
  const originalDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);

  function mountHarness(onRestoreOverride?: (next: Partial<StoredAppState>) => boolean | void) {
    let latestStore!: ReturnType<typeof usePortfolioStore>;
    let latestAutoSync!: ReturnType<typeof useDriveAutoSync>;
    let latestBackup!: ReturnType<typeof useDriveAndFileBackup>;
    function Harness() {
      const store = usePortfolioStore();
      const restoreFn = onRestoreOverride ?? store.restoreState;
      const autoSync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked, onRestoreState: restoreFn, active: true,
      });
      const backup = useDriveAndFileBackup(store.state, restoreFn, autoSync, store.storageProtectionLocked);
      latestStore = store;
      latestAutoSync = autoSync;
      latestBackup = backup;
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => { root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness))); });
    return {
      get store() { return latestStore; },
      get autoSync() { return latestAutoSync; },
      get backup() { return latestBackup; },
      unmount() { act(() => root.unmount()); },
    };
  }

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/ayarlar");
    clearDriveSyncTracking();
    clearDriveWriteBrake();
    writeDriveAutoSyncEnabled(false);
    vi.clearAllMocks();
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockResolvedValue(null);
    vi.mocked(googleDriveBackup.authorizeGoogleDrive).mockResolvedValue({ status: "redirecting" });
    vi.mocked(googleDriveBackup.handleRedirectAuthCallback).mockResolvedValue("redirect-token");
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({ kind: "empty" } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockReset();
  });

  const cleanups: Array<() => void> = [];
  afterEach(async () => {
    for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) {
      try { act(() => root.unmount()); } catch { /* ignore */ }
    }
    vi.clearAllMocks();
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/ayarlar");
    document.body.innerHTML = "";
  });

  it("T-F34: runDriveIntent('restore') SHA-256 beklerken B benimsenir; niyet yazılmaz, yönlendirme/geri yükleme iptal edilir", async () => {
    const stateA = buildState("cf-a-f34", "1500.00");
    const stateB = buildState("cf-b-f34", "9200.00");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    const digestGate = createDeferred<ArrayBuffer>();
    cleanups.push(() => { if (!digestGate.settled) digestGate.resolve(new Uint8Array(32).fill(0xab).buffer); });
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementationOnce(async () => digestGate.promise);

    const onRestoreSpy = vi.fn(() => true);
    const app = mountHarness(onRestoreSpy);
    await vi.waitFor(() => expect(app.store.hydrated).toBe(true), WAIT_OPTS);

    act(() => { app.backup.handleDriveRestore(); });
    await vi.waitFor(() => expect(digestSpy).toHaveBeenCalledTimes(1), WAIT_OPTS);
    act(() => { simulateTabBUpdate(stateB); });
    digestGate.resolve(new Uint8Array(32).fill(0xab).buffer);
    await vi.waitFor(() => { expect(app.backup.errorMsg).toBe(CANCEL_RESTORE_MSG); expect(app.backup.busyAction).toBeNull(); }, WAIT_OPTS);

    expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toBeNull();
    expect(googleDriveBackup.authorizeGoogleDrive).not.toHaveBeenCalled();
    expect(onRestoreSpy).not.toHaveBeenCalled();
    expect(readNormalizedStorage()).toEqual(parseStoredAppState(JSON.stringify(stateB), createDefaultState()));
  });

  it("T-F35: runLoadNewerRemoteBackup sessiz token beklerken B kasayı boşaltır; yönlendirme ve niyet iptal edilir, depo B kalır", async () => {
    const stateA = buildState("cf-a-f35", "1500.00");
    const stateBEmpty = buildState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    const tokenGate = createDeferred<string | null>();
    cleanups.push(() => { if (!tokenGate.settled) tokenGate.resolve(null); });
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockImplementationOnce(async () => tokenGate.promise);

    const onRestoreSpy = vi.fn(() => true);
    const app = mountHarness(onRestoreSpy);
    await vi.waitFor(() => expect(app.store.hydrated).toBe(true), WAIT_OPTS);

    let loadPromise!: Promise<void>;
    act(() => { loadPromise = app.autoSync.loadNewerRemoteBackup(); });
    await vi.waitFor(() => expect(googleDriveBackup.trySilentAccessToken).toHaveBeenCalled(), WAIT_OPTS);
    act(() => { simulateTabBUpdate(stateBEmpty); });
    tokenGate.resolve(null);
    await act(async () => { await loadPromise; });
    await vi.waitFor(() => expect(app.autoSync.remoteActionError).toBe(CANCEL_RESTORE_MSG), WAIT_OPTS);

    expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toBeNull();
    expect(googleDriveBackup.authorizeGoogleDrive).not.toHaveBeenCalled();
    expect(onRestoreSpy).not.toHaveBeenCalled();
    expect(readNormalizedStorage()).toEqual(parseStoredAppState(JSON.stringify(stateBEmpty), createDefaultState()));
  });

  it("T-F36: yönlendirme dönüşünde parmak izi SHA-256 beklerken B benimsenir; geri yükleme iptal edilir, depo B kalır", async () => {
    const stateA = buildState("cf-a-f36", "1500.00");
    const stateB = buildState("cf-b-f36", "8800.00");
    const envelope = await createBackupEnvelope(buildState("cf-drv-f36", "300.00"));
    const fpA = await computeSemanticStateFingerprint(stateA);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));
    savePendingDriveIntent("restore", Date.now(), { stateFingerprint: fpA });

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "standard_plain", metadata: { id: "file-f36", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256, hasEncryptedHistory: false, previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);

    const digestGate = createDeferred<void>();
    cleanups.push(() => { if (!digestGate.settled) digestGate.resolve(); });
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementationOnce(async (algo, data) => {
      const realDigest = await originalDigest(algo, data);
      await digestGate.promise;
      return realDigest;
    });

    window.history.replaceState({}, "", "/ayarlar?code=oauth-code&state=oauth-state");
    const onRestoreSpy = vi.fn(() => true);
    const app = mountHarness(onRestoreSpy);
    await vi.waitFor(() => expect(digestSpy).toHaveBeenCalledTimes(1), WAIT_OPTS);
    act(() => { simulateTabBUpdate(stateB); });
    digestGate.resolve();
    await vi.waitFor(() => { expect(app.backup.errorMsg).toBe(CANCEL_REDIRECT_MSG); expect(app.backup.busyAction).toBeNull(); }, WAIT_OPTS);

    expect(onRestoreSpy).not.toHaveBeenCalled();
    expect(googleDriveBackup.downloadBackupFromDrive).not.toHaveBeenCalled();
    expect(readNormalizedStorage()).toEqual(parseStoredAppState(JSON.stringify(stateB), createDefaultState()));
  });

  it.each([
    { label: "T-F37a (silme)", nextNetWorth: null },
    { label: "T-F37b (100,00 -> 200,00)", nextNetWorth: "200.00" },
  ])("$label: yalnız netWorthSnapshots içeren kasada B değişikliği yönlendirme dönüşünde iptal ettirir", async ({ nextNetWorth }) => {
    const stateA = buildSnapshotOnlyState("100.00");
    const stateB = buildSnapshotOnlyState(nextNetWorth);
    const envelope = await createBackupEnvelope(buildSnapshotOnlyState("500.00"));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));

    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({
      kind: "standard_plain", metadata: { id: "file-f37", modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256, hasEncryptedHistory: false, previousVersions: [],
    } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);

    const beforeRedirect = mountHarness();
    await vi.waitFor(() => expect(beforeRedirect.store.hydrated).toBe(true), WAIT_OPTS);
    act(() => { beforeRedirect.backup.handleDriveRestore(); });
    await vi.waitFor(() => {
      expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).not.toBeNull();
      expect(beforeRedirect.backup.busyAction).toBeNull();
    }, WAIT_OPTS);
    beforeRedirect.unmount();

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateB));
    window.history.replaceState({}, "", "/ayarlar?code=oauth-code&state=oauth-state");
    const onRestoreSpy = vi.fn(() => true);
    const afterRedirect = mountHarness(onRestoreSpy);
    await vi.waitFor(() => { expect(afterRedirect.backup.errorMsg).toBe(CANCEL_REDIRECT_MSG); expect(afterRedirect.backup.busyAction).toBeNull(); }, WAIT_OPTS);

    expect(onRestoreSpy).not.toHaveBeenCalled();
    expect(readNormalizedStorage()).toEqual(parseStoredAppState(JSON.stringify(stateB), createDefaultState()));
  });

  it("T-SIG-GUARD: StoredAppState üst düzey anahtarlarının tamamı ya imzada değişiklik yaratır ya da çıkarma listesindedir", () => {
    const fullState: Required<StoredAppState> = {
      version: 1, deviceId: "11111111-1111-4111-8111-111111111111", vaultVersion: 3,
      syncedVaultDeviceId: "22222222-2222-4222-8222-222222222222", isDemoData: false,
      displayCurrency: "TRY", usdTryRate: "35.00",
      portfolios: [{ id: "default", name: "Ana", createdAt: "2026-01-01", portfolioType: "genel" }],
      holdings: [{ id: "h-1", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "3000.00", costTry: "2500.00", portfolioId: "default" }],
      cashflows: [{ id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "1000.00", currency: "TRY", flowDate: "2026-12-01" }],
      customCashflowCategories: [{ id: "cat-1", name: "Özel", flow: "EXPENSE", color: "#123456", createdAt: "2026-12-01T00:00:00.000Z" }],
      recurringTemplates: [], dividends: [],
      besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "300000.00" },
      besBasketTemplate: { funds: [{ symbol: "AFA", weightPercent: "100.00" }], includeStateContribution: true, stateSymbol: "AGK" },
      besContracts: [], besPendingContributions: [], termDeposits: [], debts: [],
      includeDebtsInNetWorth: true, netWorthSnapshots: [{ month: "2026-12", netWorth: "100.00", currency: "TRY", fingerprint: "fp-100" }],
      quickEntries: [], deletedRecords: { "holding:h-del": "2026-12-01T00:00:00.000Z" },
      fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    };

    const allowedExcludedKeys = new Set(["version", "deviceId", "vaultVersion", "syncedVaultDeviceId", "usdTryRate"]);
    const mutations: Record<keyof StoredAppState, unknown> = {
      version: 2, deviceId: "99999999-9999-4999-8999-999999999999", vaultVersion: 99,
      syncedVaultDeviceId: "88888888-8888-4888-8888-888888888888", isDemoData: true,
      displayCurrency: "USD", usdTryRate: "42.50",
      portfolios: [{ id: "default", name: "Değişti", createdAt: "2026-01-01", portfolioType: "genel" }],
      holdings: [], cashflows: [], customCashflowCategories: [],
      recurringTemplates: [{ id: "rt-1", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "100.00", currency: "TRY", dayOfMonth: 5, startMonth: "2026-01", active: true }],
      dividends: [{ id: "div-1", symbol: "THYAO.IS", amount: "50.00", currency: "TRY", payDate: "2026-12-01" }],
      besSettings: { tenureYears: "10", isRetired: true, annualGrossMinimumWage: "300000.00" },
      besBasketTemplate: null,
      besContracts: [{ id: "bes-1", provider: "Test", label: "BES", startDate: "2022-01-01", retirementEligible: false, funds: [{ symbol: "AFA", weightPercent: "100.00" }], stateContributionMode: "FUND_UNIT", stateSymbol: "AGK", recurringPlan: { enabled: false, paused: false, amountTry: "0", dayOfMonth: 1, paymentMethod: "BANK_ACCOUNT", settlementDays: 2, processedMonths: [] }, portfolioId: "default" }],
      besPendingContributions: [{ id: "p-1", contractId: "bes-1", kind: "EXTRA", idempotencyKey: "k-1", amountTry: "100.00", paymentDate: "2026-12-01", expectedSettlementDate: "2026-12-03", paymentMethod: "BANK_ACCOUNT", settlementDays: 2, status: "PENDING" }],
      termDeposits: [{ id: "td-1", bankName: "Banka", label: "Vadeli", principal: "1000.00", currency: "TRY", annualGrossRatePercent: "45.00", startDate: "2026-12-01", maturityDate: "2027-01-01", dayCount: 31, withholdingRatePercent: "15.00", status: "ACTIVE" }],
      debts: [{ id: "d-1", label: "Kredi", kind: "LOAN", remainingPrincipal: "5000.00", currency: "TRY", updatedAt: "2026-12-01" }],
      includeDebtsInNetWorth: false,
      netWorthSnapshots: [{ month: "2026-12", netWorth: "200.00", currency: "TRY", fingerprint: "fp-200" }],
      quickEntries: [{ id: "qe-1", holdingId: "h-1", kind: "CASH_ADD", amount: "100.00", tradeDate: "2026-12-01", quantity: "1", unitPrice: "100.00", fxAtTradeDate: "35.00", costTry: "100.00", costUsdHistorical: "2.86" }],
      deletedRecords: {},
      fireSettings: { annualExpense: "600000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
    };

    const baseSig = buildSemanticRestoreSignature(fullState);
    for (const key of Object.keys(fullState) as (keyof StoredAppState)[]) {
      const mutatedSig = buildSemanticRestoreSignature({ ...fullState, [key]: mutations[key] } as StoredAppState);
      if (allowedExcludedKeys.has(key)) {
        expect(mutatedSig, `Çıkarılan alan '${key}' imzayı değiştirmemeli`).toBe(baseSig);
      } else {
        expect(mutatedSig, `Kullanıcı alanı '${key}' imzada değişiklik yaratmalı`).not.toBe(baseSig);
      }
    }
  });
});
