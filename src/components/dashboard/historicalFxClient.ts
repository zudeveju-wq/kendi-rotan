import Decimal from "decimal.js";
import { isValidIsoDate } from "@/core/finance";

export const MAX_HISTORICAL_FX_CONCURRENCY = 4;

export interface HistoricalFxFetchOptions {
  fetchImpl?: typeof fetch;
  bypassCache?: boolean;
  concurrency?: number;
}

export interface HistoricalFxBatchResult {
  ratesByDate: Map<string, string>;
  fetchedCount: number;
  failedDates: string[];
}

interface FxRateApiPayload {
  found?: boolean;
  usdTry?: string | number | null;
  rate?: string | number | null;
  isFallback?: boolean;
  source?: string | null;
}

const cacheByFetch = new WeakMap<typeof fetch, Map<string, string>>();
const inFlightByFetch = new WeakMap<typeof fetch, Map<string, Promise<string | null>>>();

function getRateCache(fetchImpl: typeof fetch): Map<string, string> {
  let map = cacheByFetch.get(fetchImpl);
  if (!map) {
    map = new Map<string, string>();
    cacheByFetch.set(fetchImpl, map);
  }
  return map;
}

function getInFlightMap(fetchImpl: typeof fetch): Map<string, Promise<string | null>> {
  let map = inFlightByFetch.get(fetchImpl);
  if (!map) {
    map = new Map<string, Promise<string | null>>();
    inFlightByFetch.set(fetchImpl, map);
  }
  return map;
}

/**
 * Poka-Yoke: Yalnızca pozitif, sonlu Decimal USD/TRY kurunu kabul eder.
 * 0, NaN, negatif veya bozuk değerler reddedilir (null).
 */
export function parsePositiveFxRate(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") {
    return null;
  }
  const trimmed = String(raw).trim();
  if (!trimmed || (trimmed.includes(",") && trimmed.includes("."))) {
    return null;
  }
  const normalized = trimmed.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }
  try {
    const dec = new Decimal(normalized);
    if (!dec.isFinite() || dec.isNaN() || dec.lte(0)) {
      return null;
    }
    return dec.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
  } catch {
    return null;
  }
}

export function extractHistoricalFxFromPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const data = payload as FxRateApiPayload;
  if (data.found === false || data.isFallback === true || data.source === "latest_fallback") {
    return null;
  }
  return parsePositiveFxRate(data.usdTry ?? data.rate ?? null);
}

/**
 * Testler veya elle yenileme için bellek içi tarihsel kur önbelleğini temizler.
 */
export function clearHistoricalFxCache(fetchImpl?: typeof fetch): void {
  const target = fetchImpl ?? globalThis.fetch;
  if (typeof target !== "function") {
    return;
  }
  cacheByFetch.delete(target);
  inFlightByFetch.delete(target);
}

/**
 * Tek bir ISO tarih (YYYY-MM-DD) için /api/market-prices/fx-rate ucundan tarihsel USD/TRY kurunu çeker.
 * Başarılı pozitif kurlar bellek içi önbellekte tutulur; hata veya fallback asla önbelleğe alınmaz.
 */
export async function fetchHistoricalUsdTryRate(
  dateInput: string,
  options: HistoricalFxFetchOptions = {},
): Promise<string | null> {
  const date = typeof dateInput === "string" ? dateInput.trim() : "";
  if (!isValidIsoDate(date)) {
    return null;
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return null;
  }

  const cache = getRateCache(fetchImpl);
  if (!options.bypassCache && cache.has(date)) {
    return cache.get(date) ?? null;
  }

  const inFlight = getInFlightMap(fetchImpl);
  if (!options.bypassCache && inFlight.has(date)) {
    return inFlight.get(date) ?? null;
  }

  let requestPromise: Promise<string | null> | null = null;
  requestPromise = (async (): Promise<string | null> => {
    try {
      const response = await fetchImpl(`/api/market-prices/fx-rate?date=${encodeURIComponent(date)}`, {
        cache: "no-store",
      });
      if (!response || !response.ok) {
        return null;
      }
      const payload = (await response.json()) as unknown;
      const validRate = extractHistoricalFxFromPayload(payload);
      if (validRate) {
        cache.set(date, validRate);
      }
      return validRate;
    } catch {
      return null;
    } finally {
      if (requestPromise && inFlight.get(date) === requestPromise) {
        inFlight.delete(date);
      }
    }
  })();

  if (!options.bypassCache) {
    inFlight.set(date, requestPromise);
  }
  return requestPromise;
}

/**
 * Benzersiz ISO tarih listesi için tarihsel USD/TRY kurlarını en fazla 4 eşzamanlı istekle çeker.
 * Aynı tarih oturum boyunca yalnızca 1 kez istenir; bulunamayan tarihler failedDates listesinde döner.
 */
export async function fetchHistoricalUsdTryRates(
  dates: Iterable<string>,
  options: HistoricalFxFetchOptions = {},
): Promise<HistoricalFxBatchResult> {
  const uniqueDates = Array.from(
    new Set(
      Array.from(dates)
        .map((d) => (typeof d === "string" ? d.trim() : ""))
        .filter((d) => isValidIsoDate(d)),
    ),
  );

  const ratesByDate = new Map<string, string>();
  const failedDates: string[] = [];

  if (uniqueDates.length === 0) {
    return { ratesByDate, fetchedCount: 0, failedDates };
  }

  const requestedLimit = options.concurrency ?? MAX_HISTORICAL_FX_CONCURRENCY;
  const workerCount = Math.max(1, Math.min(requestedLimit, MAX_HISTORICAL_FX_CONCURRENCY, uniqueDates.length));
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < uniqueDates.length) {
      const index = cursor;
      cursor += 1;
      const date = uniqueDates[index];
      const rate = await fetchHistoricalUsdTryRate(date, options);
      if (rate) {
        ratesByDate.set(date, rate);
      } else {
        failedDates.push(date);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return {
    ratesByDate,
    fetchedCount: ratesByDate.size,
    failedDates,
  };
}
