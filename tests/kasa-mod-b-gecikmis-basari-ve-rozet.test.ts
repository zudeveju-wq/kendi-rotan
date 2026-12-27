// @vitest-environment happy-dom
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import {
  useDriveAutoSync,
  type DriveAutoSyncController,
  type UseDriveAutoSyncOptions,
} from "@/components/backup/useDriveAutoSync";
import { applyManualDriveSyncComplete } from "@/components/backup/useDriveAutoSyncLifecycle";
import {
  DashboardSyncBadge,
  resolveSyncBadgePresentation,
} from "@/components/dashboard/DashboardSyncBadge";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveBackup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function makeState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId: "88888888-8888-4888-8888-888888888888",
    usdTryRate: "40.00",
    holdings: [
      {
        id: "h-d1-2",
        symbol: "ASELS.IS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "50",
        marketValueTry: "12000.00",
        costTry: "9000.00",
        updatedAt: "2026-12-13T12:00:00.000Z",
      },
    ],
    cashflows: [],
    ...overrides,
  };
}

function mountEl(el: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => { root.render(el); });
  return { host, root };
}

beforeEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => { entry.root.unmount(); });
    entry.host.remove();
  }
  vi.useRealTimers();
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("Duzeltme 1 — Bulgu 3: Gecikmis Basari, Manuel Tamamlanma, Hata ve Yeniden Acilis", () => {
  it.each(["standart", "şifreli"])("%s yükleme sonrası bozuk içerik başarı olarak gösterilmez", async (mode) => {
    writeDriveAutoSyncEnabled(true);
    markLocalDataUpdatedAt("2026-12-14T12:00:00.000Z", { markDriveDirty: true });
    const reads: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/drive/v3/files/generateIds")) return Response.json({ ids: ["new_file_01"] });
      if (url.includes("spaces=appDataFolder")) return Response.json({ files: [] });
      if (init?.method === "POST") {
        return Response.json({ id: "new_file_01", modifiedTime: "2026-12-14T12:01:00.000Z" });
      }
      reads.push(url);
      return new Response("broken");
    });
    const result = await runDriveAutoPush(makeState(), "synthetic", {
      passphrase: mode === "şifreli" ? "SentetikDeneme14" : undefined,
    });
    expect(result.pushed).toBe(false);
    expect(reads).toEqual(["https://www.googleapis.com/drive/v3/files/new_file_01?alt=media"]);
    const meta = readDriveSyncMeta();
    expect(meta.dirtyAt).toBeTruthy();
    expect(meta.lastSyncErrorAt).toBeTruthy();
    expect(meta.lastAutoSyncAt).toBeNull();
    expect(meta.lastKnownRemoteFileId).toBeNull();
    expect(resolveSyncBadgePresentation({
      ...meta, autoSyncEnabled: true, isAutoSyncing: false, lastSuccessAt: meta.lastAutoSyncAt,
    }).tone).not.toBe("positive");
  });

  it("yukleme surerken ikinci degisiklik yapilirsa eski yanit dirtyAt'i temizlemez; hesap degistiyse yeni hesaba yazmaz", async () => {
    writeDriveAutoSyncEnabled(true);
    let resolveUpload!: (res: Response) => void;
    let uploadCalls = 0;
    let stored = "";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/drive/v3/files/generateIds")) return Response.json({ ids: ["file_first_1"] });
      if (url.includes("/upload/drive/v3/files") && init?.method === "POST") {
        stored = uploadedMedia(init);
        uploadCalls += 1;
        return new Promise<Response>((resolve) => { resolveUpload = resolve; });
      }
      if (url.endsWith("/file_first_1?alt=media")) return new Response(stored);
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const state1 = makeState({ usdTryRate: "40.00" });
    markLocalDataUpdatedAt("2026-12-13T16:00:00.000Z", { markDriveDirty: true });
    const pushPromise = runDriveAutoPush(state1, "ya29.tok");
    await vi.waitFor(() => expect(uploadCalls).toBe(1));

    markLocalDataUpdatedAt("2026-12-13T16:00:05.000Z", { markDriveDirty: true });
    resolveUpload(
      new Response(JSON.stringify({ id: "file_first_1", modifiedTime: "2026-12-13T16:00:01.000Z" }), { status: 200 }),
    );
    const res1 = await pushPromise;
    expect(res1.pushed).toBe(true);
    expect(res1.needsFollowUpPush).toBe(true);
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBe("file_first_1");

    // Yeniden acilista (localStorage'dan tekrar okuma) dirtyAt, son yerel zaman ve sira korunur
    const persistedAfterReload = readDriveSyncMeta();
    expect(persistedAfterReload.dirtyAt).toBe("2026-12-13T16:00:00.000Z");
    expect(persistedAfterReload.localUpdatedAt).toBe("2026-12-13T16:00:05.000Z");
    expect(persistedAfterReload.pendingChangeSeq).toBeGreaterThan(1);

    // Hesap degisimi yarisi: istek havadayken oturum sifirlanirsa eski yanit yazilmaz
    let resolveStale!: (res: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/drive/v3/files/generateIds")) return Response.json({ ids: ["file_old_acc"] });
      if (url.includes("/upload/drive/v3/files") && init?.method === "POST") {
        return new Promise<Response>((resolve) => { resolveStale = resolve; });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const stalePush = runDriveAutoPush(state1, "ya29.old");
    await vi.waitFor(() => expect(resolveStale).toBeTypeOf("function"));
    resetDriveAccountSessionMeta();
    writeDriveAutoSyncEnabled(true);
    resolveStale(
      new Response(JSON.stringify({ id: "file_old_acc", modifiedTime: "2026-12-13T17:00:00.000Z" }), { status: 200 }),
    );
    const staleRes = await stalePush;
    expect(staleRes.pushed).toBe(false);
    expect(staleRes.staleIgnored).toBe(true);
    expect(readDriveSyncMeta().lastAutoSyncAt).toBeNull();
    expect(readDriveSyncMeta().lastKnownRemoteFileId).toBeNull();
  });

  it("manuel tamamlanma eski oturumda yoksayilir, yeni degisiklik varken dirtyAt korunur; yukleme hatasinda basarisiz rozet isaretlenir", async () => {
    markLocalDataUpdatedAt("2026-12-13T16:10:00.000Z", { markDriveDirty: true });
    const started = readDriveSyncMeta();
    // Manuel islem surerken yeni degisiklik gelir
    markLocalDataUpdatedAt("2026-12-13T16:10:15.000Z", { markDriveDirty: true });

    const cancelSpy = vi.fn();
    const applied = applyManualDriveSyncComplete(
      "2026-12-13T16:10:02.000Z",
      {
        remoteFileId: "file_manual_1",
        startedEpoch: started.syncSessionEpoch,
        startedChangeSeq: started.pendingChangeSeq,
      },
      cancelSpy,
    );
    expect(applied).toBe(true);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-13T16:10:00.000Z");
    expect(readDriveSyncMeta().localUpdatedAt).toBe("2026-12-13T16:10:15.000Z");

    // Hesap sifirlandiktan sonra gelen gecikmis manuel tamamlanma yoksayilir
    resetDriveAccountSessionMeta();
    const staleApplied = applyManualDriveSyncComplete(
      "2026-12-13T16:10:20.000Z",
      {
        remoteFileId: "file_stale_manual",
        startedEpoch: started.syncSessionEpoch,
        startedChangeSeq: started.pendingChangeSeq,
      },
      cancelSpy,
    );
    expect(staleApplied).toBe(false);
    expect(readDriveSyncMeta().lastAutoSyncAt).toBeNull();

    // Otomatik yukleme 503 hatasinda dirtyAt korunur ve lastSyncErrorAt yazilir
    writeDriveAutoSyncEnabled(true);
    markLocalDataUpdatedAt("2026-12-13T16:12:00.000Z", { markDriveDirty: true });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Unavailable", { status: 503 }));
    const errRes = await runDriveAutoPush(makeState(), "ya29.tok");
    expect(errRes.pushed).toBe(false);
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-13T16:12:00.000Z");
    expect(readDriveSyncMeta().lastSyncErrorAt).not.toBeNull();
  });

  it("useDriveAutoSync yukleme surerken gelen ikinci degisikligi dusurmez, ilk istek bitince yeni yukleme planlar", async () => {
    const realSetTimeout = globalThis.setTimeout.bind(globalThis);
    const waitUntil = async (predicate: () => boolean, maxMs = 2000) => {
      const deadline = performance.now() + maxMs;
      while (performance.now() < deadline) {
        if (predicate()) return;
        await act(async () => {
          await new Promise<void>((resolve) => realSetTimeout(resolve, 5));
        });
      }
    };

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    writeDriveAutoSyncEnabled(true);
    let resolveFirst!: (res: Response) => void;
    let postCalls = 0;
    let latest = "";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") {
        return new Response(JSON.stringify({ accessToken: "tok-followup", expiresIn: 3600 }), { status: 200 });
      }
      if (url.includes("/drive/v3/files/generateIds")) {
        return Response.json({ ids: [postCalls === 0 ? "file_first_1" : "file_second_2"] });
      }
      if (url.includes("/upload/drive/v3/files") && init?.method === "POST") {
        latest = uploadedMedia(init);
        postCalls += 1;
        if (postCalls === 1) {
          return new Promise<Response>((resolve) => { resolveFirst = resolve; });
        }
        return new Response(JSON.stringify({ id: "file_second_2", modifiedTime: "2026-12-13T16:05:00.000Z" }), { status: 200 });
      }
      if (url.includes("alt=media")) return new Response(latest);
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    });

    let ctrl!: DriveAutoSyncController;
    function Harness(props: UseDriveAutoSyncOptions) {
      ctrl = useDriveAutoSync(props);
      return null;
    }

    const { root } = mountEl(
      createElement(ActionToastProvider, null, createElement(Harness, {
        state: makeState({ usdTryRate: "40.00" }), hydrated: true, userMutationSeq: 0, onRestoreState: vi.fn(),
      })),
    );
    await waitUntil(() => Boolean(ctrl));

    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(Harness, {
        state: makeState({ usdTryRate: "40.50" }), hydrated: true, userMutationSeq: 1, onRestoreState: vi.fn(),
      })));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    await waitUntil(() => postCalls === 1);

    act(() => {
      root.render(createElement(ActionToastProvider, null, createElement(Harness, {
        state: makeState({ usdTryRate: "41.00" }), hydrated: true, userMutationSeq: 2, onRestoreState: vi.fn(),
      })));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });

    await act(async () => {
      resolveFirst(new Response(JSON.stringify({ id: "file_first_1", modifiedTime: "2026-12-13T16:01:00.000Z" }), { status: 200 }));
    });
    await waitUntil(() => readDriveSyncMeta().lastAutoSyncAt === "2026-12-13T16:01:00.000Z");
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(3200); });
    await waitUntil(() => postCalls === 2);
    expect(postCalls).toBe(2);
  });
});

