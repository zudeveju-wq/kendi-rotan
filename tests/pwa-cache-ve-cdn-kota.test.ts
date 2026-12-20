// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import {
  attemptOneTimeChunkReload,
  buildServiceWorkerUrl,
  CHUNK_RELOAD_FLAG_KEY,
  clearChunkReloadFlag,
  isChunkLoadFailure,
  resolvePwaBuildId,
} from "@/components/pwa/swLifecycle";

const ROOT = process.cwd();

function readText(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe("Madde 8 — Zero-Stale PWA önbellek ve CDN kota koruması", () => {
  it("next.config.ts /sw.js ve /manifest.webmanifest için no-cache, no-store, must-revalidate başlığı verir", async () => {
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();
    const bySource = new Map(rules.map((r) => [r.source, r.headers]));

    for (const source of ["/sw.js", "/manifest.webmanifest"]) {
      const headers = bySource.get(source) ?? [];
      const cacheControl = headers.find((h) => h.key.toLowerCase() === "cache-control");
      expect(cacheControl?.value).toBe("no-cache, no-store, must-revalidate");
    }
    expect(typeof nextConfig.env?.NEXT_PUBLIC_BUILD_ID).toBe("string");
    expect((nextConfig.env?.NEXT_PUBLIC_BUILD_ID ?? "").length).toBeGreaterThan(0);
  });

  it("public/sw.js SHA tabanlı sürümleme, Network-Only auth/özel veri ve eski cache temizliği içerir", () => {
    const sw = readText("public/sw.js");
    expect(sw).not.toMatch(/kendi-rotan-v\d{4}-\d{2}-\d{2}/);
    expect(sw).toContain("resolveCacheVersion");
    expect(sw).toContain('searchParams.get("v")');
    expect(sw).toContain("keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))");
    expect(sw).toContain('pathname.startsWith("/api/auth")');
    expect(sw).toContain('pathname.startsWith("/api/vault")');
    expect(sw).toContain('pathname.startsWith("/api/stats")');
    expect(sw).toContain('request.mode === "navigate"');
    expect(sw).toContain('pathname.startsWith("/_next/static/")');
  });

  it("SW kayıt URL'i build/commit SHA parametresi taşır ve ChunkLoadError tek seferlik yenileme kilidi kullanır", () => {
    expect(resolvePwaBuildId("a1b2c3d4e5f67890")).toBe("a1b2c3d4e5f6");
    expect(buildServiceWorkerUrl("deadbeef1234")).toBe("/sw.js?v=deadbeef1234");

    expect(isChunkLoadFailure({ name: "ChunkLoadError", message: "Loading chunk 42 failed" })).toBe(true);
    expect(isChunkLoadFailure(new Error("Failed to fetch dynamically imported module: /_next/static/x.js"))).toBe(true);
    expect(isChunkLoadFailure(new Error("Normal uygulama hatası"))).toBe(false);

    const storage = makeMemoryStorage();
    const reload = vi.fn();

    storage.setItem(CHUNK_RELOAD_FLAG_KEY, "1");
    expect(attemptOneTimeChunkReload(storage, reload, "abc123")).toBe(true);
    expect(storage.getItem(CHUNK_RELOAD_FLAG_KEY)).toBe("abc123");
    expect(reload).toHaveBeenCalledTimes(1);

    // İkinci deneme sonsuz döngüye girmemeli
    expect(attemptOneTimeChunkReload(storage, reload, "abc123")).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // Yeni sürüm kimliğinde tekrar yenileyebilmeli
    expect(attemptOneTimeChunkReload(storage, reload, "def456")).toBe(true);
    expect(storage.getItem(CHUNK_RELOAD_FLAG_KEY)).toBe("def456");
    expect(reload).toHaveBeenCalledTimes(2);

    clearChunkReloadFlag(storage);
    expect(storage.getItem(CHUNK_RELOAD_FLAG_KEY)).toBeNull();
  });

  it("tüm /api/market-prices/* salt-okunur GET uçları CDN s-maxage ve stale-while-revalidate başlığı taşır", () => {
    const routes = [
      "src/app/api/market-prices/route.ts",
      "src/app/api/market-prices/daily-changes/route.ts",
      "src/app/api/market-prices/fx-rate/route.ts",
      "src/app/api/market-prices/history/route.ts",
      "src/app/api/market-prices/lookup/route.ts",
      "src/app/api/market-prices/search/route.ts",
      "src/app/api/market-prices/cpi/route.ts",
    ];
    for (const routePath of routes) {
      const src = readText(routePath);
      expect(src, `${routePath} s-maxage eksik`).toMatch(/public,\s*s-maxage=\d+,\s*stale-while-revalidate=\d+/);
    }
  });
});
