// @vitest-environment happy-dom
/**
 * Kapsam notu: Seçili bekleme noktaları; ağ sınırındaki iç beklemeler
 * (PKCE, yükleme paketi doğrulaması, sürüm hazırlığı) kapsam dışı — KR-FIN-AY-03 borcu.
 */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRIVE_PENDING_INTENT_STORAGE_KEY, savePendingDriveIntent } from "@/components/backup/backupUiHelpers";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import { clearDriveSyncTracking, clearDriveWriteBrake, writeDriveAutoSyncEnabled } from "@/components/backup/driveAutoSyncState";
import { computeSemanticStateFingerprint } from "@/components/backup/redirectRestoreFingerprint";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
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
import { createBackupEnvelope } from "@/lib/backup/backupEnvelope";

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
  loadGoogleIdentityScript: vi.fn(async () => undefined),
  trySilentAccessToken: vi.fn(async () => null),
  authorizeGoogleDrive: vi.fn(async () => ({ status: "authorized" as const, accessToken: "popup-token" })),
  handleRedirectAuthCallback: vi.fn(async () => "redirect-token"),
  generateDriveBackupFileId: vi.fn(async () => "gen-id-wp"),
  inspectRemoteDriveBackupState: vi.fn(async () => ({ kind: "empty" })),
  downloadBackupFromDrive: vi.fn(),
  uploadBackupToDrive: vi.fn(async () => ({ id: "up-wp", modifiedTime: "2026-12-20T08:00:00.000Z" })),
  GoogleDriveError: class extends Error {
    code: string;
    constructor(code: string, msg: string) { super(msg); this.code = code; }
  },
}));

import * as historicalFxClient from "@/components/dashboard/historicalFxClient";
import * as besUiHelpers from "@/components/portfolio/besUiHelpers";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const CANCEL_RESTORE = "Veriler başka bir sekmede güncellendi; önizleme iptal edildi. Yedeği yeniden açın.";
const CANCEL_REDIRECT = "Veriler başka bir sekmede güncellendi; geri yükleme iptal edildi. Yedeği yeniden açın.";
const CANCEL_BACKUP = "Veriler başka bir sekmede güncellendi; yedekleme iptal edildi. Yedeği yeniden başlatın.";
const CANCEL_ACTION = "Veriler başka bir sekmede güncellendi; işlem iptal edildi.";

const BES_CONTRACT: BesContract = {
  id: "bes-wp", provider: "Anadolu Hayat", label: "Emeklilik", startDate: "2022-01-01",
  retirementEligible: false, funds: [{ symbol: "AFA", weightPercent: "100.00" }],
  stateContributionMode: "FUND_UNIT", stateSymbol: "AGK",
  recurringPlan: { enabled: true, paused: false, amountTry: "5000.00", dayOfMonth: 10, paymentMethod: "BANK_ACCOUNT", settlementDays: 2, processedMonths: [] },
  portfolioId: "default",
};
const BES_PENDING: BesPendingContribution = {
  id: "pend-wp", contractId: "bes-wp", kind: "EXTRA", idempotencyKey: "k-wp-1",
  amountTry: "3000.00", paymentDate: "2026-12-10", expectedSettlementDate: "2026-12-12",
  paymentMethod: "BANK_ACCOUNT", settlementDays: 2, status: "PENDING",
};

const makeState = (tag: string, amount: string): StoredAppState => ({
  ...createDefaultState(),
  version: 1, isDemoData: false, deviceId: "11111111-1111-4111-8111-111111111111", usdTryRate: "35.00",
  holdings: [], recurringTemplates: [], netWorthSnapshots: [],
  cashflows: [{ id: `cf-${tag}`, flowType: "FIXED_EXPENSE", category: "HOUSING", amount, currency: "TRY", flowDate: "2026-12-05", isRecurring: false, note: tag }],
});
const makeGate = <T,>() => {
  let resolve!: (v: T) => void;
  let entered = false;
  let settled = false;
  const promise = new Promise<T>((res) => { resolve = (v) => { settled = true; res(v); }; });
  return { wait: () => { entered = true; return promise; }, get entered() { return entered; }, get settled() { return settled; }, resolve };
};
const WAIT_OPTS = { timeout: 2000 };
const waitFor = (fn: () => void) => vi.waitFor(fn, WAIT_OPTS);
const adoptTabB = (nextState: StoredAppState) => {
  const raw = JSON.stringify(nextState);
  window.localStorage.setItem(STORAGE_KEY, raw);
  window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: raw }));
};
const readStorageNorm = () => {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw ? parseStoredAppState(raw, createDefaultState()) : null;
};
const assertReached = (spy: unknown, gate: { entered: boolean }, times?: number) => {
  if (times !== undefined) expect(spy).toHaveBeenCalledTimes(times); else expect(spy).toHaveBeenCalled();
  expect(gate.entered).toBe(true);
};
const setInput = (el: HTMLInputElement, val: string) => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
};

