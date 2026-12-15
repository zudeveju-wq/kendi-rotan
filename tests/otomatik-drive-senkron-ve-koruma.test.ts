// @vitest-environment happy-dom
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { DRIVE_LAST_BACKUP_STORAGE_KEY, writeLastDriveBackupAt } from "@/components/backup/backupUiHelpers";
import {
  DRIVE_AUTO_SYNC_ENABLED_KEY, readDriveAutoSyncEnabled, readDriveSyncMeta,
  updateDriveSyncMeta, writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  lockDriveSessionPassphrase,
  unlockDriveSessionPassphrase,
} from "@/components/backup/driveSessionMemory";
import {
  useDriveAutoSync, type DriveAutoSyncController, type UseDriveAutoSyncOptions,
} from "@/components/backup/useDriveAutoSync";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { DRIVE_APPDATA_SCOPE, clearGoogleDriveToken, trySilentAccessToken } from "@/lib/backup/googleDriveAuth";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountEl(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => { root.render(element); });
  return { host, root };
}

function makeRealState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "33333333-3333-4333-8333-333333333333",
    isDemoData: false,
    usdTryRate: "39.00",
    holdings: [
      {
        id: "h-real-1", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST",
        currency: "TRY", quantity: "100", marketValueTry: "32000.00", costTry: "25000.00",
        updatedAt: "2026-12-09T10:00:00.000Z",
      },
    ],
    cashflows: [],
    ...overrides,
  };
}

function installFakeGis(options: { onCodeClient?: () => void } = {}) {
  (globalThis as unknown as { google?: unknown }).google = {
    accounts: {
      oauth2: {
        initCodeClient: (cfg: {
          callback: (res: { code?: string; scope?: string; error?: string }) => void;
        }) => ({
          requestCode: () => {
            options.onCodeClient?.();
            cfg.callback({
              code: "gis-auth-code-1",
              scope: DRIVE_APPDATA_SCOPE,
            });
          },
        }),
      },
    },
  };
}

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { value, configurable: true });
}

async function flushAsyncIo(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => realSetTimeout(resolve, 2));
    });
  }
}

async function waitUntil(predicate: () => boolean, maxWaitMs = 3000) {
  const deadline = performance.now() + maxWaitMs;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await act(async () => {
      await new Promise<void>((resolve) => realSetTimeout(resolve, 5));
    });
  }
}

beforeEach(() => {
  clearGoogleDriveToken();
  lockDriveSessionPassphrase();
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
  delete (globalThis as unknown as { google?: unknown }).google;
  setOnline(true);
});

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => { entry.root.unmount(); });
    entry.host.remove();
  }
  await flushAsyncIo(4);
  vi.useRealTimers();
  clearGoogleDriveToken();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
  setOnline(true);
});

