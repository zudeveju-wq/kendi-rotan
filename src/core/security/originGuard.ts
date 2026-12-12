/**
 * Durum degistiren (POST, PUT, PATCH, DELETE) API uclari icin CSRF / Origin korumasi.
 * Yalnizca kendi origin'i (kendirotan.app, www.kendirotan.app, istek origin'i veya yerel gelistirme)
 * disindan gelen capraz kaynakli yazma isteklerini HTTP 403 ile reddeder.
 */

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const ALLOWED_PRODUCTION_ORIGINS = new Set([
  "https://kendirotan.app",
  "https://www.kendirotan.app",
]);

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export interface OriginCheckResult {
  allowed: boolean;
  reason?: string;
}

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function isLocalOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isAllowedOrigin(candidateOrigin: string, requestUrl: string): boolean {
  const normalized = normalizeOrigin(candidateOrigin);
  if (!normalized) {
    return false;
  }

  if (ALLOWED_PRODUCTION_ORIGINS.has(normalized)) {
    return true;
  }

  const requestOrigin = normalizeOrigin(requestUrl);
  if (requestOrigin && normalized === requestOrigin) {
    return true;
  }

  if (isLocalOrigin(normalized) && requestOrigin && isLocalOrigin(requestOrigin)) {
    return true;
  }

  return false;
}

export function checkSameOriginMutation(request: Request): OriginCheckResult {
  const method = (request.method ?? "GET").toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return { allowed: true };
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return { allowed: false, reason: "SEC_FETCH_SITE_CROSS_SITE" };
  }

  const originHeader = request.headers.get("origin");
  if (originHeader !== null && originHeader.trim() !== "") {
    if (!isAllowedOrigin(originHeader, request.url)) {
      return { allowed: false, reason: "CROSS_ORIGIN_HEADER" };
    }
    return { allowed: true };
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null && refererHeader.trim() !== "") {
    if (!isAllowedOrigin(refererHeader, request.url)) {
      return { allowed: false, reason: "CROSS_ORIGIN_REFERER" };
    }
    return { allowed: true };
  }

  // Fail-closed: Durum degistiren isteklerde hem Origin hem Referer eksikse reddet.
  return { allowed: false, reason: "MISSING_ORIGIN_AND_REFERER" };
}

/**
 * Capraz kaynakli yazma istegi tespit edilirse HTTP 403 yaniti dondurur; aksi halde null.
 */
export function assertSameOriginRequest(request: Request): Response | null {
  const verdict = checkSameOriginMutation(request);
  if (verdict.allowed) {
    return null;
  }
  return new Response(
    JSON.stringify({
      error: "CROSS_ORIGIN_FORBIDDEN",
      code: "CROSS_ORIGIN_FORBIDDEN",
      message: "Çapraz kaynaklı yazma isteği güvenlik politikası gereği reddedildi.",
    }),
    {
      status: 403,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    },
  );
}
