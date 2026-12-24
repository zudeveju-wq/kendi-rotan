// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { executeConflictUseDevice } from "@/components/backup/driveContinueExecution";
import { resetDriveStartupGateForTests } from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeFile = { id: string; name: string; modifiedTime: string; body: string };

function makeState(symbol: string, costTry: string, marketValueTry = costTry): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "44444444-4444-4444-8444-444444444444",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry, unitPrice: "10",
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

const wait = (ms = 80) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("KR-DRIVE-DEVAM-01 Düzeltme · Madde 3 (D oturum/kilit), Madde 4 (U ilk geçiş), Madde 5 (fiyat/kur C2)", () => {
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

  it("Madde 3 (D): hazırlık sürerken hesap değişirse yükleme yapılmaz; yükleme sürerken değişirse yeni oturumun metası bozulmaz", async () => {
    const state1 = makeState("THYAO", "3000");
    const stateLocal = makeState("GARAN", "4000");
    const stateRemote = makeState("ASELS", "5000");
    const v1 = await makeVersionedFile("file_d3_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_d3_2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, dirtyAt: "2026-12-22T11:00:00.000Z",
    });

    // 3a: hazırlık (generateIds) sırasında hesap değişir -> POST atılmamalı
    let postCount = 0;
    const files = [v1.file, v2.file];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-d3", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("/generateIds")) {
        resetDriveAccountSessionMeta();
        return new Response(JSON.stringify({ ids: ["gen_aborted_1"] }), { status: 200 });
      }
      if (url.includes("uploadType=multipart") && (init?.method ?? "GET").toUpperCase() === "POST") {
        postCount += 1;
        return new Response(JSON.stringify({ id: "gen_aborted_1", modifiedTime: "2026-12-22T15:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(matched?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const startMeta = readDriveSyncMeta();
    const res3a = await executeConflictUseDevice({
      prompt: {
        remoteFileId: v2.file.id, remoteModifiedTime: v2.file.modifiedTime,
        remoteChecksum: v2.checksum, remoteExportedAt: v2.file.modifiedTime,
        remoteMode: "standard_plain", remoteHasEncryptedHistory: false,
        remoteAncestors: [{ id: v1.file.id, checksum: v1.checksum }],
        localUpdatedAt: startMeta.localUpdatedAt,
        capturedEpoch: startMeta.syncSessionEpoch ?? 0,
        capturedChangeSeq: startMeta.pendingChangeSeq ?? 0,
        capturedAdoptionSeq: 0,
        capturedExpectedRaw: window.localStorage.getItem(STORAGE_KEY),
      },
      stateRef: { current: stateLocal },
    });
    expect(postCount).toBe(0);
    expect(res3a.status).not.toBe("done");

    // 3b: yükleme (POST) sırasında hesap değişir -> yeni oturumun metası eski tabanla kirlenmemeli
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, dirtyAt: "2026-12-22T11:00:00.000Z",
    });
    const filesB = [v1.file, v2.file];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-d3b", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("/generateIds")) {
        return new Response(JSON.stringify({ ids: ["gen_post_b"] }), { status: 200 });
      }
      if (url.includes("uploadType=multipart") && (init?.method ?? "GET").toUpperCase() === "POST") {
        const bodyStr = String(init?.body ?? "");
        const contentPart = bodyStr.split("\r\n\r\n")[2].split("\r\n--")[0];
        filesB.push({ id: "gen_post_b", name: "kendi-rotan-yedek-v-gen_post_b.json", modifiedTime: "2026-12-22T15:00:00.000Z", body: contentPart });
        resetDriveAccountSessionMeta();
        return new Response(JSON.stringify({ id: "gen_post_b", modifiedTime: "2026-12-22T15:00:00.000Z" }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: filesB.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        const matched = filesB.find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(matched?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const startMetaB = readDriveSyncMeta();
    await executeConflictUseDevice({
      prompt: {
        remoteFileId: v2.file.id, remoteModifiedTime: v2.file.modifiedTime,
        remoteChecksum: v2.checksum, remoteExportedAt: v2.file.modifiedTime,
        remoteMode: "standard_plain", remoteHasEncryptedHistory: false,
        remoteAncestors: [{ id: v1.file.id, checksum: v1.checksum }],
        localUpdatedAt: startMetaB.localUpdatedAt,
        capturedEpoch: startMetaB.syncSessionEpoch ?? 0,
        capturedChangeSeq: startMetaB.pendingChangeSeq ?? 0,
        capturedAdoptionSeq: 0,
        capturedExpectedRaw: window.localStorage.getItem(STORAGE_KEY),
      },
      stateRef: { current: stateLocal },
    });
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBeNull();
  });

  it("Madde 4 (U ilk geçiş): baş = taban iken parmak izi yoksa onarılır; sonra başka cihaz v2 yazınca soru çıkmadan A olur", async () => {
    const state1 = makeState("THYAO", "3000");
    const state2 = makeState("ASELS", "5000");
    const v1 = await makeVersionedFile("file_u4_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_u4_2", state2, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state1));
    writeDriveAutoSyncEnabled(true);
    // Eski sürüm metası: baş = taban ama lastSyncedContentFingerprint = null
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: null, dirtyAt: null,
    });
    const files = [v1.file];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-u4", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(matched?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await wait(80);
    // İlk geçişte parmak izi onarılmış olmalı
    expect(readDriveSyncMeta().lastSyncedContentFingerprint).not.toBeNull();

    // Başka cihaz v2 yazar -> A ile sormadan yüklenmeli, B sorusu çıkmamalı
    files.push(v2.file);
    await act(async () => { await ref.current?.sync.triggerSmartPullCheck(true); });
    await wait(80);
    expect(ref.current?.sync.pendingContinuePrompt).toBeNull();
    expect(ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    act(() => root.unmount());
    host.remove();
  });

  it("Madde 5 (B/C/D ve fiyat): soru açıkken yalnız fiyat değişirse ilk tıklama çalışır; fiyat+kayıt değişirse kayıt durur", async () => {
    const state1 = makeState("THYAO", "3000");
    const stateLocal = makeState("GARAN", "4000", "4000");
    const stateRemote = makeState("ASELS", "5000");
    const v1 = await makeVersionedFile("file_p5_1", state1, "2026-12-22T10:00:00.000Z");
    const v2 = await makeVersionedFile("file_p5_2", stateRemote, "2026-12-22T12:00:00.000Z", {
      id: v1.file.id, checksum: v1.checksum,
    });
    const fp1 = await computeDriveSyncContentFingerprint(state1);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const files = [v1.file, v2.file];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-p5", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }), { status: 200 });
      }
      if (url.includes("alt=media")) {
        const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
        return new Response(matched?.body ?? "", { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const ref: { current: { store: ReturnType<typeof usePortfolioStore>; sync: DriveAutoSyncController } | null } = { current: null };
    function Harness() {
      const store = usePortfolioStore();
      const sync = useDriveAutoSync({
        state: store.state, hydrated: store.hydrated, userMutationSeq: store.userMutationSeq,
        autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
        onRestoreState: store.restoreState, debounceMs: 20, pullThrottleMs: 0,
      });
      ref.current = { store, sync };
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await wait(80);
    expect(ref.current?.sync.pendingContinuePrompt).not.toBeNull();

    // 5a: soru açıkken yalnız piyasa fiyatı ve görüntü para birimi değişir -> ilk tıklama çalışmalı (ASELS yüklenir)
    const rawBefore = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    rawBefore.displayCurrency = "USD";
    rawBefore.usdTryRate = "39.50";
    rawBefore.holdings[0].marketValueTry = "4800.00";
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rawBefore));
    await act(async () => { await ref.current?.sync.acceptConflictRemote?.(); });
    await wait(60);
    expect(ref.current?.store.state.holdings[0]?.symbol).toBe("ASELS");
    act(() => root.unmount());
    host.remove();

    // 5b: fiyatla birlikte başka sekme gerçek kayıt ekler -> kayıt durmalı, soru yenilenmeli
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateLocal));
    updateDriveSyncMeta({
      lastKnownRemoteFileId: v1.file.id, lastKnownRemoteModifiedAt: v1.file.modifiedTime,
      lastSyncedRemoteChecksum: v1.checksum, lastSyncedContentFingerprint: fp1, dirtyAt: null,
    });
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const root2: Root = createRoot(host2);
    act(() => { root2.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await wait(80);
    expect(ref.current?.sync.pendingContinuePrompt).not.toBeNull();

    const otherTabWithPrice = makeState("SASA", "9000", "9500");
    otherTabWithPrice.usdTryRate = "39.50";
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(otherTabWithPrice));
    await act(async () => { await ref.current?.sync.acceptConflictRemote?.(); });
    await wait(60);
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("SASA");
    act(() => root2.unmount());
    host2.remove();
  });
});
