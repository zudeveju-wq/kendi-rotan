/**
 * Sunucu tarafi hafif, bellek-sinirli kayan pencere (sliding-window) hiz sinirlayici.
 * /api/vault ucuna yonelik brute-force ve DoS denemelerini sinirlar.
 */

interface RateBucket {
  timestamps: number[];
  expiresAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export const DEFAULT_MAX_BUCKETS = 5_000;
const PRUNE_INTERVAL_CALLS = 256;
const buckets = new Map<string, RateBucket>();
let callsSinceLastPrune = 0;

function pruneExpiredTimestamps(bucket: RateBucket, windowStart: number): void {
  while (bucket.timestamps.length > 0 && bucket.timestamps[0] <= windowStart) {
    bucket.timestamps.shift();
  }
}

export function pruneExpiredRateLimitBuckets(now: number): number {
  let removed = 0;
  for (const [key, bucket] of buckets) {
    if (bucket.expiresAt <= now || bucket.timestamps.length === 0) {
      buckets.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function checkSlidingWindowRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
  maxBuckets?: number;
}): RateLimitResult {
  const now = params.nowMs ?? Date.now();
  const windowStart = now - params.windowMs;
  const maxBuckets = Math.max(1, Math.floor(params.maxBuckets ?? DEFAULT_MAX_BUCKETS));

  callsSinceLastPrune += 1;
  if (callsSinceLastPrune >= PRUNE_INTERVAL_CALLS) {
    callsSinceLastPrune = 0;
    pruneExpiredRateLimitBuckets(now);
  }

  let bucket = buckets.get(params.key);
  if (!bucket) {
    if (buckets.size >= maxBuckets) {
      pruneExpiredRateLimitBuckets(now);
    }
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
    bucket = { timestamps: [], expiresAt: now + params.windowMs };
    buckets.set(params.key, bucket);
  } else {
    // Aktif anahtari LRU sonuna tasi
    buckets.delete(params.key);
    buckets.set(params.key, bucket);
  }

  pruneExpiredTimestamps(bucket, windowStart);

  if (bucket.timestamps.length >= params.limit) {
    const oldest = bucket.timestamps[0] ?? now;
    bucket.expiresAt = oldest + params.windowMs;
    const retryAfterMs = Math.max(1_000, oldest + params.windowMs - now);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
    };
  }

  bucket.timestamps.push(now);
  bucket.expiresAt = now + params.windowMs;
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function getRateLimitBucketCountForTests(): number {
  return buckets.size;
}

export function resetRateLimitBucketsForTests(): void {
  buckets.clear();
  callsSinceLastPrune = 0;
}

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_PATTERN = /^[0-9a-f:]{2,45}$/i;
const IPV4_MAPPED_IPV6_PATTERN = /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i;
const CLIENT_IP_HEADER_ORDER = [
  "x-vercel-forwarded-for",
  "cf-connecting-ip",
  "x-real-ip",
  "x-forwarded-for",
] as const;

function isValidIpv4Octets(a: string, b: string, c: string, d: string): boolean {
  return [a, b, c, d].every((part) => {
    const n = Number(part);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

function normalizeValidIp(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^\[|\]$/g, "");
  if (!trimmed || trimmed.length > 45) return null;
  const v4 = IPV4_PATTERN.exec(trimmed);
  if (v4) {
    return isValidIpv4Octets(v4[1]!, v4[2]!, v4[3]!, v4[4]!) ? trimmed : null;
  }
  const mapped = IPV4_MAPPED_IPV6_PATTERN.exec(trimmed);
  if (mapped) {
    return isValidIpv4Octets(mapped[1]!, mapped[2]!, mapped[3]!, mapped[4]!)
      ? trimmed.toLowerCase()
      : null;
  }
  if (trimmed.includes(":") && IPV6_PATTERN.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return null;
}

function firstValidIpFromHeader(value: string | null): string | null {
  if (!value) return null;
  for (const part of value.split(",")) {
    const valid = normalizeValidIp(part);
    if (valid) return valid;
  }
  return null;
}

/**
 * X-Forwarded-For basliginda istemcinin basa sahte IP eklemesine karsi
 * ters vekilin (reverse proxy) sona ekledigi son gecerli hop IP'sini secer.
 */
function lastValidIpFromHeader(value: string | null): string | null {
  if (!value) return null;
  const parts = value.split(",");
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const valid = normalizeValidIp(parts[i]);
    if (valid) return valid;
  }
  return null;
}

/**
 * Vercel / Cloudflare guvenilir edge basliklarini istemcinin sahteleyebilecegi
 * x-forwarded-for basliginin onune alarak gercek istemci IP'sini cikarir.
 */
export function extractClientIp(request: Request): string {
  for (const headerName of CLIENT_IP_HEADER_ORDER) {
    const raw = request.headers.get(headerName);
    const ip =
      headerName === "x-forwarded-for"
        ? lastValidIpFromHeader(raw)
        : firstValidIpFromHeader(raw);
    if (ip) return ip;
  }
  return "local";
}

export function buildRateLimitResponse(
  retryAfterSeconds: number,
  message = "Çok fazla istek gönderildi. Lütfen kısa süre bekleyip tekrar deneyin.",
): Response {
  return new Response(
    JSON.stringify({
      error: "RATE_LIMIT_EXCEEDED",
      message,
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
}
