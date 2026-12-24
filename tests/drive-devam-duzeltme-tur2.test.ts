// @vitest-environment happy-dom
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebtRecord, DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeConflictLoadRemote } from "@/components/backup/driveContinueExecution";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import {
  getDriveStartupGateSnapshot,
  resetDriveStartupGateForTests,
} from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeState(symbol: string, costTry: string, withDueDebt = false): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "55555555-5555-4555-8555-555555555555",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      priceAsOf: null,
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
    debts: withDueDebt ? [createDebtRecord({
      id: "debt-tur2-1", title: "Taksit", kind: "installment", currency: "TRY",
      remainingAmount: "12000", totalInstallments: 12, monthlyPayment: "1000",
      dueDay: 1, autoPayEnabled: true, autoPostToCashflow: false, firstDueDate: "2026-12-01",
    })] : [],
  };
}

async function makeVersionedFile(
  fileId: string, state: StoredAppState, modifiedTime: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const driveChain = { fileId, parentFileId: parent?.id ?? null, parentChecksumSha256: parent?.checksum ?? null };
  const env = await createBackupEnvelope(state, { now: new Date(modifiedTime), driveChain });
  return {
    file: { id: fileId, name: `kendi-rotan-yedek-v-${fileId}.json`, modifiedTime, body: serializeBackupEnvelope(env) },
    checksum: env.checksumSha256,
  };
}

function installFakeDrive(initialFiles: FakeFile[]) {
  const files = [...initialFiles];
  let failNetwork = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/api/market-prices")) {
      return new Response(JSON.stringify({
        configured: true,
        fx: { usdTry: "38.50", eurTry: "41.20", asOf: "2026-12-22T13:00:00.000Z" },
        assets: [{
          symbol: "ASELS.IS", market: "BIST", lastPrice: "150.00", currency: "TRY",
          priceAsOf: "2026-12-22T13:00:00.000Z", staleSince: null, lastError: null,
        }],
        updatedAt: "2026-12-22T13:00:00.000Z",
      }), { status: 200 });
    }
    if (failNetwork) throw new TypeError("offline");
    if (url === "/api/auth/drive/refresh") {
      return new Response(JSON.stringify({ accessToken: "tok-t2", expiresIn: 3600 }), { status: 200 });
    }
    if (url.includes("spaces=appDataFolder")) {
      return new Response(
        JSON.stringify({ files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }),
        { status: 200 },
      );
    }
    if (url.includes("alt=media")) {
      const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
      return new Response(matched?.body ?? "", { status: matched ? 200 : 404 });
    }
    return new Response("{}", { status: 200 });
  });
  return { files, setFailNetwork: (v: boolean) => { failNetwork = v; } };
}