describe("Otomatik Google Drive Senkronu ve Eski Yedek Ezme Koruması", () => {
  it("değişiklik sonrası 3 saniyelik debounce ile arka planda otomatik yedekler ve demo modunda asla gönderim yapmaz", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    installFakeGis();
    writeDriveAutoSyncEnabled(true);
    unlockDriveSessionPassphrase("OtoSenkronParola2026!");
    let uploadCalls = 0;
    let stored = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(
          JSON.stringify({ accessToken: "auto-push-tok", expiresIn: 3600, hasRefreshCookie: true }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/drive/v3/files/generateIds")) return Response.json({ ids: ["drive_auto_1"] });
      if (url.includes("alt=media")) return new Response(stored);
      if (url.includes("/upload/drive/v3/files") && (init?.method === "POST" || init?.method === "PATCH")) {
        stored = uploadedMedia(init);
        uploadCalls += 1;
        return Response.json({ id: "drive_auto_1", modifiedTime: "2026-12-09T12:00:05.000Z" });
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
    });

    let controller!: DriveAutoSyncController;
    function Harness(props: UseDriveAutoSyncOptions) {
      controller = useDriveAutoSync(props);
      return null;
    }

    const onRestore = vi.fn();
    let currentState = makeRealState();
    const { root } = mountEl(
      createElement(ActionToastProvider, null, createElement(Harness, {
        state: currentState, hydrated: true, userMutationSeq: 0, onRestoreState: onRestore,
      })),
    );
    await flushAsyncIo();

    currentState = makeRealState({ usdTryRate: "40.25" });
    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(Harness, {
        state: currentState, hydrated: true, userMutationSeq: 1, onRestoreState: onRestore,
      })));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(uploadCalls).toBe(0);
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    await waitUntil(
      () =>
        uploadCalls === 1 &&
        readDriveSyncMeta().dirtyAt === null &&
        controller.syncMeta.lastAutoSyncAt === "2026-12-09T12:00:05.000Z",
    );
    expect(uploadCalls).toBe(1);
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    expect(controller.syncMeta.lastAutoSyncAt).toBe("2026-12-09T12:00:05.000Z");

    // Demo modunda degisiklik ASLA Drive'a yuklenmemeli
    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(Harness, {
        state: createDefaultState(), hydrated: true, userMutationSeq: 2, onRestoreState: onRestore,
      })));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    await flushAsyncIo();
    expect(uploadCalls).toBe(1);
  });

  it("çevrimdışıyken bekleyen değişiklik (dirtyAt) rozetini saklar, internet gelince otomatik gönderir; sessiz token yenileme başarısızsa sakin oturum rozeti gösterir", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    let popupCalls = 0;
    installFakeGis({ onCodeClient: () => { popupCalls += 1; } });
    writeDriveAutoSyncEnabled(true);
    unlockDriveSessionPassphrase("OtoSenkronParola2026!");
    setOnline(false);
    let uploadCalls = 0;
    let stored = "";
    let refreshCalls = 0;
    let failRefresh = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        refreshCalls += 1;
        if (failRefresh) {
          return new Response(JSON.stringify({ code: "REAUTH_REQUIRED" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({ accessToken: "online-flush-tok", expiresIn: 3600, hasRefreshCookie: true }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/drive/v3/files/generateIds")) return Response.json({ ids: ["drive_auto_2"] });
      if (url.includes("alt=media")) return new Response(stored);
      if (url.includes("/upload/drive/v3/files") && (init?.method === "POST" || init?.method === "PATCH")) {
        stored = uploadedMedia(init);
        uploadCalls += 1;
        return Response.json({ id: "drive_auto_2", modifiedTime: "2026-12-09T13:15:00.000Z" });
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
    });

    const initial = makeRealState();
    const { host, root } = mountEl(
      createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, {
        state: initial, onRestoreState: vi.fn(),
      })),
    );
    expect(host.querySelector('[data-testid="drive-auto-sync-toggle"]')?.getAttribute("aria-checked")).toBe("true");
    expect(window.localStorage.getItem(DRIVE_AUTO_SYNC_ENABLED_KEY)).toBe("1");

    const updated = makeRealState({
      holdings: [
        ...initial.holdings,
        {
          id: "h-offline-2", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
          quantity: "50", marketValueTry: "4500.00", costTry: "4000.00", updatedAt: "2026-12-09T13:10:00.000Z",
        },
      ],
    });
    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, {
        state: updated, onRestoreState: vi.fn(),
      })));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(3200); });
    await waitUntil(() => host.querySelector('[data-testid="drive-pending-changes-badge"]') !== null);
    expect(uploadCalls).toBe(0);
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();
    expect(host.querySelector('[data-testid="drive-pending-changes-badge"]')?.textContent).toContain(
      "Senkron bekleyen değişiklik var",
    );

    setOnline(true);
    act(() => { window.dispatchEvent(new Event("online")); });
    await waitUntil(
      () =>
        uploadCalls === 1 &&
        readDriveSyncMeta().dirtyAt === null &&
        host.querySelector('[data-testid="drive-pending-changes-badge"]') === null,
    );
    expect(uploadCalls).toBe(1);
    expect(refreshCalls).toBeGreaterThanOrEqual(1);
    expect(popupCalls).toBe(0);
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    expect(host.querySelector('[data-testid="drive-pending-changes-badge"]')).toBeNull();

    // Sessiz token yenileme basarisiz oldugunda sakin oturum rozeti gosterilmeli
    clearGoogleDriveToken();
    failRefresh = true;
    expect(await trySilentAccessToken()).toBeNull();
    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, {
        state: makeRealState({ usdTryRate: "41.50" }), onRestoreState: vi.fn(),
      })));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(3200); });
    await waitUntil(
      () =>
        host.querySelector('[data-testid="drive-session-refresh-badge"]') !== null &&
        host.querySelector('[data-testid="drive-pending-changes-badge"]') !== null,
    );
    expect(host.querySelector('[data-testid="drive-session-refresh-badge"]')?.textContent).toContain(
      "Google Drive oturumu yenileme bekliyor",
    );
    expect(host.querySelector('[data-testid="drive-pending-changes-badge"]')?.textContent).toContain(
      "Senkron bekleyen değişiklik var",
    );
  });

  it("Senaryo A ve B: Drive daha yeniyse bildirim/tek tıkla yükleme sunar; cihaz daha yeniyse Poka-Yoke kırmızı/amber uyarısı gösterir", async () => {
    installFakeGis();
    writeDriveAutoSyncEnabled(true);
    writeLastDriveBackupAt("2026-12-08T09:00:00.000Z");

    const newerEnvelope = await createBackupEnvelope(makeRealState({ usdTryRate: "42.75" }), {
      now: new Date("2026-12-09T14:30:00.000Z"),
    });
    const newerJson = serializeBackupEnvelope(newerEnvelope);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh" || url === "/api/auth/drive/exchange") {
        return new Response(
          JSON.stringify({ accessToken: "pull-tok-1", expiresIn: 3600, hasRefreshCookie: true }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return url.includes("spaces=appDataFolder")
        ? new Response(
            JSON.stringify({ files: [{ id: "drive_newer_1", modifiedTime: "2026-12-09T14:30:00.000Z" }] }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          )
        : new Response(newerJson, { status: 200, headers: { "Content-Type": "application/json" } });
    });

    const onRestoreA = vi.fn();
    const mountA = mountEl(
      createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, {
        state: createDefaultState(), onRestoreState: onRestoreA,
      })),
    );
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });

    const banner = mountA.host.querySelector('[data-testid="drive-newer-backup-banner"]');
    expect(banner?.textContent).toContain("Diğer cihazdan daha yeni bir yedek bulundu");
    expect(banner?.textContent).toContain("Tek Tıkla Yükle");
    await act(async () => {
      mountA.host.querySelector<HTMLButtonElement>('[data-testid="drive-newer-backup-load-btn"]')!.click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(onRestoreA).toHaveBeenCalledTimes(1);
    expect(onRestoreA.mock.calls[0]?.[0]).toMatchObject({ usdTryRate: "42.75" });

    act(() => { mountA.root.unmount(); });
    mountA.host.remove();
    mounted.pop();

    // Senaryo B: Cihazda daha yeni yerel degisiklik varken eski Drive yedegini geri yukleme uyarisi
    writeDriveAutoSyncEnabled(false);
    updateDriveSyncMeta({
      localUpdatedAt: "2026-12-09T16:45:00.000Z",
      dirtyAt: "2026-12-09T16:45:00.000Z",
    });
    const olderEnvelope = await createBackupEnvelope(makeRealState({ usdTryRate: "37.00" }), {
      now: new Date("2026-12-08T08:00:00.000Z"),
    });
    const olderJson = serializeBackupEnvelope(olderEnvelope);
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh" || url === "/api/auth/drive/exchange") {
        return new Response(
          JSON.stringify({ accessToken: "pull-tok-2", expiresIn: 3600, hasRefreshCookie: true }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return url.includes("spaces=appDataFolder")
        ? new Response(
            JSON.stringify({ files: [{ id: "drive_old_1", modifiedTime: "2026-12-08T08:00:00.000Z" }] }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          )
        : new Response(olderJson, { status: 200, headers: { "Content-Type": "application/json" } });
    });

    const onRestoreB = vi.fn();
    const mountB = mountEl(
      createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, {
        state: makeRealState(), onRestoreState: onRestoreB,
      })),
    );
    await act(async () => {
      mountB.host.querySelector<HTMLButtonElement>('[data-testid="drive-restore-btn"]')!.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    const warning = mountB.host.querySelector('[data-testid="restore-local-newer-warning"]');
    expect(warning?.textContent).toContain(
      "Dikkat: Bu cihazda Drive yedeğinden daha yeni değişiklikler var. Devam ederseniz bu cihazdaki son işlemler silinir.",
    );
    expect(onRestoreB).not.toHaveBeenCalled();
    expect(readDriveAutoSyncEnabled()).toBe(false);
    expect(window.localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY)).toBe("2026-12-09T14:30:00.000Z");
  });
});