const WAIT_POINTS = [
  { id: "W01", flow: "Elle geri yükleme (popup)", waitPoint: "SHA-256 parmak izi" },
  { id: "W02", flow: "Elle geri yükleme (popup)", waitPoint: "OAuth token" },
  { id: "W03", flow: "Elle geri yükleme (popup)", waitPoint: "Drive indirme" },
  { id: "W04", flow: "Elle geri yükleme (yönlendirme)", waitPoint: "OAuth yönlendirme yetkilendirmesi" },
  { id: "W05", flow: "Yönlendirme dönüşü", waitPoint: "Dönüş SHA-256 parmak izi" },
  { id: "W06", flow: "Yönlendirme dönüşü", waitPoint: "Dönüş Drive indirme" },
  { id: "W07", flow: "Sürüm önizlemesi", waitPoint: "OAuth token" },
  { id: "W08", flow: "Sürüm önizlemesi", waitPoint: "Drive indirme" },
  { id: "W09", flow: "Otomatik daha yeni yedek", waitPoint: "Sessiz token" },
  { id: "W10", flow: "Otomatik daha yeni yedek", waitPoint: "SHA-256 parmak izi" },
  { id: "W11", flow: "Otomatik daha yeni yedek", waitPoint: "OAuth popup token" },
  { id: "W12", flow: "Otomatik daha yeni yedek", waitPoint: "Drive indirme" },
  { id: "W13", flow: "Elle yedek", waitPoint: "Yükleme hazırlığı (inspect)" },
  { id: "W14", flow: "Otomatik gönderim", waitPoint: "Sessiz token" },
  { id: "W15", flow: "Otomatik gönderim", waitPoint: "Yükleme hazırlığı (inspect)" },
  { id: "W16", flow: "BES açılış bakiyesi", waitPoint: "Fon birim fiyatı" },
  { id: "W17", flow: "BES bekleyen katkı onayı", waitPoint: "Fon birim fiyatı" },
  { id: "W18", flow: "BES devlet katkısı güncelleme", waitPoint: "Fon birim fiyatı" },
  { id: "W19", flow: "BES anında ek katkı", waitPoint: "Fon birim fiyatı" },
  { id: "W20", flow: "CSV içe aktarım", waitPoint: "Tarihsel USD/TRY kuru" },
  { id: "W21", flow: "Yönlendirme dönüşü", waitPoint: "Dönüş OAuth callback" },
] as const;