function mountHarness() {
  const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
  function Harness() {
    const store = usePortfolioStore();
    const sync = useDriveAutoSync({
      state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
      autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
      storageProtectionLocked: store.storageProtectionLocked,
      onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
    });
    ref.current = { store, sync };
    return null;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
  return { ref, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

const wait = (ms = 80) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("KR-DRIVE-DEVAM-01 Tur 2 · Madde 1 (K/L Geri al), Madde 2 (M kapı), Madde 3 (C son bekleme)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T13:05:00.000Z"));
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("Madde 1a-d (K/L): fiyat/para birimi/taksit Geri al'ı bozmaz; başka sekme kaydı korunur; kota hatasında Geri al kalır", async () => {
    const state1 = makeState("THYAO", "3000", true);
    const state2 = makeState("ASELS", "5000", true);
    const v1 = await makeVersionedFile("file_k1a", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_k2a", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);

    // 1a + 1b: A yüklenir, taksit + para birimi değişimi sonrası Geri al önceki veriyi getirir ve taksit onun üstünde 1 kez işlenir
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    installFakeDrive([v1.file, v2.file]);
    const h1 = mountHarness();
    await vi.waitFor(() => {
      expect(h1.ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
      expect(h1.ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    });
    // 1a: gercek fiyat/kur yenilemesi cagrilir ve fiyat+kur degistigi dogrulanir
    await act(async () => { await h1.ref.current?.store.refreshMarketPrices(); });
    await vi.waitFor(() => {
      expect(h1.ref.current?.store.state.usdTryRate).toBe("38.50");
      expect(Number(h1.ref.current?.store.state.holdings[0]?.marketValueTry)).toBe(1500);
    });
    act(() => {
      h1.ref.current?.sync.cancelPendingPush?.();
      h1.ref.current?.store.toggleCurrency();
    });
    await vi.waitFor(() => {
      expect(h1.ref.current?.store.state.displayCurrency).toBe("USD");
      expect(window.localStorage.getItem(STORAGE_KEY)).toContain('"displayCurrency":"USD"');
      expect(h1.ref.current?.sync.isAutoSyncing).toBe(false);
    });
    act(() => { h1.ref.current?.sync.undoAutoLoadedBackup?.(); });
    await vi.waitFor(() => {
      expect(h1.ref.current?.store.state.holdings[0]?.symbol).toBe("THYAO");
      expect(h1.ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    });
    h1.unmount();

    // 1c: A -> fiyat/para birimi -> başka sekme SASA yazar -> Geri al SASA'yı korur
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const h2 = mountHarness();
    await wait(100);
    act(() => { h2.ref.current?.store.toggleCurrency(); });
    await wait(30);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeState("SASA", "9000")));
    act(() => { h2.ref.current?.sync.undoAutoLoadedBackup?.(); });
    await wait(40);
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("SASA");
    h2.unmount();

    // 1d: kota hatası -> mevcut veri ve Geri al hakkı durur, "başka sekmede değişti" denmez
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const h3 = mountHarness();
    await wait(100);
    expect(h3.ref.current?.sync.autoLoadedUndo).not.toBeNull();
    const origSet = window.localStorage.setItem.bind(window.localStorage);
    const qSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k, v) => {
      if (k === STORAGE_KEY) throw new Error("QuotaExceededError");
      return origSet(k, v);
    });
    act(() => { h3.ref.current?.sync.undoAutoLoadedBackup?.(); });
    qSpy.mockRestore();
    await wait(40);
    expect(h3.ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    expect(h3.ref.current?.sync.autoLoadedUndo).not.toBeNull();
    expect(h3.ref.current?.sync.remoteActionError ?? "").not.toContain("başka bir sekmede");
    h3.unmount();
  });

  it("Madde 2 (M kapı): in_sync, stale_refresh->çevrimdışı ve eşitleme kapatma B sorusunu kapatıp kapıyı ready yapar", async () => {
    const state1 = makeState("THYAO", "3000", true);
    const stateLocal = makeState("GARAN", "4000", true);
    const stateRemote = makeState("ASELS", "5000", true);
    const v1 = await makeVersionedFile("file_m2_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_m2_2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);

    // 2a: soru açık, yeni kontrol in_sync (v2 yerel tabanla aynı oldu) -> soru kapanır, taksit 1 kez işlenir
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const drive = installFakeDrive([v1.file, v2.file]);
    const hA = mountHarness();
    await wait(80);
    expect(hA.ref.current?.sync.pendingContinuePrompt).not.toBeNull();
    expect(getDriveStartupGateSnapshot().phase).toBe("prompt_open");
    // Tabanı v2'ye eşitle (başka sekme eşitledi) -> yeni kontrol in_sync döner
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v2.file.id, lastKnownRemoteModifiedAt: v2.file.modifiedTime,
      lastSyncedRemoteChecksum: v2.checksum,
    });
    await act(async () => { await hA.ref.current?.sync.triggerSmartPullCheck(true); });
    await wait(60);
    expect(hA.ref.current?.sync.pendingContinuePrompt).toBeNull();
    expect(getDriveStartupGateSnapshot().phase).toBe("ready");
    expect(hA.ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    hA.unmount();

    // 2b: soru açık, stale_refresh ardından çevrimdışı -> kapı ready olur, taksit işlenir
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const hB = mountHarness();
    await wait(80);
    expect(hB.ref.current?.sync.pendingContinuePrompt).not.toBeNull();
    // Diğer sekme veri yazar (stale_refresh tetikler) ve ağ kesilir
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeState("SASA", "9000", true)));
    drive.setFailNetwork(true);
    await act(async () => { await hB.ref.current?.sync.acceptConflictRemote?.(); });
    await vi.waitFor(() => {
      expect(getDriveStartupGateSnapshot().phase).toBe("ready");
      expect(hB.ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    });
    hB.unmount();

    // 2c: soru açık, eşitleme kapatılır -> soru kapanır, kapı ready olur
    drive.setFailNetwork(false);
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const hC = mountHarness();
    await wait(80);
    expect(hC.ref.current?.sync.pendingContinuePrompt).not.toBeNull();
    act(() => { hC.ref.current?.sync.toggleAutoSync(false); });
    await vi.waitFor(() => {
      expect(hC.ref.current?.sync.pendingContinuePrompt).toBeNull();
      expect(getDriveStartupGateSnapshot().phase).toBe("ready");
      expect(hC.ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    });
    hC.unmount();
  });

  it("Madde 3 (C son bekleme): son async bekleme sırasında hesap değişirse veri ve yeni oturumun metası değişmez", async () => {
    const stateLocal = makeState("GARAN", "4000");
    const stateRemote = makeState("ASELS", "5000");
    const v1 = await makeVersionedFile("file_c3_1", stateLocal, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_c3_2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, dirtyAt: "2026-12-22T11:00:00.000Z",
    });
    installFakeDrive([v1.file, v2.file]);

    const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
    let switched = false;
    vi.spyOn(globalThis.crypto.subtle, "digest").mockImplementation(async (algo, data) => {
      const out = await origDigest(algo, data);
      const text = new TextDecoder().decode(data as ArrayBuffer);
      // En son uzak parmak izi beklemesinde (ASELS) hesap değişir
      if (!switched && text.includes('"isDemoData":false') && text.includes("ASELS")) {
        switched = true;
        resetDriveAccountSessionMeta();
      }
      return out;
    });

    const onRestore = vi.fn(() => true);
    const metaStart = readDriveSyncMeta();
    const res = await executeConflictLoadRemote({
      prompt: {
        remoteFileId: v2.file.id, remoteModifiedTime: v2.file.modifiedTime,
        remoteChecksum: v2.checksum, remoteExportedAt: v2.file.modifiedTime,
        remoteMode: "standard_plain", remoteHasEncryptedHistory: false,
        remoteAncestors: [{ id: v1.file.id, checksum: v1.checksum }],
        localUpdatedAt: metaStart.localUpdatedAt,
        capturedEpoch: metaStart.syncSessionEpoch ?? 0,
        capturedChangeSeq: metaStart.pendingChangeSeq ?? 0,
        capturedAdoptionSeq: getExternalAdoptionSeq(),
        capturedExpectedRaw: window.localStorage.getItem(STORAGE_KEY),
      },
      stateRef: { current: stateLocal },
      onRestoreRef: { current: onRestore },
      lastSignatureRef: { current: null },
    });

    expect(switched).toBe(true);
    expect(res.status).not.toBe("done");
    expect(onRestore).not.toHaveBeenCalled();
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBeNull();
  });
});
