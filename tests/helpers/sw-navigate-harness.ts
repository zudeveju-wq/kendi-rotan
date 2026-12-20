import fs from "node:fs";
import path from "node:path";
import { setImmediate as nativeSetImmediate } from "node:timers";
import vm from "node:vm";
import { vi } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
export const SW_PATH = path.join(ROOT, "public/sw.js");
export const NO_STORE = "private, no-cache, no-store, max-age=0, must-revalidate";

type SwListener = (event: unknown) => void;

export interface SwHarnessOptions {
  swCode?: string;
  scriptHref?: string;
  initialCache?: Record<string, Response>;
  fetchImpl?: (req: Request | string, init?: RequestInit) => Promise<Response>;
  matchImpl?: (req: Request | string) => Promise<Response | undefined>;
}

export function htmlRes(body: string, extraHeaders?: Record<string, string>) {
  return new Response(`<html><body>${body}</body></html>`, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", ...(extraHeaders ?? {}) },
  });
}

function resolveHarnessCacheName(scriptHref: string): string {
  try {
    const raw = new URL(scriptHref).searchParams.get("v") || "";
    const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 32);
    return `kendi-rotan-${cleaned || "v1"}`;
  } catch {
    return "kendi-rotan-v1";
  }
}

export function createNavigateSwHarness(options?: SwHarnessOptions) {
  const listeners = new Map<string, SwListener>();
  const cacheStores = new Map<string, Map<string, Response>>();
  const putCalls: Array<{ cacheName: string; url: string }> = [];
  const openCalls: string[] = [];
  const pendingPromises = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => {
    pendingPromises.add(p);
    p.finally(() => {
      pendingPromises.delete(p);
    }).catch(() => undefined);
    return p;
  };
  const scriptHref = options?.scriptHref ?? "https://kendirotan.app/sw.js?v=80a42fa111f6";
  const cacheName = resolveHarnessCacheName(scriptHref);

  if (options?.initialCache) {
    cacheStores.set(cacheName, new Map(Object.entries(options.initialCache)));
  }

  const normalizeKey = (req: Request | string) => {
    const raw = typeof req === "string" ? req : req.url;
    return raw.startsWith("http") ? raw : `https://kendirotan.app${raw}`;
  };

  const fetchMock = vi.fn(options?.fetchImpl ?? (async () => new Response("ok", { status: 200 })));

  const cachesMock = {
    open: vi.fn((name: string) =>
      track(
        (async () => {
          openCalls.push(name);
          let store = cacheStores.get(name);
          if (!store) {
            store = new Map<string, Response>();
            cacheStores.set(name, store);
          }
          const put = vi.fn((req: Request | string, res: Response) => {
            const url = normalizeKey(req);
            const p = Promise.resolve().then(() => {
              putCalls.push({ cacheName: name, url });
              store!.set(url, res);
            });
            return track(p);
          });
          const addAll = vi.fn((requests: Array<Request | string>) =>
            track(
              (async () => {
                const fetched = await Promise.all(
                  requests.map(async (req) => {
                    const res = await fetchMock(req);
                    if (!res || !res.ok) {
                      throw new TypeError(
                        `addAll failed: ${normalizeKey(req)} (${res?.status ?? "unknown"})`,
                      );
                    }
                    return [req, res] as const;
                  }),
                );
                for (const [req, res] of fetched) {
                  await put(req, res);
                }
              })(),
            ),
          );
          return { put, addAll };
        })(),
      ),
    ),
    keys: vi.fn(() => track(Promise.resolve([...cacheStores.keys()]))),
    delete: vi.fn((name: string) => track(Promise.resolve(cacheStores.delete(name)))),
    match: vi.fn((req: Request | string) =>
      track(
        (async () => {
          if (options?.matchImpl) return options.matchImpl(req);
          const key = normalizeKey(req);
          for (const store of cacheStores.values()) {
            const hit = store.get(key);
            if (hit) return hit.clone();
          }
          return undefined;
        })(),
      ),
    ),
  };

  const selfMock = {
    location: {
      origin: "https://kendirotan.app",
      href: scriptHref,
    },
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
    addEventListener: vi.fn((type: string, cb: SwListener) => {
      listeners.set(type, cb);
    }),
  };

  vm.runInNewContext(options?.swCode ?? fs.readFileSync(SW_PATH, "utf8"), {
    self: selfMock,
    caches: cachesMock,
    fetch: fetchMock,
    Response,
    Request,
    URL,
    AbortController,
    setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
    clearTimeout: (...args: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...args),
  });

  const dispatchNavigate = (url: string): Promise<Response> => {
    const handler = listeners.get("fetch");
    if (!handler) throw new Error("fetch listener yok");
    let responded: Promise<Response> | null = null;
    handler({
      request: { url, method: "GET", mode: "navigate", headers: new Headers() },
      respondWith: (p: Promise<Response> | Response) => {
        responded = Promise.resolve(p);
      },
    });
    if (!responded) throw new Error(`navigate yanitlanmadi: ${url}`);
    return responded;
  };

  const dispatchInstall = async (): Promise<void> => {
    const handler = listeners.get("install");
    if (!handler) throw new Error("install listener yok");
    let waitPromise: Promise<unknown> | null = null;
    handler({
      waitUntil: (p: Promise<unknown>) => {
        waitPromise = p;
      },
    });
    await waitPromise;
  };

  const yieldToMacrotask = () =>
    new Promise<void>((resolve) => {
      nativeSetImmediate(resolve);
    });

  const flushPending = async (): Promise<void> => {
    while (true) {
      await yieldToMacrotask();
      if (pendingPromises.size === 0) break;
      const batch = [...pendingPromises];
      await Promise.allSettled(batch);
    }
  };

  return {
    cacheName,
    cacheStores,
    putCalls,
    openCalls,
    fetchMock,
    selfMock,
    flushPending,
    dispatchNavigate,
    dispatchInstall,
  };
}
