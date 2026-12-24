// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebtRecord, DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
  DRIVE_SYNC_META_STORAGE_KEY,
} from "@/components/backup/driveAutoSyncState";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, getTodayIsoDate, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeStateWithHolding(symbol: string, qty: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "22222222-2222-4222-8222-222222222222",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: qty, costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
  };
}

function makeStateWithDueDebt(): StoredAppState {
  const base = makeStateWithHolding("THYAO", "10", "3000");
  return {
    ...base,
    debts: [createDebtRecord({
      id: "debt-auto-1", title: "Telefon Taksiti", kind: "installment", currency: "TRY",
      remainingAmount: "12000", totalInstallments: 12, monthlyPayment: "1000",
      dueDay: 1, autoPayEnabled: true, autoPostToCashflow: false, firstDueDate: `${getTodayIsoDate().slice(0, 7)}-01`,
    })],
  };
}

async function makeVersionedFile(
  fileId: string,
  state: StoredAppState,
  modifiedTime: string,
  parent: { id: string; checksum: string } | null = null,
): Promise<{ file: FakeFile; checksum: string }> {
  const driveChain = {
    fileId,
    parentFileId: parent?.id ?? null,
    parentChecksumSha256: parent?.checksum ?? null,
  };
  const env = await createBackupEnvelope(state, {
    now: new Date(modifiedTime),
    driveChain,
  });
  return {
    file: {
      id: fileId,
      name: `kendi-rotan-yedek-v-${fileId}.json`,
      modifiedTime,
      body: serializeBackupEnvelope(env),
    },
    checksum: env.checksumSha256,
  };
}

