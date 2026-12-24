// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeDriveSmartPullCheck } from "@/components/backup/driveContinuePull";
import {
  getDriveStartupGateSnapshot,
  resetDriveStartupGateForTests,
} from "@/components/backup/driveStartupGateSignal";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { useDriveAndFileBackup } from "@/components/backup/useDriveAndFileBackup";
import { useDriveAutoSync, type DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import * as googleDriveBackup from "@/lib/backup/googleDriveBackup";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeState(symbols: Array<[string, string]>): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "16161616-1616-4161-8161-161616161616",
    holdings: symbols.map(([symbol, costTry]) => ({
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST" as const,
      quantity: "10", costTry, currency: "TRY" as const, marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    })),
  };
}

async function makePlainRemote(fileId: string, state: StoredAppState, modifiedTime: string) {
  const env = await createBackupEnvelope(state, {
    now: new Date(modifiedTime),
    driveChain: { fileId, parentFileId: null, parentChecksumSha256: null },
  });
  return {
    id: fileId,
    name: `kendi-rotan-yedek-v-${fileId}.json`,
    modifiedTime,
    body: serializeBackupEnvelope(env),
    checksum: env.checksumSha256,
  };
}

describe("KR-DRIVE-DEVAM-01-EK5 · Madde 4-6 (durum/ham kayıt tutarlılığı, recheck sınırı, küçük düzeltmeler)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    resetDriveSyncLockForTests();
    resetDriveStartupGateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("Madde 4a: Eski React durumu + yeni ham kayıt, uzak = eski durum -> karar verilmez, dirtyAt ve kayıt durur", async () => {
    const staleReactState = makeState([["THYAO", "1000"]]);
    const newerPersistedState = makeState([["THYAO", "1000"], ["ASELS", "2500"]]);
    const remote = await makePlainRemote("file_ek5_4a_01", staleReactState, "2026-12-23T11:00:00.000Z");

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(newerPersistedState));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: "2026-12-23T11:05:00.000Z",
      lastKnownRemoteFileId: remote.id,
      lastKnownRemoteModifiedAt: remote.modifiedTime,
      lastSyncedRemoteChecksum: remote.checksum,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-4a", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: [{ id: remote.id, name: remote.name, modifiedTime: remote.modifiedTime }] }), { status: 200 });
      }
      if (url.includes("alt=media")) return new Response(remote.body, { status: 200 });
      return new Response("{}", { status: 200 });
    });

    const outcome = await executeDriveSmartPullCheck(staleReactState, true);
    expect(outcome.status).toBe("recheck");
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-23T11:05:00.000Z");
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("ASELS");
  });

  it("Madde 4b: Eski React durumu boş + tabansız + depoda kayıt var + uzak dolu -> 0 geri yükleme (recheck)", async () => {
    const emptyStaleState = createDefaultState();
    const otherTabState = makeState([["ASELS", "2500"]]);
    const remoteState = makeState([["GARAN", "4000"]]);
    const remote = await makePlainRemote("file_ek5_4b_01", remoteState, "2026-12-23T11:10:00.000Z");

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(otherTabState));
    writeDriveAutoSyncEnabled(true);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-4b", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: [{ id: remote.id, name: remote.name, modifiedTime: remote.modifiedTime }] }), { status: 200 });
      }
      if (url.includes("alt=media")) return new Response(remote.body, { status: 200 });
      return new Response("{}", { status: 200 });
    });

    const outcome = await executeDriveSmartPullCheck(emptyStaleState, false);
    expect(outcome.status).toBe("recheck");
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain("ASELS");
  });

  it("Madde 4c: Eski React durumu + yeni ham kayıt uyumsuzluğunda otomatik yedek 0 POST atar ve dirtyAt silinmez", async () => {
    const staleReactState = makeState([["THYAO", "1000"]]);
    const newerPersistedState = makeState([["THYAO", "1000"], ["ASELS", "2500"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(newerPersistedState));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-23T11:15:00.000Z" });

    let postCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      if (url.includes("generateIds")) return new Response(JSON.stringify({ ids: ["f_4c"] }), { status: 200 });
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        postCalls += 1;
        return new Response(JSON.stringify({ id: "f_4c", modifiedTime: "2026-12-23T11:20:00.000Z" }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const res = await runDriveAutoPush(staleReactState, "tok-4c");
    expect(res.pushed).toBe(false);
    expect(postCalls).toBe(0);
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-23T11:15:00.000Z");
  });

  it("Madde 5: Sürekli tutarsız kayıt -> en çok 3 yeniden deneme, başlangıç kapısı ready, dirtyAt durur", async () => {
    const staleReactState = makeState([["THYAO", "1000"]]);
    const newerPersistedState = makeState([["THYAO", "1000"], ["ASELS", "2500"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(newerPersistedState));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-23T11:30:00.000Z" });

    let pullCalls = 0;
    const ref: { current: DriveAutoSyncController | null } = { current: null };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        pullCalls += 1;
        return new Response(JSON.stringify({ accessToken: "tok-5", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) return new Response(JSON.stringify({ files: [] }), { status: 200 });
      return new Response("{}", { status: 200 });
    });

    function Harness() {
      ref.current = useDriveAutoSync({
        state: staleReactState,
        hydrated: true,
        onRestoreState: vi.fn(() => true),
        active: true,
      });
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });

    await vi.waitFor(() => {
      expect(getDriveStartupGateSnapshot().phase).toBe("ready");
    }, { timeout: 3000 });

    // 1 ilk + en çok 3 yeniden deneme = toplam en çok 4 kontrol (ağ isteği tutarsızlıkta 0 bile olabilir)
    expect(pullCalls).toBeLessThanOrEqual(4);
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-23T11:30:00.000Z");

    act(() => root.unmount());
    host.remove();
  });

  it("Madde 6a: Epoch değişince useDriveAutoSync içindeki açık pendingRemotePreview hemen kapanır", async () => {
    const localState = makeState([["THYAO", "1000"]]);
    const remoteState = makeState([["GARAN", "4000"]]);
    const remote = await makePlainRemote("file_ek5_6a_01", remoteState, "2026-12-23T12:00:00.000Z");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(true);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-6a", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: [{ id: remote.id, name: remote.name, modifiedTime: remote.modifiedTime }] }), { status: 200 });
      }
      if (url.includes("alt=media")) return new Response(remote.body, { status: 200 });
      return new Response("{}", { status: 200 });
    });

    const ref: { current: DriveAutoSyncController | null } = { current: null };
    function Harness() {
      ref.current = useDriveAutoSync({
        state: localState,
        hydrated: true,
        onRestoreState: vi.fn(() => true),
        active: true,
      });
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });

    await act(async () => { await ref.current?.loadNewerRemoteBackup(); });
    expect(ref.current?.pendingRemotePreview).not.toBeNull();

    // Epoch değişir -> pendingRemotePreview anında kapanmalı
    act(() => { resetDriveAccountSessionMeta(); });
    await vi.waitFor(() => { expect(ref.current?.pendingRemotePreview).toBeNull(); });

    act(() => root.unmount());
    host.remove();
  });

  it("Madde 6b: Hesap seçimi iptal/hata veya bayrak açıkken sayfa açılınca sessionNeedsRefresh true olur", async () => {
    const localState = makeState([["THYAO", "1000"]]);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(true);

    vi.spyOn(googleDriveBackup, "authorizeGoogleDrive").mockRejectedValueOnce(new Error("İptal edildi."));
    const ref: { current: ReturnType<typeof useDriveAndFileBackup> | null } = { current: null };
    function Harness() {
      ref.current = useDriveAndFileBackup(localState, vi.fn(() => true));
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => { root.render(createElement(ActionToastProvider, null, createElement(Harness))); });

    act(() => { ref.current?.handleDriveSwitchAccount(); });
    await vi.waitFor(() => {
      expect(readDriveSyncMeta().accountSwitchInProgress).toBe(true);
      expect(readDriveSyncMeta().sessionNeedsRefresh).toBe(true);
    });
    act(() => root.unmount());
    host.remove();

    // Sayfa accountSwitchInProgress: true ve sessionNeedsRefresh: false iken yeniden açılır
    updateDriveSyncMeta({ accountSwitchInProgress: true, sessionNeedsRefresh: false });
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const root2: Root = createRoot(host2);
    act(() => { root2.render(createElement(ActionToastProvider, null, createElement(Harness))); });
    await vi.waitFor(() => {
      expect(readDriveSyncMeta().sessionNeedsRefresh).toBe(true);
    });
    act(() => root2.unmount());
    host2.remove();
  });
});
