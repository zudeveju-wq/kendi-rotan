function resolveCacheVersion() {
  try {
    const raw = new URL(self.location.href).searchParams.get("v") || "";
    const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 32);
    return cleaned || "v1";
  } catch {
    return "v1";
  }
}

const CACHE_NAME = `kendi-rotan-${resolveCacheVersion()}`;
const NAVIGATION_TIMEOUT_MS = 4000;
const MARKET_API_TIMEOUT_MS = 4500;
const REQUIRED_SHELL_URL = "/";
const OPTIONAL_SHELL_ASSETS = [
  "/favicon.ico?v=2",
  "/icons/favicon-32.png?v=2",
  "/icons/icon-192.png?v=2",
  "/icons/icon-512.png?v=2",
  "/icons/icon-maskable-512.png?v=2",
  "/apple-touch-icon.png?v=2",
];

const OFFLINE_FALLBACK_HTML =
  "<!doctype html><html lang='tr'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Kendi Rotan — Çevrimdışı</title><style>body{font-family:system-ui,-apple-system,sans-serif;padding:2rem;margin:0;background:#0b0f14;color:#e6edf3}@media (prefers-color-scheme: light){body{background:#f6f5f0;color:#111827}}</style><body><h1>Çevrimdışı Mod</h1><p>İnternet bağlantısı sağlandığında Kendi Rotan otomatik olarak güncellenecektir.</p></body></html>";

function fetchWithTimeout(request, timeoutMs, initOptions) {
  if (typeof AbortController === "undefined") {
    return initOptions ? fetch(request, initOptions) : fetch(request);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { ...(initOptions || {}), signal: controller.signal }).finally(() => {
    clearTimeout(timer);
  });
}

function hasSensitiveHeaders(request, response) {
  if (request && request.headers && request.headers.has("Authorization")) {
    return true;
  }
  if (!response || !response.headers) {
    return false;
  }
  if (response.headers.has("Set-Cookie")) {
    return true;
  }
  const cacheControl = (response.headers.get("Cache-Control") || "").toLowerCase();
  return cacheControl.includes("no-store");
}

function isCacheableResponse(request, response) {
  if (!response || !response.ok || response.status !== 200) {
    return false;
  }
  if (response.redirected) {
    return false;
  }
  if (response.type === "opaque" || response.type === "opaqueredirect") {
    return false;
  }
  return !hasSensitiveHeaders(request, response);
}

function isStaticSwrAsset(pathname) {
  return (
    pathname.startsWith("/icons/") ||
    pathname === "/favicon.ico" ||
    pathname === "/apple-touch-icon.png"
  );
}

function isNetworkOnlyPath(pathname) {
  return (
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname.startsWith("/.well-known/") ||
    isNeverCachedApi(pathname)
  );
}

function isNeverCachedApi(pathname) {
  if (
    pathname.startsWith("/api/vault") ||
    pathname.startsWith("/api/stats") ||
    pathname.startsWith("/api/auth")
  ) {
    return true;
  }
  return pathname.startsWith("/api/") && pathname !== "/api/market-prices";
}

async function handleMarketPricesRequest(request) {
  try {
    const response = await fetchWithTimeout(request, MARKET_API_TIMEOUT_MS);
    if (isCacheableResponse(request, response)) {
      try {
        const parsed = await response.clone().json();
        if (parsed && typeof parsed === "object") {
          const copy = response.clone();
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, copy);
        }
      } catch {
        // Bos veya bozuk JSON asla onbellege yazilmaz
      }
      return response;
    }
    const cached = await caches.match(request);
    return cached || response;
  } catch {
    const cached = await caches.match(request);
    if (cached) {
      return cached;
    }
    return new Response(
      JSON.stringify({ configured: false, offline: true, assets: [] }),
      {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      },
    );
  }
}

function createOfflineFallbackResponse() {
  return new Response(OFFLINE_FALLBACK_HTML, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

async function handleNavigateRequest(request) {
  try {
    const response = await fetchWithTimeout(request, NAVIGATION_TIMEOUT_MS, { cache: "no-store" });
    if (response && typeof response.status === "number" && response.status < 500) {
      return response;
    }
    const cached = await readNavigateFallbackFromCache(request);
    return cached || createOfflineFallbackResponse();
  } catch {
    const cached = await readNavigateFallbackFromCache(request);
    return cached || createOfflineFallbackResponse();
  }
}

async function readNavigateFallbackFromCache(request) {
  try {
    const exact = await caches.match(request);
    if (exact) {
      return exact;
    }
  } catch {
    // Onbellek okuma hatasi geri dususu bozmaz
  }
  try {
    return (await caches.match(REQUIRED_SHELL_URL)) || null;
  } catch {
    return null;
  }
}

async function cacheOptionalAsset(cache, assetUrl) {
  try {
    const response = await fetch(assetUrl);
    if (response && response.ok) {
      await cache.put(assetUrl, response);
    }
  } catch {
    // Istege bagli simge hatasi kurulumu dusurmez
  }
}

async function installAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const shellResponse = await fetch(REQUIRED_SHELL_URL, { cache: "no-store" });
  if (!shellResponse || !shellResponse.ok) {
    throw new Error(`App shell fetch failed: ${shellResponse ? shellResponse.status : "unknown"}`);
  }
  await cache.put(REQUIRED_SHELL_URL, shellResponse);
  await Promise.all(OPTIONAL_SHELL_ASSETS.map((assetUrl) => cacheOptionalAsset(cache, assetUrl)));
}

self.addEventListener("message", (event) => {
  if (event && event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil(installAppShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }
  if (request.headers && request.headers.has("Authorization")) {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isNetworkOnlyPath(url.pathname)) {
    return;
  }

  if (url.pathname === "/api/market-prices") {
    event.respondWith(handleMarketPricesRequest(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(handleNavigateRequest(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then((response) => {
              if (isCacheableResponse(request, response) && response.type === "basic") {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
              }
              return response;
            })
            .catch(() => new Response("", { status: 503 })),
      ),
    );
    return;
  }

  if (isStaticSwrAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkPromise = fetch(request)
          .then((response) => {
            if (isCacheableResponse(request, response) && response.type === "basic") {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          return cached;
        }
        return networkPromise.then((res) => res || new Response("", { status: 503 }));
      }),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request)
          .then((response) => {
            if (isCacheableResponse(request, response) && response.type === "basic") {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => new Response("", { status: 503 })),
    ),
  );
});
