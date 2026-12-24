// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { DriveNewerBackupBanner } from "@/components/backup/DriveNewerBackupBanner";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { DRIVE_CONFLICT_COPY_STORAGE_KEY } from "@/components/backup/driveConflictCopy";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeStateWithHolding(symbol: string, qty: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "11111111-1111-4111-8111-111111111111",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: qty, costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-22T10:00:00.000Z", trades: [],
    }],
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

function installFakeDrive(initialFiles: FakeFile[], opts?: { onMediaFetch?: () => Promise<void>; branchOnSecondInspect?: FakeFile }) {
  const files = [...initialFiles];
  let inspectCount = 0;
  let nextGenId = 100;
  const uploadedIds: string[] = [];

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url === "/api/auth/drive/refresh") {
      return new Response(
        JSON.stringify({ accessToken: "tok-fake", expiresIn: 3600, hasRefreshCookie: true }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/generateIds")) {
      const id = `gen_file_${nextGenId++}`;
      return new Response(JSON.stringify({ ids: [id] }), { status: 200 });
    }
    if (url.includes("uploadType=multipart") && method === "POST") {
      const bodyStr = String(init?.body ?? "");
      const parts = bodyStr.split("\r\n\r\n");
      const metaPart = JSON.parse(parts[1].split("\r\n--")[0]) as { id?: string; name: string };
      const contentPart = parts[2].split("\r\n--")[0];
      const id = metaPart.id ?? `post_${nextGenId++}`;
      const modifiedTime = "2026-12-22T15:00:00.000Z";
      files.push({ id, name: metaPart.name, modifiedTime, body: contentPart });
      uploadedIds.push(id);
      if (opts?.branchOnSecondInspect) {
        files.push(opts.branchOnSecondInspect);
      }
      return new Response(JSON.stringify({ id, modifiedTime }), { status: 200 });
    }
    if (url.includes("spaces=appDataFolder")) {
      inspectCount += 1;
      return new Response(
        JSON.stringify({
          files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
        }),
        { status: 200 },
      );
    }
    if (url.includes("alt=media")) {
      if (opts?.onMediaFetch) await opts.onMediaFetch();
      const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
      if (!matched) return new Response("Not found", { status: 404 });
      return new Response(matched.body, { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });

  return { files, uploadedIds, getInspectCount: () => inspectCount };
}

type HarnessSnapshot = {
  store: ReturnType<typeof usePortfolioStore>;
  sync: DriveAutoSyncController;
};

function createHarness(hasOpenUi = false) {
  const ref: { current: HarnessSnapshot | null } = { current: null };
  function Inner({ openUi }: { openUi: boolean }) {
    const store = usePortfolioStore();
    const sync = useDriveAutoSync({
      state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
      autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
      storageProtectionLocked: store.storageProtectionLocked, hasOpenUi: openUi,
      onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
    });
    ref.current = { store, sync };
    return createElement(DriveNewerBackupBanner, { driveAutoSync: sync });
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const render = (openUi = hasOpenUi) => {
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Inner, { openUi }))); });
  };
  return { ref, host, render, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

const wait = (ms = 50) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("KR-DRIVE-DEVAM-01 · Gerçek kanca testleri (A, B, C, C2, D, E, G, I, J, K, L)", () => {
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
    document.body.innerHTML = "";
  });

  it("A + K + L: taban ata ve temizse sormadan yükler, Geri al önceki veriyi getirir; düzenleme/silme Geri al'ı kaldırır", async () => {
    const state1 = makeStateWithHolding("THYAO", "10", "3000");
    const state2 = makeStateWithHolding("ASELS", "20", "5000");
    const v1 = await makeVersionedFile("file_v1_aaa", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_v2_bbb", state2, "2026-12-22T12:00:00.000Z", {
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
      lastKnownAncestors: [],
      dirtyAt: null,
    });

    const drive = installFakeDrive([v1.file, v2.file]);
    const h = createHarness();
    h.render();
    await wait(80);

    // A: sormadan yüklendi, Drive'a yeni sürüm yazılmadı, Geri al banner'ı çıktı
    expect(h.ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    expect(drive.uploadedIds).toHaveLength(0);
    expect(h.host.querySelector('[data-testid="drive-auto-loaded-banner"]')?.textContent).toContain(
      "Diğer cihazdaki son kayıtlarınız yüklendi",
    );

    // K: Geri al önceki veriyi getirir ve tabanı v2 olarak tutar (tekrar otomatik yüklemez)
    act(() => {
      h.host.querySelector<HTMLButtonElement>('[data-testid="drive-auto-loaded-undo-btn"]')?.click();
    });
    await wait(80);
    expect(h.ref.current?.store.state.holdings[0]?.symbol).toBe("THYAO");
    expect(h.host.querySelector('[data-testid="drive-auto-loaded-banner"]')).toBeNull();
    // Geri al sonrası yeni sürüm v2'nin çocuğu olarak gönderilir
    expect(drive.uploadedIds.length).toBeGreaterThanOrEqual(1);
    h.unmount();

    // L1: tutar düzenlemesi Geri al'ı kaldırır, değişiklik korunur
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      lastKnownAncestors: [],
      dirtyAt: null,
    });
    vi.restoreAllMocks();
    installFakeDrive([v1.file, v2.file]);
    const h2 = createHarness();
    h2.render();
    await vi.waitFor(() => {
      expect(h2.host.querySelector('[data-testid="drive-auto-loaded-undo-btn"]')).not.toBeNull();
    });
    act(() => {
      h2.ref.current?.store.updateHolding("h-asels", { quantity: "25", costTry: "6000" });
    });
    act(() => {
      h2.ref.current?.sync.cancelPendingPush?.();
    });
    await wait(30);
    expect(h2.host.querySelector('[data-testid="drive-auto-loaded-undo-btn"]')).toBeNull();
    expect(h2.ref.current?.store.state.holdings[0]?.quantity).toBe("25.00000000");
    h2.unmount();

    // L2: silme de Geri al'ı kaldırır
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      lastKnownAncestors: [],
      dirtyAt: null,
    });
    vi.restoreAllMocks();
    installFakeDrive([v1.file, v2.file]);
    const h3 = createHarness();
    h3.render();
    await vi.waitFor(() => {
      expect(h3.host.querySelector('[data-testid="drive-auto-loaded-undo-btn"]')).not.toBeNull();
    });
    act(() => {
      h3.ref.current?.store.deleteHolding("h-asels");
    });
    await wait(30);
    expect(h3.host.querySelector('[data-testid="drive-auto-loaded-undo-btn"]')).toBeNull();
    expect(h3.ref.current?.store.state.holdings).toHaveLength(0);
    h3.unmount();
  });

  it("B (kapalıyken kayıt) + C (kota hatası kopya engeli) + C2 (başka sekme değişimi) + D (dal oluşumu)", async () => {
    const state1 = makeStateWithHolding("THYAO", "10", "3000");
    const stateLocalEdited = makeStateWithHolding("GARAN", "15", "4000");
    const stateRemote = makeStateWithHolding("ASELS", "20", "5000");
    const v1 = await makeVersionedFile("file_v1_b", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_v2_b", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id,
      checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocalEdited));
    writeDriveAutoSyncEnabled(true);
    // dirtyAt=null ama parmak izi farkli (otomatik esitleme kapaliyken kayit eklenmis)
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      lastKnownAncestors: [],
      dirtyAt: null,
    });

    const rivalBranch = await makeVersionedFile("file_v3_rival", stateRemote, "2026-12-22T14:59:00.000Z", {
      id: v2.file.id,
      checksum: v2.checksum,
    });
    installFakeDrive([v1.file, v2.file], { branchOnSecondInspect: rivalBranch.file });
    const h = createHarness();
    h.render();
    await wait(80);

    // B: soru çıktı, yerel veri değişmedi
    expect(h.host.querySelector('[data-testid="drive-continue-conflict-prompt"]')).not.toBeNull();
    expect(h.ref.current?.store.state.holdings[0]?.symbol).toBe("GARAN");

    // C: kopya yazımında kota hatası -> yükleme yapılmamalı
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    const quotaSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k, v) => {
      if (k === DRIVE_CONFLICT_COPY_STORAGE_KEY) throw new Error("QuotaExceededError");
      return origSetItem(k, v);
    });
    await act(async () => {
      h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-load-remote-btn"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
    });
    quotaSpy.mockRestore();
    expect(h.ref.current?.store.state.holdings[0]?.symbol).toBe("GARAN");

    // C2: soru açıkken başka sekme localStorage'ı değiştirir -> eski seçim uygulanmaz
    const otherTabState = makeStateWithHolding("SASA", "50", "9000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(otherTabState));
    await act(async () => {
      h.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-load-remote-btn"]')?.click();
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("SASA");

    // D: Bu cihazdakini kullan -> iki cihaz aynı başa yazınca dal oluşur, Yedekli denmez (hasRemoteConflict=true)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocalEdited));
    h.unmount();
    const hD = createHarness();
    hD.render();
    await wait(80);
    await act(async () => {
      hD.host.querySelector<HTMLButtonElement>('[data-testid="drive-conflict-use-device-btn"]')?.click();
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(readDriveSyncMeta().hasRemoteConflict).toBe(true);
    expect(hD.ref.current?.sync.conflictBranches?.length).toBeGreaterThanOrEqual(2);
    hD.unmount();
  });

  it("E (eski liste geri sarma engeli) + G (indirme sırasında kayıt eklenmesi)", async () => {
    const state1 = makeStateWithHolding("THYAO", "10", "3000");
    const state2 = makeStateWithHolding("ASELS", "20", "5000");
    const v1 = await makeVersionedFile("file_v1_eg", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_v2_eg", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id,
      checksum: v1.checksum,
    });
    const fp2 = await computeDriveSyncContentFingerprint(state2);

    // E: Drive eski listeyi (yalnizca v1) donduruyor; cihaz tabani v2 (atasi v1)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state2));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v2.file.id,
      lastKnownRemoteModifiedAt: v2.file.modifiedTime,
      lastSyncedRemoteChecksum: v2.checksum,
      lastSyncedContentFingerprint: fp2,
      lastKnownAncestors: [{ id: v1.file.id, checksum: v1.checksum }],
      dirtyAt: null,
    });
    installFakeDrive([v1.file]);
    const hE = createHarness();
    hE.render();
    await wait(80);
    expect(hE.ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe(v2.file.id);
    hE.unmount();

    // G: indirme bekletilirken kullanici yeni kayit ekler -> otomatik yukleme iptal, kayit korunur
    vi.restoreAllMocks();
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id,
      lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum,
      lastSyncedContentFingerprint: fp1,
      lastKnownAncestors: [],
      dirtyAt: null,
    });
    let releaseDownload!: () => void;
    const downloadGate = new Promise<void>((resolve) => { releaseDownload = resolve; });
    let hitOnce = false;
    installFakeDrive([v1.file, v2.file], {
      onMediaFetch: async () => {
        if (!hitOnce) {
          hitOnce = true;
          await downloadGate;
        }
      },
    });
    const hG = createHarness();
    hG.render();
    await wait(30);
    // Indirme surerken kullanici kayit ekler
    act(() => {
      hG.ref.current?.store.addHolding({
        symbol: "KCHOL",
        name: "Koç Holding",
        assetClass: "BIST",
        quantity: "5",
        costTry: "1000",
        marketValueTry: "1000",
        currency: "TRY",
      });
    });
    releaseDownload();
    await wait(100);
    expect(hG.ref.current?.store.state.holdings.some((x) => x.symbol === "KCHOL")).toBe(true);
    hG.unmount();
  });
});
