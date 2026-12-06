/**
 * Sunucu tarafi hafif, bellek-sinirli kayan pencere (sliding-window) hiz sinirlayici.
 * /api/vault ucuna yonelik brute-force ve DoS denemelerini sinirlar.
 */

interface RateBucket {
  timestamps: number[];
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const DEFAULT_MAX_BUCKETS = 5_000;
const buckets = new Map<string, RateBucket>();

function pruneExpired(bucket: RateBucket, windowStart: number): void {
  while (bucket.timestamps.length > 0 && bucket.timestamps[0] <= windowStart) {
    bucket.timestamps.shift();
  }
}

export function checkSlidingWindowRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): RateLimitResult {
  const now = params.nowMs ?? Date.now();
  const windowStart = now - params.windowMs;

  let bucket = buckets.get(params.key);
  if (!bucket) {
    if (buckets.size >= DEFAULT_MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
    bucket = { timestamps: [] };
    buckets.set(params.key, bucket);
  }

  pruneExpired(bucket, windowStart);

  if (bucket.timestamps.length >= params.limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterMs = Math.max(1_000, oldest + params.windowMs - now);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
    };
  }

  bucket.timestamps.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitBucketsForTests(): void {
  buckets.clear();
}

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}
