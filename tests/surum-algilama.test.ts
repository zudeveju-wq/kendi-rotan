// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { VersionUpdateBanner } from "@/components/pwa/VersionUpdateBanner";
import { createVersionMonitor } from "@/components/pwa/versionMonitor";
import {
  LATEST_BUILD_STORAGE_KEY,
  VERSION_RELOAD_FLAG_KEY,
  evaluateVersionWriteGate,
  getVersionSignalSnapshot,
  resetVersionSignalForTests,
} from "@/components/pwa/versionStaleSignal";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => { map.delete(k); },
    setItem: (k, v) => { map.set(k, String(v)); },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("Surum algilama ve otomatik yenileme (V1-V2, V6-V14, V20-V23, V25)", () => {
  let localStore: Storage;
  let sessionStore: Storage;
  let mounted: { root: Root; host: HTMLDivElement } | null = null;

  beforeEach(() => {
    localStore = makeMemoryStorage();
    sessionStore = makeMemoryStorage();
    resetVersionSignalForTests("build-v1");
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted!.root.unmount());
      mounted.host.remove();
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  it("V1: Tek sekme, sunucu = kendi kimlik -> eski degil, yazma acik, kayit = kendi", async () => {
    let nowMs = 1_700_000_000_000;
    const fetchMock = vi.fn(async () => jsonResponse({ buildId: "build-v1" }));
    const reload = vi.fn();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: fetchMock,
      now: () => nowMs,
      localStorage: localStore,
      sessionStorage: sessionStore,
      reload,
      registerSw: vi.fn(),
      getVisibilityState: () => "visible",
    });

    await monitor.checkNow({ isInitial: true, bypassThrottle: true });
    expect(getVersionSignalSnapshot().status).toBe("current");
    expect(evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v1" }).blocked).toBe(false);
    expect(JSON.parse(localStore.getItem(LATEST_BUILD_STORAGE_KEY) ?? "{}")).toEqual({
      buildId: "build-v1",
      requestedAt: 1_700_000_000_000,
    });
    expect(reload).not.toHaveBeenCalled();

    nowMs += 65_000;
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(getVersionSignalSnapshot().status).toBe("current");
    expect(reload).not.toHaveBeenCalled();
  });

  it("V2: Sunucu farkli, form yok, gizli -> gorunur geciste tek otomatik yenileme ve SW kaydi", async () => {
    const nowMs = 1_700_000_000_000;
    const fetchMock = vi.fn(async () => jsonResponse({ buildId: "build-v2" }));
    const reload = vi.fn();
    const registerSw = vi.fn();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: fetchMock,
      now: () => nowMs,
      localStorage: localStore,
      sessionStorage: sessionStore,
      reload,
      registerSw,
      hasOpenUi: () => false,
      isBackupInFlight: () => false,
      getVisibilityState: () => "visible",
    });

    await monitor.handleVisibilityChange("visible", "hidden");
    expect(getVersionSignalSnapshot().status).toBe("stale");
    expect(evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v1" }).blocked).toBe(true);
    expect(registerSw).toHaveBeenCalledWith("build-v2");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStore.getItem(VERSION_RELOAD_FLAG_KEY) ?? "{}")).toEqual({
      from: "build-v1",
      to: "build-v2",
    });
  });

  it("V6: Cevrimdisi ve kayit yok (veya kendi kimligine esit) -> K1=a eski degil, yazma acik", async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    const monitor = createVersionMonitor({ ownBuildId: "build-v1", fetchFn: fetchMock, now: () => 1_700_000_000_000, localStorage: localStore, sessionStorage: sessionStore, reload: vi.fn() });
    await monitor.checkNow({ isInitial: true, bypassThrottle: true });
    expect(getVersionSignalSnapshot().status).toBe("current");
    expect(evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v1" }).blocked).toBe(false);
  });

  it("V7 & V20: Cevrimdisi acilis + kayit farkli -> once denetleniyor, zaman asiminda/hatada eski", async () => {
    localStore.setItem(
      LATEST_BUILD_STORAGE_KEY,
      JSON.stringify({ buildId: "build-v2", requestedAt: 1_700_000_000_000 }),
    );
    const deferred = createDeferred<Response>();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: vi.fn(() => deferred.promise),
      now: () => 1_700_000_010_000,
      localStorage: localStore,
      sessionStorage: sessionStore,
      reload: vi.fn(),
    });

    const checkPromise = monitor.startInitialCheck();
    // Ilk sonuc gelmeden "denetleniyor" durumunda yazma reddedilir
    const duringCheck = evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v1" });
    expect(duringCheck.status).toBe("checking");
    expect(duringCheck.blocked).toBe(true);
    expect(duringCheck.message).toBe("Sürüm denetleniyor, birkaç saniye sonra tekrar deneyin.");

    deferred.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    await checkPromise;

    const afterTimeout = evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v1" });
    expect(afterTimeout.status).toBe("stale");
    expect(afterTimeout.blocked).toBe(true);
  });

  it("V8: 500, HTML, {buildId:0}, uzun dize, __proto__ ve zaman asimi durumu degistirmez", async () => {
    const badResponses: Array<() => Promise<Response>> = [
      async () => jsonResponse({ error: "fail" }, 500),
      async () => new Response("<html>err</html>", { status: 200, headers: { "Content-Type": "text/html" } }),
      async () => jsonResponse({ buildId: 0 }),
      async () => jsonResponse({ buildId: "cok-uzun-build-id-123456" }),
      async () => new Response('{"__proto__":{"buildId":"build-v2"},"buildId":"build-v2"}', { status: 200 }),
      async () => { throw new Error("timeout"); },
    ];

    for (const responder of badResponses) {
      resetVersionSignalForTests("build-v1");
      const storage = makeMemoryStorage();
      const monitor = createVersionMonitor({
        ownBuildId: "build-v1",
        fetchFn: vi.fn(responder),
        now: () => 1_700_000_000_000,
        localStorage: storage,
        sessionStorage: sessionStore,
        reload: vi.fn(),
      });
      await monitor.checkNow({ isInitial: true, bypassThrottle: true });
      expect(getVersionSignalSnapshot().status).toBe("current");
      expect(storage.getItem(LATEST_BUILD_STORAGE_KEY)).toBeNull();
      expect(evaluateVersionWriteGate({ storage, ownBuildId: "build-v1" }).blocked).toBe(false);
    }
  });

  it("V9: Sunucu onceki kimlige donerse (rollback) yeni kimlikli sekme eski olur", async () => {
    resetVersionSignalForTests("build-v2");
    const monitor = createVersionMonitor({ ownBuildId: "build-v2", fetchFn: vi.fn(async () => jsonResponse({ buildId: "build-v1" })), now: () => 1_700_000_050_000, localStorage: localStore, sessionStorage: sessionStore, reload: vi.fn() });
    await monitor.checkNow({ isInitial: true, bypassThrottle: true });
    expect(getVersionSignalSnapshot().status).toBe("stale");
    expect(getVersionSignalSnapshot().targetBuildId).toBe("build-v1");
  });

  it("V10: Otomatik yenileme sonrasi kimlik hala from ise ikinci otomatik yenileme yok, bant kalir", async () => {
    sessionStore.setItem(VERSION_RELOAD_FLAG_KEY, JSON.stringify({ from: "build-v1", to: "build-v2" }));
    const reload = vi.fn();
    const monitor = createVersionMonitor({ ownBuildId: "build-v1", fetchFn: vi.fn(async () => jsonResponse({ buildId: "build-v2" })), now: () => 1_700_000_000_000, localStorage: localStore, sessionStorage: sessionStore, reload, hasOpenUi: () => false });
    await monitor.handleVisibilityChange("visible", "hidden");
    expect(getVersionSignalSnapshot().status).toBe("stale");
    expect(reload).not.toHaveBeenCalled();
  });

  it("V11: Acilista kayit farkli ama sunucu = kendi -> guncel olur, kayit yenilenir, bant yok", async () => {
    localStore.setItem(
      LATEST_BUILD_STORAGE_KEY,
      JSON.stringify({ buildId: "build-old", requestedAt: 1_699_000_000_000 }),
    );
    sessionStore.setItem(VERSION_RELOAD_FLAG_KEY, JSON.stringify({ from: "build-old", to: "build-v1" }));
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: vi.fn(async () => jsonResponse({ buildId: "build-v1" })),
      now: () => 1_700_000_000_000,
      localStorage: localStore,
      sessionStorage: sessionStore,
      reload: vi.fn(),
    });

    await monitor.startInitialCheck();
    expect(getVersionSignalSnapshot().status).toBe("current");
    expect(JSON.parse(localStore.getItem(LATEST_BUILD_STORAGE_KEY) ?? "{}").buildId).toBe("build-v1");
    expect(sessionStore.getItem(VERSION_RELOAD_FLAG_KEY)).toBeNull();
  });

  it("V12 & V21: controllerchange kismayi atlar; sunucu farkliysa eski+yenileme, esitse kilit yok", async () => {
    let serverBuild = "build-v1";
    const reload = vi.fn();
    const fetchMock = vi.fn(async () => jsonResponse({ buildId: serverBuild }));
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: fetchMock,
      now: () => 1_700_000_000_000,
      localStorage: localStore,
      sessionStorage: sessionStore,
      reload,
      hasOpenUi: () => false,
    });

    await monitor.checkNow({ isInitial: true, bypassThrottle: true });
    // V21: Ayni kimlikte controllerchange kismayi atlar ama kilit/yenileme yapmaz
    await monitor.handleControllerChange();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getVersionSignalSnapshot().status).toBe("current");
    expect(reload).not.toHaveBeenCalled();

    // V12: Farkli kimlikte controllerchange eski yapar ve form yoksa tek yenileme yapar
    serverBuild = "build-v2";
    await monitor.handleControllerChange();
    expect(getVersionSignalSnapshot().status).toBe("stale");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("V13: iOS sahte visibilitychange 60 sn icinde ikinci istek atmaz", async () => {
    let nowMs = 1_700_000_000_000;
    const fetchMock = vi.fn(async () => jsonResponse({ buildId: "build-v1" }));
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: fetchMock,
      now: () => nowMs,
      localStorage: localStore,
      sessionStorage: sessionStore,
      reload: vi.fn(),
    });

    await monitor.handleVisibilityChange("visible", "visible");
    nowMs += 15_000;
    await monitor.handleVisibilityChange("visible", "visible");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("V22: sessionStorage yazma hata firlatirsa otomatik yenileme yok, bant kalir", async () => {
    const brokenSession: Storage = {
      ...makeMemoryStorage(),
      setItem: () => { throw new Error("QuotaExceededError"); },
    };
    const reload = vi.fn();
    const monitor = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: vi.fn(async () => jsonResponse({ buildId: "build-v2" })),
      now: () => 1_700_000_000_000,
      localStorage: localStore,
      sessionStorage: brokenSession,
      reload,
      hasOpenUi: () => false,
    });

    await monitor.handleVisibilityChange("visible", "hidden");
    expect(getVersionSignalSnapshot().status).toBe("stale");
    expect(reload).not.toHaveBeenCalled();
  });

  it("V25: Gecikmis eski yanit (t1 < t2) B'nin yazdigi yeni kaydi ezemez ve B kilitlenmez", async () => {
    const deferredA = createDeferred<Response>();
    const monitorA = createVersionMonitor({
      ownBuildId: "build-v1",
      fetchFn: vi.fn(() => deferredA.promise),
      now: () => 1_700_000_001_000,
      localStorage: localStore,
      sessionStorage: sessionStore,
      reload: vi.fn(),
    });

    const pendingA = monitorA.checkNow({ bypassThrottle: true });
    // B t2 > t1 aninda yeni surumu alip kayda yazar
    localStore.setItem(
      LATEST_BUILD_STORAGE_KEY,
      JSON.stringify({ buildId: "build-v2", requestedAt: 1_700_000_002_000 }),
    );
    // A'nin t1'de baslayan eski yaniti gec doner
    deferredA.resolve(jsonResponse({ buildId: "build-v1" }));
    await pendingA;

    expect(JSON.parse(localStore.getItem(LATEST_BUILD_STORAGE_KEY) ?? "{}")).toEqual({
      buildId: "build-v2",
      requestedAt: 1_700_000_002_000,
    });
    resetVersionSignalForTests("build-v2");
    expect(evaluateVersionWriteGate({ storage: localStore, ownBuildId: "build-v2" }).blocked).toBe(false);
  });

  it("V14 & V23: Bant tutar icermez, role=status ve 48px hedef tasir; acik formda iki adimli onay ister", () => {
    const onReload = vi.fn();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted = { root, host };

    act(() => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: true },
          React.createElement(VersionUpdateBanner, { hasOpenDraft: true, onReload }),
        ),
      );
    });

    const banner = host.querySelector('[data-testid="version-update-banner"]');
    expect(banner?.getAttribute("role")).toBe("status");
    expect(banner?.textContent).toContain("Uygulamanın yeni sürümü hazır.");
    expect(banner?.textContent).not.toMatch(/[₺$€]\s?\d/);

    const reloadBtn = host.querySelector<HTMLButtonElement>('[data-testid="version-update-reload-btn"]')!;
    expect(reloadBtn.className).toContain("min-h-[48px]");

    // V23: Ilk dokunus yenilemez, uyari + Yine de yenile cikar
    act(() => reloadBtn.click());
    expect(onReload).not.toHaveBeenCalled();
    expect(banner?.textContent).toContain("Açık formdaki yazdıklarınız kaybolacak.");

    const confirmBtn = host.querySelector<HTMLButtonElement>('[data-testid="version-update-confirm-reload-btn"]')!;
    expect(confirmBtn.className).toContain("min-h-[48px]");
    act(() => confirmBtn.click());
    expect(onReload).toHaveBeenCalledTimes(1);
  });
});
