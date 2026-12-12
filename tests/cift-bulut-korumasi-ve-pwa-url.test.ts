// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import {
  cleanSettingsUrlForTab,
  clearNavigationUrlParams,
} from "@/components/dashboard/dashboardTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, "..");
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("/ayarlar URL temizliği, PWA Manifest ve Service Worker NetworkOnly kuralları", () => {
  it("/ayarlar yolundan Özet, Varlıklarım veya Bütçe & Hedef sekmesine geçince URL '/' olarak temizlenir", () => {
    window.history.replaceState(null, "", "/ayarlar");
    expect(cleanSettingsUrlForTab("araclar")).toBe(false);
    expect(window.location.pathname).toBe("/ayarlar");

    for (const tab of ["ozet", "portfoy", "fire"] as const) {
      window.history.replaceState(null, "", "/ayarlar?tab=araclar");
      expect(cleanSettingsUrlForTab(tab)).toBe(true);
      expect(window.location.pathname).toBe("/");
      expect(window.location.search).toBe("");
    }

    window.history.replaceState(null, "", "/ayarlar?tab=portfoy");
    expect(clearNavigationUrlParams("portfoy")).toBe(true);
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("");
  });

  it("manifest.ts id, start_url, scope ve ?v=2 any/maskable ikonlarını doğru üretir", () => {
    const m = manifest();
    expect(m.id).toBe("/");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icons/icon-192.png?v=2", sizes: "192x192", purpose: "any" }),
        expect.objectContaining({ src: "/icons/icon-512.png?v=2", sizes: "512x512", purpose: "any" }),
        expect.objectContaining({
          src: "/icons/icon-maskable-512.png?v=2",
          sizes: "512x512",
          purpose: "maskable",
        }),
      ]),
    );
  });

  it("public/sw.js dinamik SHA sürümleme kullanır; manifest, /api/auth/drive/* ve opaque/redirect yanıtları asla cache'lemez", async () => {
    const swCode = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(swCode).toContain("const CACHE_NAME = `kendi-rotan-${resolveCacheVersion()}`");
    expect(swCode).not.toContain('"/manifest.webmanifest",\n');

    const listeners = new Map<string, (e: unknown) => void>();
    const putCalls: string[] = [];
    const cachesMock = {
      open: vi.fn(async () => ({
        addAll: vi.fn(async () => {}),
        put: vi.fn(async (req: Request | string) => {
          putCalls.push(typeof req === "string" ? req : req.url);
        }),
      })),
      keys: vi.fn(async () => []),
      delete: vi.fn(async () => true),
      match: vi.fn(async () => undefined),
    };
    const fetchMock = vi.fn(async (req: { url: string }) => {
      if (req.url.includes("redirect-test")) {
        return {
          ok: true,
          status: 200,
          redirected: true,
          type: "basic",
          headers: new Headers(),
          clone: () => ({}),
        };
      }
      return {
        ok: true,
        status: 200,
        redirected: false,
        type: "opaque",
        headers: new Headers(),
        clone: () => ({}),
      };
    });

    vm.runInNewContext(swCode, {
      self: {
        location: { origin: "https://kendirotan.app" },
        skipWaiting: vi.fn(async () => {}),
        clients: { claim: vi.fn(async () => {}) },
        addEventListener: (t: string, cb: (e: unknown) => void) => listeners.set(t, cb),
      },
      caches: cachesMock,
      fetch: fetchMock,
      Response,
      Request,
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
    });

    const fetchListener = listeners.get("fetch")!;
    const dispatch = (url: string, method = "GET") => {
      let responded: Promise<unknown> | null = null;
      fetchListener({
        request: { url, method, mode: "cors", headers: new Headers() },
        respondWith: (p: Promise<unknown>) => {
          responded = Promise.resolve(p);
        },
      });
      return responded;
    };

    // NetworkOnly yollar SW tarafindan yakalanmamali
    expect(dispatch("https://kendirotan.app/manifest.webmanifest")).toBeNull();
    expect(dispatch("https://kendirotan.app/sw.js")).toBeNull();
    expect(dispatch("https://kendirotan.app/api/auth/drive/refresh", "GET")).toBeNull();
    expect(dispatch("https://kendirotan.app/api/auth/drive/exchange", "POST")).toBeNull();
    expect(dispatch("https://kendirotan.app/api/auth/drive/disconnect", "POST")).toBeNull();

    // Opaque ve redirected yanitlar cache.put cagirmamali
    await dispatch("https://kendirotan.app/icons/icon-192.png?v=2");
    await dispatch("https://kendirotan.app/redirect-test");
    expect(putCalls).toHaveLength(0);
  });
});
