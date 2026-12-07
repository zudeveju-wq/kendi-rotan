import Decimal from "decimal.js";
import { fetchHistoricalKlines } from "./historicalKlinesService";
import type { FetchLike, LookupMarket } from "./liveQuoteFetcher";

const FETCH_TIMEOUT_MS = 7_500;
const FONFIYAT_BULK_URL = "https://fonfiyat.com.tr/v1/funds.json?tip=all";
const FONFIYAT_SINGLE_URL = "https://fonfiyat.com.tr/v1/funds/";
const BULK_CACHE_TTL_MS = 5 * 60 * 1000;
const HUNDRED = new Decimal(100);

export interface TefasDailyChangeQuote {
  symbol: string;
  market: "TEFAS" | "BEFAS";
  changePct: string;
  lastPrice?: string;
  previousClose?: string;
}

interface ParsedFonfiyatEntry {
  changePct: string;
  lastPrice?: string;
  previousClose?: string;
}

interface BulkCacheEntry {
  expiresAtMs: number;
  map: Map<string, ParsedFonfiyatEntry>;
}

const bulkCacheByFetch = new WeakMap<FetchLike, BulkCacheEntry>();

function toFiniteDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  const text = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : raw;
  if (typeof text !== "string") return null;
  const normalized = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) return null;
  try {
    const dec = new Decimal(normalized);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

function computePct(last: Decimal, prev: Decimal): string | null {
  if (!last.gt(0) || !prev.gt(0)) return null;
  return last.minus(prev).div(prev).mul(HUNDRED).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
}

async function fetchWithTimeout(
  fetchFn: FetchLike,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

function extractFirstCode(row: Record<string, unknown>): string {
  for (const key of ["kod", "code", "fon_kodu", "symbol", "FONKODU"] as const) {
    const val = row[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim().toUpperCase();
    }
  }
  return "";
}

function extractFirstPositiveDecimal(row: Record<string, unknown>, keys: readonly string[]): Decimal | null {
  for (const key of keys) {
    const dec = toFiniteDecimal(row[key]);
    if (dec && dec.gt(0)) return dec;
  }
  return null;
}

function extractDirectChangePct(row: Record<string, unknown>): Decimal | null {
  const keys = [
    "gunluk_getiri",
    "gunlukGetiri",
    "daily_return",
    "dailyReturn",
    "degisim",
    "change_pct",
    "changePct",
    "getiri_1g",
    "getiri1g",
    "daily_change",
    "dailyChange",
    "gunluk_degisim",
    "gunlukDegisim",
  ] as const;
  for (const key of keys) {
    const dec = toFiniteDecimal(row[key]);
    if (dec && dec.abs().lt(100)) return dec;
  }
  return null;
}

function unwrapRows(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
  }
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    for (const key of ["data", "funds", "items", "results"] as const) {
      const nested = obj[key];
      if (Array.isArray(nested)) {
        return nested.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
      }
    }
    return [obj];
  }
  return [];
}

function parseFonfiyatEntry(row: Record<string, unknown>): ParsedFonfiyatEntry | null {
  const last = extractFirstPositiveDecimal(row, ["fiyat", "price", "birim_fiyat", "last_price", "FIYAT"]);
  const prev = extractFirstPositiveDecimal(row, [
    "onceki_fiyat",
    "oncekiFiyat",
    "previous_price",
    "previousPrice",
    "prev_price",
    "prevPrice",
    "dun_fiyat",
    "dunku_fiyat",
  ]);
  const directPct = extractDirectChangePct(row);

  if (directPct) {
    return {
      changePct: directPct.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
      ...(last ? { lastPrice: last.toFixed() } : {}),
      ...(prev ? { previousClose: prev.toFixed() } : {}),
    };
  }

  if (last && prev) {
    const computed = computePct(last, prev);
    if (computed) {
      return {
        changePct: computed,
        lastPrice: last.toFixed(),
        previousClose: prev.toFixed(),
      };
    }
  }

  return null;
}