describe("KR-FIN-AY-02-EK4 · Seçili Bekleme Noktaları Benimseme Matrisi (21 Nokta)", () => {
  const roots: Root[] = [];
  const originalDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);

  function mountBackupHarness(onRestoreSpy: (next: Partial<StoredAppState>) => boolean | void) {
    let latestStore!: ReturnType<typeof usePortfolioStore>;
    let latestAutoSync!: ReturnType<typeof useDriveAutoSync>;
    let latestBackup!: ReturnType<typeof useDriveAndFileBackup>;
    function Harness() {
      const store = usePortfolioStore();
      const autoSync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        storageProtectionLocked: store.storageProtectionLocked, onRestoreState: onRestoreSpy, active: true,
      });
      latestStore = store;
      latestAutoSync = autoSync;
      latestBackup = useDriveAndFileBackup(store.state, onRestoreSpy, autoSync, store.storageProtectionLocked);
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => { root.render(React.createElement(ActionToastProvider, null, React.createElement(Harness))); });
    return { get store() { return latestStore; }, get autoSync() { return latestAutoSync; }, get backup() { return latestBackup; } };
  }

  function mountWithStore(node: React.ReactElement) {
    let hydrated = false;
    function StoreListener() { hydrated = usePortfolioStore().hydrated; return null; }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => { root.render(React.createElement(ActionToastProvider, null, React.createElement(StoreListener), node)); });
    return { container, isHydrated: () => hydrated };
  }

  beforeEach(() => {
    window.localStorage.clear(); window.sessionStorage.clear();
    window.history.replaceState({}, "", "/ayarlar");
    clearDriveSyncTracking(); clearDriveWriteBrake(); writeDriveAutoSyncEnabled(false);
    vi.clearAllMocks();
    vi.mocked(googleDriveBackup.trySilentAccessToken).mockResolvedValue(null);
    vi.mocked(googleDriveBackup.authorizeGoogleDrive).mockResolvedValue({ status: "authorized", accessToken: "popup-token" });
    vi.mocked(googleDriveBackup.handleRedirectAuthCallback).mockResolvedValue("redirect-token");
    vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue({ kind: "empty" } as never);
    vi.mocked(googleDriveBackup.uploadBackupToDrive).mockResolvedValue({ id: "up-wp", modifiedTime: "2026-12-20T08:00:00.000Z" } as never);
    vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockReset();
  });

  const cleanups: Array<() => void> = [];
  afterEach(async () => {
    for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) { try { act(() => root.unmount()); } catch { /* ignore */ } }
    vi.clearAllMocks();
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/ayarlar");
    document.body.innerHTML = "";
  });

  it.each(WAIT_POINTS)("$id · $flow — $waitPoint beklemesinde benimseme → yazma/yönlendirme/yükleme yok, depo B", async ({ id }) => {
    const stateA = makeState(`a-${id}`, "1000.00");
    const stateB = makeState(`b-${id}`, "9500.00");
    const expectedB = parseStoredAppState(JSON.stringify(stateB), createDefaultState());
    const envelope = await createBackupEnvelope(makeState(`drv-${id}`, "400.00"));
    const remoteStd = {
      kind: "standard_plain", metadata: { id: `file-${id}`, modifiedTime: "2026-12-19T18:00:00.000Z" },
      checksumSha256: envelope.checksumSha256, hasEncryptedHistory: false, previousVersions: [],
    } as never;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateA));
    const onRestoreSpy = vi.fn(() => true);
    const writeSpy = vi.fn();

    if (id === "W01") {
      const gate = makeGate<ArrayBuffer>();
      cleanups.push(() => { if (!gate.settled) gate.resolve(new Uint8Array(32).fill(1).buffer); });
      const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementationOnce(async () => gate.wait());
      const h = mountBackupHarness(onRestoreSpy);
      await waitFor(() => expect(h.store.hydrated).toBe(true));
      act(() => { h.backup.handleDriveRestore(); });
      await waitFor(() => assertReached(digestSpy, gate, 1));
      act(() => { adoptTabB(stateB); });
      gate.resolve(new Uint8Array(32).fill(1).buffer);
      await waitFor(() => { expect(h.backup.errorMsg).toBe(CANCEL_RESTORE); expect(h.backup.busyAction).toBeNull(); });
      expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toBeNull();
      expect(googleDriveBackup.authorizeGoogleDrive).not.toHaveBeenCalled();
      expect(onRestoreSpy).not.toHaveBeenCalled();
    } else if (id === "W04") {
      const expectedFpA = await computeSemanticStateFingerprint(stateA);
      const authGate = makeGate<{ status: "redirecting" }>();
      cleanups.push(() => { if (!authGate.settled) authGate.resolve({ status: "redirecting" }); });
      vi.mocked(googleDriveBackup.authorizeGoogleDrive).mockImplementationOnce(async () => authGate.wait());
      const h = mountBackupHarness(onRestoreSpy);
      await waitFor(() => expect(h.store.hydrated).toBe(true));
      act(() => { h.backup.handleDriveRestore(); });
      await waitFor(() => assertReached(googleDriveBackup.authorizeGoogleDrive, authGate, 1));
      act(() => { adoptTabB(stateB); });
      authGate.resolve({ status: "redirecting" });
      await waitFor(() => { expect(h.backup.busyAction).toBeNull(); expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).not.toBeNull(); });
      expect(onRestoreSpy).not.toHaveBeenCalled(); expect(googleDriveBackup.downloadBackupFromDrive).not.toHaveBeenCalled();
      expect(h.backup.pendingRestore).toBeNull();
      expect(JSON.parse(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY) as string)).toMatchObject({ intent: "restore", stateFingerprint: expectedFpA });
    } else if (id === "W02" || id === "W03" || id === "W07" || id === "W08") {
      vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue(remoteStd);
      const authGate = makeGate<{ status: "authorized"; accessToken: string }>(); const dlGate = makeGate<typeof envelope>();
      cleanups.push(() => { if (!authGate.settled) authGate.resolve({ status: "authorized", accessToken: "tok" }); if (!dlGate.settled) dlGate.resolve(envelope); });
      if (id === "W02" || id === "W07") {
        vi.mocked(googleDriveBackup.authorizeGoogleDrive).mockImplementationOnce(async () => authGate.wait());
        vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);
      } else vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async () => dlGate.wait());
      const h = mountBackupHarness(onRestoreSpy);
      await waitFor(() => expect(h.store.hydrated).toBe(true));
      act(() => { if (id === "W07" || id === "W08") h.backup.handlePreviewDriveVersion("file-ver-1"); else h.backup.handleDriveRestore(); });
      await waitFor(() => { if (id === "W02" || id === "W07") assertReached(googleDriveBackup.authorizeGoogleDrive, authGate, 1); else assertReached(googleDriveBackup.downloadBackupFromDrive, dlGate, 1); });
      act(() => { adoptTabB(stateB); });
      if (id === "W02" || id === "W07") authGate.resolve({ status: "authorized", accessToken: "tok" }); else dlGate.resolve(envelope);
      await waitFor(() => { expect(h.backup.errorMsg).toBe(CANCEL_RESTORE); expect(h.backup.busyAction).toBeNull(); });
      expect(onRestoreSpy).not.toHaveBeenCalled(); expect(h.backup.pendingRestore).toBeNull();
    } else if (id === "W05" || id === "W06" || id === "W21") {
      savePendingDriveIntent("restore", Date.now(), { stateFingerprint: await computeSemanticStateFingerprint(stateA) });
      vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockResolvedValue(remoteStd);
      const gate = makeGate<void>(); const dlGate = makeGate<typeof envelope>(); const oauthGate = makeGate<string>();
      cleanups.push(() => { if (!gate.settled) gate.resolve(); if (!dlGate.settled) dlGate.resolve(envelope); if (!oauthGate.settled) oauthGate.resolve("redirect-token"); });
      let digestSpy: unknown = null;
      if (id === "W21") { vi.mocked(googleDriveBackup.handleRedirectAuthCallback).mockImplementationOnce(async () => oauthGate.wait()); vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope); }
      else if (id === "W05") { digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementationOnce(async (a, d) => { const r = await originalDigest(a, d); await gate.wait(); return r; }); vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope); }
      else vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async () => dlGate.wait());
      window.history.replaceState({}, "", "/ayarlar?code=c&state=s");
      const h = mountBackupHarness(onRestoreSpy);
      await waitFor(() => { if (id === "W21") assertReached(googleDriveBackup.handleRedirectAuthCallback, oauthGate, 1); else if (id === "W05") assertReached(digestSpy, gate, 1); else assertReached(googleDriveBackup.downloadBackupFromDrive, dlGate, 1); });
      act(() => { adoptTabB(stateB); });
      if (id === "W21") oauthGate.resolve("redirect-token"); else if (id === "W05") gate.resolve(); else dlGate.resolve(envelope);
      await waitFor(() => { expect(h.backup.errorMsg).toBe(id === "W06" ? CANCEL_RESTORE : CANCEL_REDIRECT); expect(h.backup.busyAction).toBeNull(); });
      expect(onRestoreSpy).not.toHaveBeenCalled(); expect(h.backup.pendingRestore).toBeNull();
    } else if (id === "W09" || id === "W10" || id === "W11" || id === "W12") {
      const tokGate = makeGate<string | null>(); const shaGate = makeGate<ArrayBuffer>();
      const authGate = makeGate<{ status: "authorized"; accessToken: string }>(); const dlGate = makeGate<typeof envelope>();
      cleanups.push(() => { if (!tokGate.settled) tokGate.resolve(null); if (!shaGate.settled) shaGate.resolve(new Uint8Array(32).fill(2).buffer); if (!authGate.settled) authGate.resolve({ status: "authorized", accessToken: "pop" }); if (!dlGate.settled) dlGate.resolve(envelope); });
      let digestSpy: unknown = null;
      if (id === "W09") vi.mocked(googleDriveBackup.trySilentAccessToken).mockImplementationOnce(async () => tokGate.wait());
      if (id === "W10") digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementationOnce(async () => shaGate.wait());
      if (id === "W11") vi.mocked(googleDriveBackup.authorizeGoogleDrive).mockImplementationOnce(async () => authGate.wait());
      if (id === "W12") { vi.mocked(googleDriveBackup.trySilentAccessToken).mockResolvedValueOnce("silent-tok"); vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockImplementationOnce(async () => dlGate.wait()); }
      else vi.mocked(googleDriveBackup.downloadBackupFromDrive).mockResolvedValue(envelope);
      const h = mountBackupHarness(onRestoreSpy);
      await waitFor(() => expect(h.store.hydrated).toBe(true));
      let p!: Promise<void>; act(() => { p = h.autoSync.loadNewerRemoteBackup(); });
      await waitFor(() => { if (id === "W09") assertReached(googleDriveBackup.trySilentAccessToken, tokGate); if (id === "W10") assertReached(digestSpy, shaGate, 1); if (id === "W11") assertReached(googleDriveBackup.authorizeGoogleDrive, authGate, 1); if (id === "W12") assertReached(googleDriveBackup.downloadBackupFromDrive, dlGate, 1); });
      act(() => { adoptTabB(stateB); });
      if (id === "W09") tokGate.resolve(null); if (id === "W10") shaGate.resolve(new Uint8Array(32).fill(2).buffer);
      if (id === "W11") authGate.resolve({ status: "authorized", accessToken: "pop" }); if (id === "W12") dlGate.resolve(envelope);
      await act(async () => { await p; });
      await waitFor(() => expect(h.autoSync.remoteActionError).toBe(CANCEL_RESTORE));
      expect(onRestoreSpy).not.toHaveBeenCalled(); expect(h.autoSync.pendingRemotePreview).toBeNull();
      if (id === "W09" || id === "W10") { expect(window.sessionStorage.getItem(DRIVE_PENDING_INTENT_STORAGE_KEY)).toBeNull(); expect(googleDriveBackup.authorizeGoogleDrive).not.toHaveBeenCalled(); }
    } else if (id === "W13") {
      const inspectGate = makeGate<unknown>();
      cleanups.push(() => { if (!inspectGate.settled) inspectGate.resolve({ kind: "empty" }); });
      vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockImplementationOnce(async () => inspectGate.wait() as never);
      const h = mountBackupHarness(onRestoreSpy);
      await waitFor(() => expect(h.store.hydrated).toBe(true));
      act(() => { h.backup.handleDriveBackup(); });
      await waitFor(() => assertReached(googleDriveBackup.inspectRemoteDriveBackupState, inspectGate, 1));
      act(() => { adoptTabB(stateB); });
      inspectGate.resolve({ kind: "empty" });
      await waitFor(() => { expect(h.backup.errorMsg).toBe(CANCEL_BACKUP); expect(h.backup.busyAction).toBeNull(); });
      expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();
    } else if (id === "W14" || id === "W15") {
      writeDriveAutoSyncEnabled(true);
      const m = mountWithStore(React.createElement("div"));
      await waitFor(() => expect(m.isHydrated()).toBe(true));
      const tokGate = makeGate<string | null>(); const inspectGate = makeGate<unknown>();
      cleanups.push(() => { if (!tokGate.settled) tokGate.resolve("silent-tok"); if (!inspectGate.settled) inspectGate.resolve({ kind: "empty" }); });
      if (id === "W14") vi.mocked(googleDriveBackup.trySilentAccessToken).mockImplementationOnce(async () => tokGate.wait());
      else vi.mocked(googleDriveBackup.inspectRemoteDriveBackupState).mockImplementationOnce(async () => inspectGate.wait() as never);
      const p = runDriveAutoPush(stateA, id === "W14" ? undefined : "tok");
      await waitFor(() => { if (id === "W14") assertReached(googleDriveBackup.trySilentAccessToken, tokGate); else assertReached(googleDriveBackup.inspectRemoteDriveBackupState, inspectGate, 1); });
      act(() => { adoptTabB(stateB); });
      if (id === "W14") tokGate.resolve("silent-tok"); else inspectGate.resolve({ kind: "empty" });
      const res = await p;
      expect(res.pushed).toBe(false); expect(res.staleIgnored).toBe(true); expect(googleDriveBackup.uploadBackupToDrive).not.toHaveBeenCalled();
    } else if (id === "W16" || id === "W17" || id === "W18" || id === "W19") {
      const priceGate = makeGate<Record<string, string>>();
      cleanups.push(() => { if (!priceGate.settled) priceGate.resolve({ AFA: "10.00", AGK: "2.50" }); });
      vi.mocked(besUiHelpers.collectUnitPricesForSymbols).mockImplementationOnce(async () => priceGate.wait());
      const el =
        id === "W16" ? React.createElement(BesOpeningBalanceForm, { contract: BES_CONTRACT, onSaveOpening: writeSpy })
        : id === "W17" ? React.createElement(BesContractDetailSheet, {
            contract: BES_CONTRACT, asOfDate: "2026-12-20", balances: { participantTry: "50000.00", stateTry: "10000.00", totalTry: "60000.00" },
            pendingItems: [BES_PENDING], onClose: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onTogglePause: vi.fn(), onOpenOpening: vi.fn(), onOpenExtra: vi.fn(), onOpenAllocation: vi.fn(), onSettlePending: writeSpy,
          })
        : id === "W18" ? React.createElement(BesStateContributionUpdateForm, { contract: BES_CONTRACT, currentStateTry: "12000.00", onSaveStateUpdate: writeSpy })
        : React.createElement(BesExtraContributionForm, { contracts: [BES_CONTRACT], lockedContractId: BES_CONTRACT.id, onSubmitExtra: writeSpy });
      const { container, isHydrated } = mountWithStore(el);
      await waitFor(() => expect(isHydrated()).toBe(true));
      if (id === "W16") {
        act(() => { setInput(container.querySelector('[data-testid="bes-opening-participant-total"]') as HTMLInputElement, "50000"); });
        act(() => { (container.querySelector('[data-testid="bes-opening-form"]') as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
      } else if (id === "W17") { act(() => { (document.querySelector('[data-testid="bes-settle-pend-wp"]') as HTMLButtonElement).click(); }); }
      else if (id === "W18") {
        act(() => { (container.querySelector('[data-testid="bes-state-update-include-state"]') as HTMLInputElement).click(); });
        act(() => { (container.querySelector('[data-testid="bes-state-update-form"]') as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
      } else {
        act(() => { setInput(container.querySelector('[data-testid="bes-extra-amount"]') as HTMLInputElement, "4000"); });
        act(() => { (container.querySelector('[data-testid="bes-extra-settle-now"]') as HTMLInputElement).click(); });
        act(() => { (container.querySelector('[data-testid="bes-extra-submit"]') as HTMLButtonElement).click(); });
      }
      await waitFor(() => assertReached(besUiHelpers.collectUnitPricesForSymbols, priceGate, 1));
      act(() => { adoptTabB(stateB); });
      priceGate.resolve({ AFA: "10.00", AGK: "2.50" });
      await waitFor(() => expect(container.textContent).toContain(CANCEL_ACTION));
      expect(writeSpy).not.toHaveBeenCalled();
    } else if (id === "W20") {
      const fxGate = makeGate<{ ratesByDate: Map<string, string>; failedDates: string[]; fetchedCount: number }>();
      cleanups.push(() => { if (!fxGate.settled) fxGate.resolve({ ratesByDate: new Map([["2026-12-01", "35.20"]]), failedDates: [], fetchedCount: 1 }); });
      vi.mocked(historicalFxClient.fetchHistoricalUsdTryRates).mockImplementationOnce(async () => fxGate.wait());
      const { container, isHydrated } = mountWithStore(React.createElement(SimpleCsvImportPanel, { initialCsvText: "Sembol;Adet;Birim Fiyat;Tarih\nTHYAO;10;300;2026-12-01", onCommitImportedTransactions: writeSpy }));
      await waitFor(() => expect(isHydrated()).toBe(true));
      act(() => { (container.querySelector('[data-testid="csv-commit-button"]') as HTMLButtonElement).click(); });
      await waitFor(() => assertReached(historicalFxClient.fetchHistoricalUsdTryRates, fxGate, 1));
      act(() => { adoptTabB(stateB); });
      fxGate.resolve({ ratesByDate: new Map([["2026-12-01", "35.20"]]), failedDates: [], fetchedCount: 1 });
      await waitFor(() => expect(container.textContent).toContain(CANCEL_ACTION));
      expect(writeSpy).not.toHaveBeenCalled();
    }

    expect(readStorageNorm()).toEqual(expectedB);
  });
});
