import Decimal from "decimal.js";
import { parsePositiveNumeric, type CurrencyCode, type PriceSource } from "@/core/db";

export type LookupMarketLike =
  | "BIST"
  | "US"
  | "TEFAS"
  | "BEFAS"
  | "CRYPTO"
  | "COMMODITY"
  | "EUROBOND"
  | "BYF"
  | "FX";

export function defaultCurrencyForMarket(market: LookupMarketLike): CurrencyCode {
  if (market === "US" || market === "CRYPTO" || market === "COMMODITY" || market === "EUROBOND") {
    return "USD";
  }
  return "TRY";
}

export function normalizeYahooMoney(
  rawCurr: string,
  price: string,
  market: LookupMarketLike,
): { price: string; currency: CurrencyCode } | null {
  if (rawCurr === "GBp" || rawCurr.toUpperCase() === "GBX") {
    const pounds = new Decimal(price).div(100);
    const formatted = parsePositiveNumeric(pounds.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8), 8);
    return formatted ? { price: formatted, currency: "GBP" } : null;
  }
  const curr = rawCurr.toUpperCase();
  if (curr === "TRY" || curr === "USD" || curr === "EUR" || curr === "GBP" || curr === "JPY" || curr === "CHF") {
    return { price, currency: curr };
  }
  return !curr ? { price, currency: defaultCurrencyForMarket(market) } : null;
}

export function parseYahooChartPayload(
  json: unknown,
  market: LookupMarketLike,
): YahooQuoteResult | null {
  const payload = json as {
    chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown; chartPreviousClose?: unknown; currency?: unknown } }> };
  };
  const meta = payload?.chart?.result?.[0]?.meta;
  if (!meta) return null;
  const rawPrice = meta.regularMarketPrice ?? meta.chartPreviousClose;
  const validPrice = parsePositiveNumeric(rawPrice, 8);
  if (!validPrice) return null;
  const rawCurr = typeof meta.currency === "string" ? meta.currency.trim() : "";
  const normalized = normalizeYahooMoney(rawCurr, validPrice, market);
  return normalized ? { price: normalized.price, currency: normalized.currency, priceSource: "yahoo" } : null;
}

export interface YahooQuoteResult {
  price: string;
  currency: CurrencyCode;
  priceSource: PriceSource;
}

export interface YahooDisciplineOptions {
  maxConcurrency?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  ttlMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  nowMs?: () => number;
  randomFn?: () => number;
}

export const YAHOO_MAX_CONCURRENCY = 3;
export const YAHOO_MAX_RETRIES = 2;
export const YAHOO_BASE_DELAY_MS = 150;
export const YAHOO_MEMORY_TTL_MS = 30_000;
export const YAHOO_429_COOLDOWN_MS = 5_000;

interface CacheEntry {
  value: YahooQuoteResult;
  expiresAtMs: number;
}

const inFlightRequests = new Map<string, Promise<YahooQuoteResult | null>>();
const quoteTtlCache = new Map<string, CacheEntry>();
const rateLimitCooldownUntil = new Map<string, number>();

let activeCount = 0;
const waitQueue: Array<() => void> = [];

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireSlot(limit: number): Promise<void> {
  const safeLimit = Math.max(1, limit);
  if (activeCount < safeLimit) {
    activeCount += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    waitQueue.push(resolve);
  });
  activeCount += 1;
}

function releaseSlot(): void {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) {
    next();
  }
}

export function clearYahooRequestCacheForTests(): void {
  inFlightRequests.clear();
  quoteTtlCache.clear();
  rateLimitCooldownUntil.clear();
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function parseRetryAfterMs(response: Response): number | null {
  const raw = response.headers?.get?.("Retry-After");
  if (!raw) return null;
  const seconds = Number(raw.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 5000);
  }
  return null;
}

/**
 * Yahoo Finance istekleri icin eszamanli tekillestirme (in-flight deduplication),
 * kisa sureli bellek TTL onbellegi, eszamanlilik siniri ve 429/5xx ustel geri cekilme saglar.
 * Hicbir senaryoda 0/NaN/hatali fiyat onbellege yazilmaz.
 */
export async function executeYahooWithDiscipline(
  cacheKey: string,
  runAttempt: () => Promise<{ response: Response; parsed: YahooQuoteResult | null }>,
  options?: YahooDisciplineOptions,
): Promise<YahooQuoteResult | null> {
  const nowFn = options?.nowMs ?? (() => Date.now());
  const ttlMs = options?.ttlMs ?? YAHOO_MEMORY_TTL_MS;
  const maxConcurrency = options?.maxConcurrency ?? YAHOO_MAX_CONCURRENCY;
  const maxRetries = options?.maxRetries ?? YAHOO_MAX_RETRIES;
  const baseDelayMs = options?.baseDelayMs ?? YAHOO_BASE_DELAY_MS;
  const sleepFn = options?.sleepFn ?? defaultSleep;
  const randomFn = options?.randomFn ?? Math.random;

  if (ttlMs > 0) {
    const cached = quoteTtlCache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowFn()) {
      return cached.value;
    }
    if (cached) {
      quoteTtlCache.delete(cacheKey);
    }
  }

  const cooldownUntil = rateLimitCooldownUntil.get(cacheKey);
  if (cooldownUntil && cooldownUntil > nowFn()) {
    return null;
  }
  if (cooldownUntil) {
    rateLimitCooldownUntil.delete(cacheKey);
  }

  const existingInFlight = inFlightRequests.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const task = (async (): Promise<YahooQuoteResult | null> => {
    await acquireSlot(maxConcurrency);
    try {
      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
          const { response, parsed } = await runAttempt();
          if (response.ok) {
            if (parsed && ttlMs > 0) {
              quoteTtlCache.set(cacheKey, {
                value: parsed,
                expiresAtMs: nowFn() + ttlMs,
              });
            }
            return parsed;
          }
          if (!isRetryableStatus(response.status) || attempt >= maxRetries) {
            if (response.status === 429) {
              rateLimitCooldownUntil.set(cacheKey, nowFn() + YAHOO_429_COOLDOWN_MS);
            }
            return null;
          }
          const retryAfter = parseRetryAfterMs(response);
          const jitter = Math.floor(randomFn() * Math.max(1, Math.floor(baseDelayMs * 0.4)));
          const delayMs = retryAfter ?? baseDelayMs * 2 ** attempt + jitter;
          await sleepFn(delayMs);
        } catch {
          if (attempt >= maxRetries) {
            return null;
          }
          const jitter = Math.floor(randomFn() * Math.max(1, Math.floor(baseDelayMs * 0.4)));
          await sleepFn(baseDelayMs * 2 ** attempt + jitter);
        }
      }
      return null;
    } finally {
      releaseSlot();
    }
  })();

  inFlightRequests.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (inFlightRequests.get(cacheKey) === task) {
      inFlightRequests.delete(cacheKey);
    }
  }
}