function installFakeDrive(initialFiles: FakeFile[]) {
  const files = [...initialFiles];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/auth/drive/refresh") {
      return new Response(
        JSON.stringify({ accessToken: "tok-fake", expiresIn: 3600, hasRefreshCookie: true }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("spaces=appDataFolder")) {
      return new Response(
        JSON.stringify({
          files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
        }),
        { status: 200 },
      );
    }
    if (url.includes("alt=media")) {
      const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
      if (!matched) return new Response("Not found", { status: 404 });
      return new Response(matched.body, { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });
  return { files };
}

function createHarness() {
  const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = {
    current: null,
  };
  function Inner({ openUi }: { openUi: boolean }) {
    const store = usePortfolioStore();
    const sync = useDriveAutoSync({
      state: store.state,
      hydrated: store.hydrated,
      userMutationSeq: store.userMutationSeq,
      autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
      storageProtectionLocked: store.storageProtectionLocked,
      hasOpenUi: openUi,
      onRestoreState: store.restoreState,
      debounceMs: 20,
      pullThrottleMs: 0,
    });
    ref.current = { store, sync };
    return null;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const render = (openUi = false) => {
    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(Inner, { openUi })));
    });
  };
  return {
    ref,
    render,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

const wait = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("KR-DRIVE-DEVAM-01 · Gerçek kanca testleri ek (I, J, M, T, U)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("I: tabansız cihazda Tümünü temizle yapılıp sonradan Drive bağlanınca veri kendiliğinden geri gelmez", async () => {
    const state1 = makeStateWithHolding("THYAO", "10", "3000");
    const v1 = await makeVersionedFile("file_v1_i", state1, "2026-12-22T10:00:00.000Z");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    installFakeDrive([v1.file]);

    const h = createHarness();
    h.render();
    await wait(40);
    act(() => { h.ref.current?.store.clearAllData(); });
    expect(readDriveSyncMeta().clearedLocalDataAt).not.toBeNull();
    expect(h.ref.current?.store.state.holdings).toHaveLength(0);

    // Sonradan Drive bağlanır
    act(() => { h.ref.current?.sync.toggleAutoSync(true); });
    await wait(80);
    expect(h.ref.current?.store.state.holdings).toHaveLength(0);
    expect(h.ref.current?.sync.newerRemoteBackup).not.toBeNull();
    h.unmount();
  });

  it("J: açık form varken otomatik yükleme ertelenir, form kapanınca yüklenir", async () => {
    const state1 = makeStateWithHolding("THYAO", "10", "3000");
    const state2 = makeStateWithHolding("ASELS", "20", "5000");
    const v1 = await makeVersionedFile("file_v1_j", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_v2_j", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id,
      checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      dirtyAt: null,
    });
    installFakeDrive([v1.file, v2.file]);

    const h = createHarness();
    h.render(true);
    await wait(80);
    expect(h.ref.current?.store.state.holdings[0]?.symbol).toBe("THYAO");

    // Form kapanınca otomatik yüklenir
    h.render(false);
    await wait(80);
    expect(h.ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    h.unmount();
  });

  it("M: vadesi gelmiş otomatik taksit Drive kontrolünden sonra yüklenen veri üzerinde bir kez işlenir", async () => {
    const state1 = makeStateWithDueDebt();
    const state2: StoredAppState = {
      ...state1,
      holdings: makeStateWithHolding("ASELS", "20", "5000").holdings,
    };
    const v1 = await makeVersionedFile("file_v1_m", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_v2_m", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id,
      checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      dirtyAt: null,
    });
    installFakeDrive([v1.file, v2.file]);

    const h = createHarness();
    h.render();
    await wait(100);
    // Önce A ile ASELS yüklendi, ardından taksit 1 kez işlendi ve Geri al hakkı kalkmadı (L istisnası)
    expect(h.ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    expect(h.ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    expect(h.ref.current?.sync.autoLoadedUndo).not.toBeNull();
    h.unmount();
  });

  it("M2: B sorusu 7. saniyede çıkınca 8 sn zamanlayıcı durur, 9. sn'de taksit işlenmez; Sonra denince işlenir", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const state1 = makeStateWithDueDebt();
    const stateLocalEdited = {
      ...state1,
      holdings: makeStateWithHolding("GARAN", "15", "4000").holdings,
    };
    const stateRemote = {
      ...state1,
      holdings: makeStateWithHolding("ASELS", "20", "5000").holdings,
    };
    const v1 = await makeVersionedFile("file_v1_m2", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_v2_m2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id,
      checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocalEdited));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      dirtyAt: null,
    });
    let resolveList!: () => void;
    const listGate = new Promise<void>((r) => { resolveList = r; });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-m2", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        await listGate;
        return new Response(
          JSON.stringify({ files: [v1.file, v2.file].map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }),
          { status: 200 },
        );
      }
      if (url.includes("alt=media")) {
        const matched = [v1.file, v2.file].find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(matched?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const h = createHarness();
    h.render();
    await act(async () => { await vi.advanceTimersByTimeAsync(7000); });
    expect(h.ref.current?.store.state.debts?.[0]?.processedMonths ?? []).toHaveLength(0);
    // 7. sn'de Drive cevabı gelir ve B sorusu açılır
    resolveList();
    await vi.waitFor(() => {
      expect(h.ref.current?.sync.pendingContinuePrompt).not.toBeNull();
    });
    // 9.5. sn'de taksit hâlâ işlenmemiş olmalı (zamanlayıcı soruda durdu)
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(h.ref.current?.store.state.debts?.[0]?.processedMonths ?? []).toHaveLength(0);
    // "Sonra" denince taksit işlenir
    act(() => { h.ref.current?.sync.dismissContinuePrompt?.(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(h.ref.current?.store.state.debts?.[0]?.processedMonths?.length).toBe(1);
    h.unmount();
  });

  it("U: veri yazıldı ama meta yazılamadıysa yenilemede soru çıkmadan taban ve parmak izi onarılır", async () => {
    const state1 = makeStateWithHolding("THYAO", "10", "3000");
    const state2 = makeStateWithHolding("ASELS", "20", "5000");
    const v1 = await makeVersionedFile("file_v1_u", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_v2_u", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id,
      checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      dirtyAt: null,
    });
    installFakeDrive([v1.file, v2.file]);

    // İlk turda meta yazımı hata verir (veri yazılır, meta v1'de kalır)
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    const failMetaSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k, v) => {
      if (k === DRIVE_SYNC_META_STORAGE_KEY) throw new Error("QuotaExceededError");
      return origSetItem(k, v);
    });
    const h1 = createHarness();
    h1.render();
    await wait(80);
    failMetaSpy.mockRestore();
    expect(h1.ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe(v1.file.id);
    h1.unmount();

    // İkinci tur (yenileme): içerik uzak başla eşit -> soru yok, taban v2'ye onarılır
    resetDriveStartupGateForTests();
    const h2 = createHarness();
    h2.render();
    await wait(80);
    expect(h2.ref.current?.sync.pendingContinuePrompt).toBeNull();
    expect(h2.ref.current?.sync.newerRemoteBackup).toBeNull();
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe(v2.file.id);
    expect(readDriveSyncMeta().lastSyncedRemoteChecksum).toBe(v2.checksum);
    h2.unmount();
  });

  it("T: görüntü para birimi değişimi Drive yedeği başlatmaz ve içerik parmak izini değiştirmez", async () => {
    const state1 = makeStateWithHolding("THYAO", "10", "3000");
    const fpTry = await computeDriveSyncContentFingerprint({ ...state1, displayCurrency: "TRY" });
    const fpUsd = await computeDriveSyncContentFingerprint({ ...state1, displayCurrency: "USD" });
    expect(fpTry).toBe(fpUsd);

    const v1 = await makeVersionedFile("file_v1_t", state1, "2026-12-22T10:00:00.000Z");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fpTry,
      dirtyAt: null,
    });
    installFakeDrive([v1.file]);
    const h = createHarness();
    h.render();
    await wait(60);
    act(() => { h.ref.current?.store.toggleCurrency(); });
    await wait(60);
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    h.unmount();
  });
});