function parseFonfiyatMap(payload: unknown): Map<string, ParsedFonfiyatEntry> {
  const map = new Map<string, ParsedFonfiyatEntry>();
  for (const row of unwrapRows(payload)) {
    const code = extractFirstCode(row);
    if (!code) continue;
    const entry = parseFonfiyatEntry(row);
    if (entry) {
      map.set(code, entry);
    }
  }
  return map;
}

async function loadBulkFonfiyatMap(fetchFn: FetchLike): Promise<Map<string, ParsedFonfiyatEntry>> {
  const nowMs = Date.now();
  const cached = bulkCacheByFetch.get(fetchFn);
  if (cached && cached.expiresAtMs > nowMs) {
    return cached.map;
  }

  try {
    const res = await fetchWithTimeout(fetchFn, FONFIYAT_BULK_URL, {
      headers: { "User-Agent": "kendi-rotan-daily/1.0" },
    });
    if (!res.ok) return new Map();
    const payload = (await res.json()) as unknown;
    const map = parseFonfiyatMap(payload);
    if (map.size > 0) {
      bulkCacheByFetch.set(fetchFn, { expiresAtMs: nowMs + BULK_CACHE_TTL_MS, map });
    }
    return map;
  } catch {
    return new Map();
  }
}

async function fetchSingleFonfiyatEntry(
  symbol: string,
  fetchFn: FetchLike,
): Promise<ParsedFonfiyatEntry | null> {
  try {
    const res = await fetchWithTimeout(
      fetchFn,
      `${FONFIYAT_SINGLE_URL}${encodeURIComponent(symbol)}.json`,
      { headers: { "User-Agent": "kendi-rotan-daily/1.0" } },
    );
    if (!res.ok) return null;
    const payload = (await res.json()) as unknown;
    for (const row of unwrapRows(payload)) {
      const code = extractFirstCode(row);
      if (code && code !== symbol) continue;
      const entry = parseFonfiyatEntry(row);
      if (entry) return entry;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchTefasHistoryFallback(
  symbol: string,
  market: "TEFAS" | "BEFAS",
  fetchFn: FetchLike,
): Promise<TefasDailyChangeQuote | null> {
  try {
    const history = await fetchHistoricalKlines(symbol, market as LookupMarket, "1H", fetchFn);
    if (!history.found || history.points.length < 2) return null;
    const prev = toFiniteDecimal(history.points[history.points.length - 2]?.close);
    const last = toFiniteDecimal(history.points[history.points.length - 1]?.close);
    if (!prev || !last) return null;
    const changePct = computePct(last, prev);
    if (!changePct) return null;
    return {
      symbol,
      market,
      changePct,
      lastPrice: last.toFixed(),
      previousClose: prev.toFixed(),
    };
  } catch {
    return null;
  }
}

/**
 * TEFAS/BEFAS fonlari icin once fonfiyat.com.tr toplu/tekil uclarindan gunluk
 * degisim bilgisini okur; yoksa tefas.gov.tr gecmis mumlarina duser, sahte 0 uretmez.
 */
export async function fetchTefasDailyBatch(
  items: ReadonlyArray<{ symbol: string; market: "TEFAS" | "BEFAS" }>,
  fetchFn: FetchLike,
): Promise<TefasDailyChangeQuote[]> {
  if (items.length === 0) return [];
  const bulkMap = await loadBulkFonfiyatMap(fetchFn);

  const settled = await Promise.allSettled(
    items.map(async (item): Promise<TefasDailyChangeQuote | null> => {
      const symbol = item.symbol.trim().toUpperCase();
      if (!symbol) return null;

      const fromBulk = bulkMap.get(symbol);
      if (fromBulk) {
        return { symbol, market: item.market, ...fromBulk };
      }

      const fromSingle = await fetchSingleFonfiyatEntry(symbol, fetchFn);
      if (fromSingle) {
        return { symbol, market: item.market, ...fromSingle };
      }

      return fetchTefasHistoryFallback(symbol, item.market, fetchFn);
    }),
  );

  const out: TefasDailyChangeQuote[] = [];
  for (const res of settled) {
    if (res.status === "fulfilled" && res.value) {
      out.push(res.value);
    }
  }
  return out;
}