describe("Duzeltme 1 — Bulgu 4: Mobil Gorunum, Son Basari Saati ve 48x48 Hedef", () => {
  it("DashboardSyncBadge basarida mobilde saati gosterir, 48x48 sinifi tasir; bekleyen/kilitli/cakismali/hatali/bos durumda yesil gostermez", () => {
    const synced = resolveSyncBadgePresentation({
      autoSyncEnabled: true,
      isAutoSyncing: false,
      dirtyAt: null,
      lastSuccessAt: "2026-12-13T16:25:00.000Z",
    });
    expect(synced.tone).toBe("positive");
    expect(synced.mobileLabel).toMatch(/^\d{2}:\d{2}$/);
    expect(synced.desktopLabel).toMatch(/^Yedekli · \d{2}:\d{2}$/);

    const nonGreenCases = [
      { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: "2026-12-13T16:26:00.000Z", lastSuccessAt: "2026-12-13T16:25:00.000Z" },
      { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, lastSuccessAt: "2026-12-13T16:25:00.000Z", e2eeSyncPaused: true },
      { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, lastSuccessAt: "2026-12-13T16:25:00.000Z", hasConflict: true },
      { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, lastSuccessAt: "2026-12-13T16:25:00.000Z", lastSyncErrorAt: "2026-12-13T16:27:00.000Z" },
      { autoSyncEnabled: true, isAutoSyncing: false, dirtyAt: null, lastSuccessAt: null },
    ];
    for (const c of nonGreenCases) {
      expect(resolveSyncBadgePresentation(c).tone).not.toBe("positive");
    }

    const { host } = mountEl(
      createElement(DashboardSyncBadge, {
        autoSyncEnabled: true,
        isAutoSyncing: false,
        dirtyAt: null,
        lastSuccessAt: "2026-12-13T16:25:00.000Z",
        onClick: vi.fn(),
      }),
    );
    const btn = host.querySelector<HTMLButtonElement>('[data-testid="header-backup-status-button"]')!;
    expect(btn.className).toContain("min-h-[48px]");
    expect(btn.className).toContain("min-w-[48px]");
    expect(btn.getAttribute("aria-label")).toMatch(/Google Drive yedeği güncel\. Son başarılı yedek \d{2}:\d{2}\./);
    expect(btn.querySelector('[data-sync-indicator="check"]')).toBeTruthy();
    expect(btn.querySelector("span.hidden.sm\\:inline")?.textContent).toMatch(/^Yedekli · \d{2}:\d{2}$/);
  });
});
