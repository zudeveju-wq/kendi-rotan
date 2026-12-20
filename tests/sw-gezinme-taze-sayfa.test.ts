// @vitest-environment happy-dom
import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NO_STORE,
  SW_PATH,
  createNavigateSwHarness,
  htmlRes,
} from "./helpers/sw-navigate-harness";

describe("KR-PWA-MOBIL-01 · Service Worker gezinme ve dayanikli kurulum", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("T1: no-store baslikli 200 HTML ag yaniti onbellekteki eski kabuk yerine dondurulur", async () => {
    const sw = createNavigateSwHarness({
      initialCache: { "https://kendirotan.app/": htmlRes("ESKI KABUK") },
      fetchImpl: async () => htmlRes("YENI KABUK", { "Cache-Control": NO_STORE }),
    });
    const res = await sw.dispatchNavigate("https://kendirotan.app/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("YENI KABUK");
  });

  it("T2: /ayarlar ve /gizlilik no-store gezinmelerinde / kabugu yerine ag yaniti doner", async () => {
    const sw = createNavigateSwHarness({
      initialCache: { "https://kendirotan.app/": htmlRes("ESKI ANA KABUK") },
      fetchImpl: async (req) => {
        const url = typeof req === "string" ? req : req.url;
        return htmlRes(url.includes("/ayarlar") ? "AYARLAR SAYFASI" : "GIZLILIK SAYFASI", {
          "Cache-Control": NO_STORE,
        });
      },
    });
    expect(await (await sw.dispatchNavigate("https://kendirotan.app/ayarlar")).text()).toContain(
      "AYARLAR SAYFASI",
    );
    expect(await (await sw.dispatchNavigate("https://kendirotan.app/gizlilik")).text()).toContain(
      "GIZLILIK SAYFASI",
    );
  });

  it("T3 (K1=b): gezinme yaniti onbellege yazilmaz (put=0); ag kesilince kurulum kabugu doner", async () => {
    let online = true;
    const sw = createNavigateSwHarness({
      initialCache: { "https://kendirotan.app/": htmlRes("ESKI KABUK") },
      fetchImpl: async () => {
        if (!online) throw new Error("Network offline");
        return htmlRes("YENI KABUK", { "Cache-Control": NO_STORE });
      },
    });

    expect(sw.cacheStores.has(sw.cacheName)).toBe(true);
    expect(await (await sw.dispatchNavigate("https://kendirotan.app/")).text()).toContain(
      "YENI KABUK",
    );
    await sw.flushPending();
    expect(sw.putCalls).toHaveLength(0);

    online = false;
    const offlineRes = await sw.dispatchNavigate("https://kendirotan.app/");
    expect(offlineRes.status).toBe(200);
    const offlineText = await offlineRes.text();
    expect(offlineText).toContain("ESKI KABUK");
    const seededShell = sw.cacheStores.get(sw.cacheName)?.get("https://kendirotan.app/");
    expect(seededShell).toBeDefined();
    expect(await seededShell!.clone().text()).toBe(offlineText);

    let publicOnline = true;
    const swPublic = createNavigateSwHarness({
      initialCache: { "https://kendirotan.app/": htmlRes("KURULUM KABUK") },
      fetchImpl: async () => {
        if (!publicOnline) throw new Error("Network offline");
        return htmlRes("PUBLIC MAX AGE SAYFA", { "Cache-Control": "public, max-age=60" });
      },
    });

    expect(swPublic.cacheStores.has(swPublic.cacheName)).toBe(true);
    expect(await (await swPublic.dispatchNavigate("https://kendirotan.app/")).text()).toContain(
      "PUBLIC MAX AGE SAYFA",
    );
    await swPublic.flushPending();
    expect(swPublic.putCalls).toHaveLength(0);

    publicOnline = false;
    const publicOfflineRes = await swPublic.dispatchNavigate("https://kendirotan.app/");
    expect(publicOfflineRes.status).toBe(200);
    const publicOfflineText = await publicOfflineRes.text();
    expect(publicOfflineText).toContain("KURULUM KABUK");
    const publicSeededShell = swPublic.cacheStores
      .get(swPublic.cacheName)
      ?.get("https://kendirotan.app/");
    expect(publicSeededShell).toBeDefined();
    expect(await publicSeededShell!.clone().text()).toBe(publicOfflineText);
  });

  it("T4: 204, 404, redirected=true 200 ve opaqueredirect status 0 aynen doner; 503 onbellekteki kabuga duser", async () => {
    let nextResponse: () => Response = () => new Response(null, { status: 204 });
    const sw = createNavigateSwHarness({
      initialCache: { "https://kendirotan.app/": htmlRes("ESKI KABUK") },
      fetchImpl: async () => nextResponse(),
    });

    expect((await sw.dispatchNavigate("https://kendirotan.app/")).status).toBe(204);

    nextResponse = () => new Response("Bulunamadi", { status: 404 });
    const res404 = await sw.dispatchNavigate("https://kendirotan.app/olmayan-yol");
    expect(res404.status).toBe(404);
    expect(await res404.text()).toBe("Bulunamadi");

    nextResponse = () => {
      const r = htmlRes("YONLENDIRILMIS YENI", { "Cache-Control": NO_STORE });
      Object.defineProperty(r, "redirected", { value: true, configurable: true });
      return r;
    };
    const resRedirected = await sw.dispatchNavigate("https://kendirotan.app/");
    expect(resRedirected.status).toBe(200);
    expect(resRedirected.redirected).toBe(true);
    expect(await resRedirected.text()).toContain("YONLENDIRILMIS YENI");

    const opaqueRedirectRes = Object.create(Response.prototype) as Response;
    Object.defineProperties(opaqueRedirectRes, {
      type: { value: "opaqueredirect" },
      status: { value: 0 },
      ok: { value: false },
      redirected: { value: false },
      headers: { value: new Headers() },
    });
    nextResponse = () => opaqueRedirectRes;
    const resOpaqueRedirect = await sw.dispatchNavigate("https://kendirotan.app/giris");
    expect(resOpaqueRedirect).toBe(opaqueRedirectRes);
    expect(resOpaqueRedirect.type).toBe("opaqueredirect");
    expect(resOpaqueRedirect.status).toBe(0);

    nextResponse = () => new Response("Upstream 503", { status: 503 });
    const res503 = await sw.dispatchNavigate("https://kendirotan.app/");
    expect(res503.status).toBe(200);
    expect(await res503.text()).toContain("ESKI KABUK");
  });

  it("T5: zaman asiminda (sahte saat) onbellek kabugu, onbellek bossa 503 cevrimdisi HTML doner", async () => {
    vi.useFakeTimers();
    const hangingFetch = (_req: Request | string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });

    const swWithCache = createNavigateSwHarness({
      initialCache: { "https://kendirotan.app/": htmlRes("ONBELLEK KABUK") },
      fetchImpl: hangingFetch,
    });
    const p1 = swWithCache.dispatchNavigate("https://kendirotan.app/");
    await vi.advanceTimersByTimeAsync(4000);
    const res1 = await p1;
    expect(res1.status).toBe(200);
    expect(await res1.text()).toContain("ONBELLEK KABUK");

    const swEmpty = createNavigateSwHarness({ fetchImpl: hangingFetch });
    const p2 = swEmpty.dispatchNavigate("https://kendirotan.app/");
    await vi.advanceTimersByTimeAsync(4000);
    const res2 = await p2;
    expect(res2.status).toBe(503);
    expect(await res2.text()).toContain("Çevrimdışı Mod");
  });

  it("T6 (A-7): ag hatasinda ve 5xx'te caches.match hata atsa da cevrimdisi HTML doner, reddedilmez", async () => {
    const swOfflineErr = createNavigateSwHarness({
      fetchImpl: async () => {
        throw new Error("Network down");
      },
      matchImpl: async () => {
        throw new Error("CacheStorage corrupted");
      },
    });
    const resOffline = await swOfflineErr.dispatchNavigate("https://kendirotan.app/");
    expect(resOffline.status).toBe(503);
    expect(await resOffline.text()).toContain("Çevrimdışı Mod");

    const sw503Err = createNavigateSwHarness({
      fetchImpl: async () => new Response("Service Unavailable", { status: 503 }),
      matchImpl: async () => {
        throw new Error("CacheStorage read failed");
      },
    });
    const res503 = await sw503Err.dispatchNavigate("https://kendirotan.app/");
    expect(res503.status).toBe(503);
    expect(await res503.text()).toContain("Çevrimdışı Mod");
  });

  it("T7 (A-4): kurulumda bir simge 404 veya ag hatasi verse de kurulum tamamlanir; / 500 ise reddedilir", async () => {
    const expectedIcons = [
      "/favicon.ico?v=2",
      "/icons/favicon-32.png?v=2",
      "/icons/icon-192.png?v=2",
      "/icons/icon-512.png?v=2",
      "/icons/icon-maskable-512.png?v=2",
      "/apple-touch-icon.png?v=2",
    ];
    const swIconFail = createNavigateSwHarness({
      fetchImpl: async (req) => {
        const url = typeof req === "string" ? req : req.url;
        if (url.includes("icon-192.png")) return new Response("Not Found", { status: 404 });
        if (url.includes("apple-touch-icon.png")) throw new Error("Icon network error");
        return new Response("ok", { status: 200 });
      },
    });
    await expect(swIconFail.dispatchInstall()).resolves.toBeUndefined();
    await swIconFail.flushPending();
    expect(swIconFail.selfMock.skipWaiting).toHaveBeenCalledTimes(1);

    const origin = "https://kendirotan.app";
    const toAbsUrl = (raw: string) => (raw.startsWith("http") ? raw : `${origin}${raw}`);
    const fetchedNonRoot = swIconFail.fetchMock.mock.calls
      .map(([req]) => toAbsUrl(typeof req === "string" ? req : req.url))
      .filter((u) => u !== `${origin}/`)
      .sort();
    expect(fetchedNonRoot).toEqual(expectedIcons.map(toAbsUrl).sort());

    const okIcons = expectedIcons.filter(
      (icon) => !icon.includes("icon-192.png") && !icon.includes("apple-touch-icon.png"),
    );
    const cachedNonRoot = swIconFail.putCalls
      .map((c) => c.url)
      .filter((u) => u !== `${origin}/`)
      .sort();
    expect(cachedNonRoot).toEqual(okIcons.map(toAbsUrl).sort());
    expect(swIconFail.putCalls.some((c) => c.url === `${origin}/`)).toBe(true);
    const storeKeys = [...(swIconFail.cacheStores.get(swIconFail.cacheName)?.keys() ?? [])].sort();
    expect(storeKeys).toEqual([`${origin}/`, ...okIcons.map(toAbsUrl)].sort());

    const swRoot500 = createNavigateSwHarness({
      fetchImpl: async (req) => {
        const url = typeof req === "string" ? req : req.url;
        if (url === "/" || url === "https://kendirotan.app/") {
          return new Response("Server Error", { status: 500 });
        }
        return new Response("ok", { status: 200 });
      },
    });
    await expect(swRoot500.dispatchInstall()).rejects.toThrow("App shell fetch failed: 500");
    expect(swRoot500.selfMock.skipWaiting).not.toHaveBeenCalled();
  });

  it("T8 (G-9): /sw.js parametresiz eski kayit kendi-rotan-v1 adini kullanir ve T1 davranisini korur", async () => {
    let phase: "install" | "navigate" = "install";
    const sw = createNavigateSwHarness({
      scriptHref: "https://kendirotan.app/sw.js",
      fetchImpl: async () =>
        htmlRes(phase === "install" ? "KURULUM KABUK" : "TAZE SAYFA", {
          "Cache-Control": NO_STORE,
        }),
    });
    await sw.dispatchInstall();
    expect(sw.openCalls).toContain("kendi-rotan-v1");
    expect(sw.cacheStores.has("kendi-rotan-v1")).toBe(true);

    phase = "navigate";
    const navRes = await sw.dispatchNavigate("https://kendirotan.app/");
    expect(navRes.status).toBe(200);
    expect(await navRes.text()).toContain("TAZE SAYFA");
  });

  it("T10 (bellekte hata enjeksiyonu): saglam -> bozuk -> saglam sirasiyla T1 yakalanir ve geri doner", async () => {
    const currentSw = fs.readFileSync(SW_PATH, "utf8");
    const targetCrlf =
      'if (response && typeof response.status === "number" && response.status < 500) {\r\n      return response;\r\n    }';
    const targetLf = targetCrlf.replaceAll("\r\n", "\n");
    const matched = currentSw.includes(targetCrlf) ? targetCrlf : targetLf;
    expect(currentSw).toContain(matched);

    const mutatedSw = currentSw.replace(
      matched,
      "if (isCacheableResponse(request, response)) { return response; }",
    );
    expect(mutatedSw).not.toBe(currentSw);

    const runScenario = async (code: string) => {
      const sw = createNavigateSwHarness({
        swCode: code,
        initialCache: { "https://kendirotan.app/": htmlRes("ESKI KABUK") },
        fetchImpl: async () => htmlRes("YENI KABUK", { "Cache-Control": NO_STORE }),
      });
      return (await sw.dispatchNavigate("https://kendirotan.app/")).text();
    };

    expect(await runScenario(currentSw)).toContain("YENI KABUK");
    expect(await runScenario(mutatedSw)).toContain("ESKI KABUK");
    expect(await runScenario(currentSw)).toContain("YENI KABUK");
  });

  it("I7: handleNavigateRequest govdesinde fetchWithTimeout tum readNavigateFallbackFromCache cagrilarindan oncedir", () => {
    const swSource = fs.readFileSync(SW_PATH, "utf8");
    const startIdx = swSource.indexOf("async function handleNavigateRequest");
    expect(startIdx).toBeGreaterThanOrEqual(0);
    const nextFnIdx = swSource.indexOf("async function ", startIdx + 1);
    expect(nextFnIdx).toBeGreaterThan(startIdx);
    const body = swSource.slice(startIdx, nextFnIdx);

    const fetchIdx = body.indexOf("fetchWithTimeout(");
    expect(fetchIdx).toBeGreaterThanOrEqual(0);

    const fallbackMatches = [...body.matchAll(/readNavigateFallbackFromCache\(/g)];
    expect(fallbackMatches.length).toBeGreaterThan(0);
    for (const match of fallbackMatches) {
      expect(fetchIdx).toBeLessThan(match.index ?? -1);
    }
  });
});
