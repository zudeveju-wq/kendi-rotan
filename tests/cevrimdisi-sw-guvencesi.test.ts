// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OfflineStatusBanner } from "@/components/pwa/OfflineStatusBanner";

const ROOT = path.resolve(__dirname, "..");

type SwListener = (event: unknown) => void;

function createSwHarness(options?: {
  initialCache?: Record<string, Response>;
  fetchImpl?: (req: Request) => Promise<Response>;
}) {
  const listeners = new Map<string, SwListener>();
  const cacheStores = new Map<string, Map<string, Response>>();
  const putCalls: Array<{ cacheName: string; url: string }> = [];

  if (options?.initialCache) {
    const store = new Map<string, Response>();
    for (const [key, res] of Object.entries(options.initialCache)) {
      store.set(key, res);
    }
    cacheStores.set("kendi-rotan-v2026-12-11", store);
  }
  cacheStores.set("kendi-rotan-v5", new Map());

  const getStore = (name: string) => {
    let store = cacheStores.get(name);
    if (!store) {
      store = new Map<string, Response>();
      cacheStores.set(name, store);
    }
    return store;
  };

  const cachesMock = {
    open: vi.fn(async (name: string) => {
      const store = getStore(name);
      return {
        addAll: vi.fn(async (urls: string[]) => {
          for (const url of urls) {
            store.set(`https://kendirotan.app${url}`, new Response("ok", { status: 200 }));
          }
        }),
        put: vi.fn(async (req: Request | string, res: Response) => {
          const url = typeof req === "string" ? req : req.url;
          putCalls.push({ cacheName: name, url });
          store.set(url, res);
        }),
      };
    }),
    keys: vi.fn(async () => [...cacheStores.keys()]),
    delete: vi.fn(async (name: string) => cacheStores.delete(name)),
    match: vi.fn(async (req: Request | string) => {
      const raw = typeof req === "string" ? req : req.url;
      const key = raw.startsWith("http") ? raw : `https://kendirotan.app${raw}`;
      for (const store of cacheStores.values()) {
        const hit = store.get(key);
        if (hit) return hit.clone();
      }
      return undefined;
    }),
  };

  const selfMock = {
    location: { origin: "https://kendirotan.app" },
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
    addEventListener: vi.fn((type: string, cb: SwListener) => {
      listeners.set(type, cb);
    }),
  };

  const fetchMock = vi.fn(
    options?.fetchImpl ?? (async () => new Response("network-ok", { status: 200 })),
  );

  const swCode = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  vm.runInNewContext(swCode, {
    self: selfMock,
    caches: cachesMock,
    fetch: fetchMock,
    Response,
    Request,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  const dispatchFetch = (request: {
    url: string;
    method?: string;
    mode?: string;
    headers?: Headers;
  }): Promise<Response> | null => {
    const handler = listeners.get("fetch");
    if (!handler) throw new Error("fetch listener yok");
    let responded: Promise<Response> | null = null;
    handler({
      request: {
        url: request.url,
        method: request.method ?? "GET",
        mode: request.mode ?? "cors",
        headers: request.headers ?? new Headers(),
      },
      respondWith: (promise: Promise<Response> | Response) => {
        responded = Promise.resolve(promise);
      },
    });
    return responded;
  };

  return { listeners, cacheStores, putCalls, cachesMock, selfMock, fetchMock, dispatchFetch };
}

describe("Cevrimdisi Service Worker ve Arayuz Guvencesi", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
    vi.restoreAllMocks();
  });

  it("activate asamasinda eski onbellekleri temizler ve clients.claim cagirir", async () => {
    const sw = createSwHarness();
    const activateHandler = sw.listeners.get("activate");
    expect(activateHandler).toBeDefined();

    let waitPromise: Promise<unknown> | null = null;
    activateHandler?.({
      waitUntil: (p: Promise<unknown>) => {
        waitPromise = p;
      },
    });
    await waitPromise;

    expect(sw.cacheStores.has("kendi-rotan-v5")).toBe(false);
    expect(sw.selfMock.clients.claim).toHaveBeenCalledTimes(1);
  });

  it("navigasyon cevrimdisiyken onbellekteki uygulama kabugunu (/) doner, beyaz ekran vermez", async () => {
    const sw = createSwHarness({
      initialCache: {
        "https://kendirotan.app/": new Response("<html><body>App Shell</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        }),
      },
      fetchImpl: async () => {
        throw new Error("Network offline");
      },
    });

    const responsePromise = sw.dispatchFetch({
      url: "https://kendirotan.app/portfoy",
      mode: "navigate",
    });
    expect(responsePromise).not.toBeNull();
    const res = await responsePromise!;
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("App Shell");
  });

  it("/api/vault, /api/stats, Google OAuth/Drive ve yazma isteklerini asla onbellege almaz", async () => {
    const sw = createSwHarness();

    const blockedUrls = [
      { url: "https://kendirotan.app/api/vault", method: "GET" },
      { url: "https://kendirotan.app/api/stats", method: "GET" },
      { url: "https://kendirotan.app/api/auth/session", method: "GET" },
      { url: "https://accounts.google.com/o/oauth2/v2/auth", method: "GET" },
      { url: "https://www.googleapis.com/drive/v3/files", method: "GET" },
      { url: "https://kendirotan.app/api/market-prices", method: "POST" },
      { url: "https://kendirotan.app/api/vault", method: "PUT" },
      { url: "https://kendirotan.app/api/vault", method: "DELETE" },
    ];

    for (const item of blockedUrls) {
      const res = sw.dispatchFetch(item);
      expect(res, `${item.method} ${item.url} SW tarafindan yakalanmamali`).toBeNull();
    }
    expect(sw.putCalls).toHaveLength(0);
  });

  it("/api/market-prices yalnizca gecerli 200 JSON yanitini onbellege yazar, hatada eski cache doner", async () => {
    let failNetwork = false;
    const sw = createSwHarness({
      fetchImpl: async () => {
        if (failNetwork) throw new Error("offline");
        return new Response(JSON.stringify({ configured: true, assets: [{ symbol: "THYAO.IS" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    const okRes = await sw.dispatchFetch({ url: "https://kendirotan.app/api/market-prices" })!;
    expect(okRes.status).toBe(200);
    expect(sw.putCalls.some((c) => c.url === "https://kendirotan.app/api/market-prices")).toBe(true);

    failNetwork = true;
    const offlineRes = await sw.dispatchFetch({ url: "https://kendirotan.app/api/market-prices" })!;
    expect(offlineRes.status).toBe(200);
    const body = (await offlineRes.json()) as { assets?: Array<{ symbol: string }> };
    expect(body.assets?.[0]?.symbol).toBe("THYAO.IS");

    const errSw = createSwHarness({
      fetchImpl: async () => new Response("server error", { status: 500 }),
    });
    const errRes = await errSw.dispatchFetch({ url: "https://kendirotan.app/api/market-prices" })!;
    expect(errRes.status).toBe(500);
    expect(errSw.putCalls).toHaveLength(0);
  });

  it("OfflineStatusBanner cevrimdisi iken sakin bilgi gosterir ve cevrimici olunca kapanir", () => {
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(createElement(OfflineStatusBanner));
    });
    const banner = container.querySelector('[data-testid="offline-status-banner"]');
    expect(banner?.textContent).toContain("Çevrimdışı mod — kayıtlı verilerin gösteriliyor");

    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(container.querySelector('[data-testid="offline-status-banner"]')).toBeNull();
  });
});
