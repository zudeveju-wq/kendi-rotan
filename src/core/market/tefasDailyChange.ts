import Decimal from "decimal.js";
import { fetchHistoricalKlines } from "./historicalKlinesService";
import type { FetchLike, LookupMarket } from "./liveQuoteFetcher";

const FETCH_TIMEOUT_MS = 7_500;
const FONFIYAT_BULK_URL = "https://fonfiyat.com.tr/v1/funds.json?tip=all";
const FONFIYAT_SINGLE_URL = "https://fonfiyat.com.tr/v1/funds/";
const BULK_CACHE_TTL_MS = 5 * 60 * 1000;
const HUNDRED = new Decimal(100);
const DATE_KEYS = ["tarih", "date", "son_tarih", "sonTarih", "guncelleme_tarihi", "updated_at", "updatedAt", "TARIH"] as const;
const DIRECT_PCT_KEYS = [
  "gunluk", "gunluk_getiri", "gunlukGetiri", "daily_return", "dailyReturn", "degisim",
  "change_pct", "changePct", "getiri_1g", "getiri1g", "daily_change", "dailyChange",
  "gunluk_degisim", "gunlukDegisim",
] as const;
const PREV_PRICE_KEYS = [
  "onceki_fiyat", "oncekiFiyat", "previous_price", "previousPrice", "prev_price", "prevPrice", "dun_fiyat", "dunku_fiyat",
] as const;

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
  todayIso: string;
  map: Map<string, ParsedFonfiyatEntry>;
}

const bulkCacheByFetch = new WeakMap<FetchLike, BulkCacheEntry>();

function formatIstanbulToday(now: Date): string {
  const safeNow = Number.isNaN(now.getTime()) ? new Date() : now;
  const bag = new Map(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(safeNow)
      .map((p) => [p.type, p.value]),
  );
  return `${bag.get("year") ?? "2026"}-${bag.get("month") ?? "01"}-${bag.get("day") ?? "01"}`;
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** ISO, DD.MM.YYYY, DD/MM/YYYY veya epoch ms tarihini YYYY-MM-DD'ye cevirir; bozuksa null doner. */
export function parseValidTradingDateIso(raw: unknown): string | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const d = new Date(raw > 1e11 ? raw : raw * 1000);
    if (Number.isNaN(d.getTime())) return null;
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return isValidCalendarDate(y, m, day) ? `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
  }
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;
  if (/^\d{10,13}$/.test(text)) return parseValidTradingDateIso(Number(text));
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(text);
  if (iso) {
    return isValidCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3])) ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
  }
  const tr = /^(\d{2})[./](\d{2})[./](\d{4})(?:\s.*)?$/.exec(text);
  if (tr) {
    return isValidCalendarDate(Number(tr[3]), Number(tr[2]), Number(tr[1])) ? `${tr[3]}-${tr[2]}-${tr[1]}` : null;
  }
  return null;
}

function validateOptionalRowDate(row: Record<string, unknown>, fallbackRawDate: unknown, todayIso: string): boolean {
  let rawDate: unknown = undefined;
  for (const key of DATE_KEYS) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      rawDate = row[key];
      break;
    }
  }
  if (rawDate === undefined) rawDate = fallbackRawDate;
  if (rawDate === undefined || rawDate === null) return true;
  const parsed = parseValidTradingDateIso(rawDate);
  return Boolean(parsed && parsed <= todayIso);
}

function toFiniteDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    try {
      const dec = new Decimal(raw);
      return dec.isFinite() ? dec : null;
    } catch {
      return null;
    }
  }
  if (typeof raw !== "string") return null;
  let cleaned = raw.trim().replace(/\s/g, "").replace(/^%/, "").replace(/%$/, "");
  if (!cleaned) return null;
  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");
  if (hasComma && hasDot) {
    cleaned = cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".") ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned.replace(/,/g, "");
  } else if (hasComma) {
    if (cleaned.indexOf(",") !== cleaned.lastIndexOf(",")) return null;
    cleaned = cleaned.replace(",", ".");
  }
  try {
    const dec = new Decimal(cleaned);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

function computePct(last: Decimal, prev: Decimal): string | null {
  if (!last.gt(0) || !prev.gt(0)) return null;
  return last.minus(prev).div(prev).mul(HUNDRED).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
}

async function fetchWithTimeout(fetchFn: FetchLike, url: string, init?: RequestInit): Promise<Response> {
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
    if (typeof val === "string" && val.trim()) return val.trim().toUpperCase();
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
  for (const key of DIRECT_PCT_KEYS) {
    const dec = toFiniteDecimal(row[key]);
    if (dec && dec.gt(-100) && dec.lt(100)) return dec;
  }
  return null;
}

function extractParentDate(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const obj = payload as Record<string, unknown>;
  for (const key of DATE_KEYS) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null) return obj[key];
  }
  return undefined;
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

function parseFonfiyatEntry(row: Record<string, unknown>, todayIso: string, parentDate?: unknown): ParsedFonfiyatEntry | null {
  if (!validateOptionalRowDate(row, parentDate, todayIso)) return null;
  const last = extractFirstPositiveDecimal(row, ["fiyat", "price", "birim_fiyat", "last_price", "FIYAT"]);
  const prev = extractFirstPositiveDecimal(row, PREV_PRICE_KEYS);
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
    if (computed) return { changePct: computed, lastPrice: last.toFixed(), previousClose: prev.toFixed() };
  }
  return null;
}

function parseFonfiyatMap(payload: unknown, todayIso: string): Map<string, ParsedFonfiyatEntry> {
  const map = new Map<string, ParsedFonfiyatEntry>();
  const parentDate = extractParentDate(payload);
  for (const row of unwrapRows(payload)) {
    const code = extractFirstCode(row);
    if (!code) continue;
    const entry = parseFonfiyatEntry(row, todayIso, parentDate);
    if (entry) map.set(code, entry);
  }
  return map;
}

/** `history.csv` icindeki son iki farkli gecerli islem tarihinden `decimal.js` ile gunluk % hesaplar. */
export function parseHistoryCsvDailyChange(csvText: string, todayIso: string): ParsedFonfiyatEntry | null {
  const lines = csvText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const sep = lines[0]!.includes(";") ? ";" : ",";
  let dateIdx = 0;
  let priceIdx = 1;
  let startIdx = 0;
  const firstCols = lines[0]!.split(sep).map((c) => c.trim().replace(/^"|"$/g, "").toLowerCase());
  if (firstCols.some((c) => c.includes("tarih") || c.includes("date") || c.includes("fiyat") || c.includes("price"))) {
    startIdx = 1;
    const foundDate = firstCols.findIndex((c) => c.includes("tarih") || c.includes("date"));
    const foundPrice = firstCols.findIndex((c) => c.includes("fiyat") || c.includes("price"));
    if (foundDate >= 0) dateIdx = foundDate;
    if (foundPrice >= 0) priceIdx = foundPrice;
  }

  const byDate = new Map<string, Decimal>();
  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = lines[i]!.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (cols.length <= Math.max(dateIdx, priceIdx)) continue;
    const dateIso = parseValidTradingDateIso(cols[dateIdx]);
    const price = toFiniteDecimal(cols[priceIdx]);
    if (!dateIso || dateIso > todayIso || !price || !price.gt(0)) continue;
    byDate.set(dateIso, price);
  }

  const sorted = Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b));
  if (sorted.length < 2) return null;
  const prev = sorted[sorted.length - 2]![1];
  const last = sorted[sorted.length - 1]![1];
  const changePct = computePct(last, prev);
  return changePct ? { changePct, lastPrice: last.toFixed(), previousClose: prev.toFixed() } : null;
}

async function loadBulkFonfiyatMap(fetchFn: FetchLike, now: Date, todayIso: string): Promise<Map<string, ParsedFonfiyatEntry>> {
  const nowMs = now.getTime();
  const cached = bulkCacheByFetch.get(fetchFn);
  if (cached && cached.todayIso === todayIso && cached.expiresAtMs > nowMs) return cached.map;
  try {
    const res = await fetchWithTimeout(fetchFn, FONFIYAT_BULK_URL, { headers: { "User-Agent": "kendi-rotan-daily/1.0" } });
    if (!res.ok) return new Map();
    const map = parseFonfiyatMap((await res.json()) as unknown, todayIso);
    if (map.size > 0) bulkCacheByFetch.set(fetchFn, { expiresAtMs: nowMs + BULK_CACHE_TTL_MS, todayIso, map });
    return map;
  } catch {
    return new Map();
  }
}

async function fetchSingleFonfiyatEntry(symbol: string, fetchFn: FetchLike, todayIso: string): Promise<ParsedFonfiyatEntry | null> {
  try {
    const res = await fetchWithTimeout(fetchFn, `${FONFIYAT_SINGLE_URL}${encodeURIComponent(symbol)}.json`, {
      headers: { "User-Agent": "kendi-rotan-daily/1.0" },
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as unknown;
    const parentDate = extractParentDate(payload);
    for (const row of unwrapRows(payload)) {
      const code = extractFirstCode(row);
      if (code && code !== symbol) continue;
      const entry = parseFonfiyatEntry(row, todayIso, parentDate);
      if (entry) return entry;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchFonfiyatHistoryCsvFallback(
  symbol: string,
  market: "TEFAS" | "BEFAS",
  fetchFn: FetchLike,
  todayIso: string,
): Promise<TefasDailyChangeQuote | null> {
  try {
    const res = await fetchWithTimeout(fetchFn, `${FONFIYAT_SINGLE_URL}${encodeURIComponent(symbol)}/history.csv`, {
      headers: { "User-Agent": "kendi-rotan-daily/1.0" },
    });
    if (!res.ok) return null;
    const parsed = parseHistoryCsvDailyChange(await res.text(), todayIso);
    return parsed ? { symbol, market, ...parsed } : null;
  } catch {
    return null;
  }
}

async function fetchTefasHistoryFallback(
  symbol: string,
  market: "TEFAS" | "BEFAS",
  fetchFn: FetchLike,
  todayIso: string,
): Promise<TefasDailyChangeQuote | null> {
  try {
    const history = await fetchHistoricalKlines(symbol, market as LookupMarket, "1H", fetchFn);
    if (!history.found || history.points.length < 2) return null;
    const byDate = new Map<string, Decimal>();
    for (const pt of history.points) {
      const dateIso = parseValidTradingDateIso(pt.time);
      const close = toFiniteDecimal(pt.close);
      if (!dateIso || dateIso > todayIso || !close || !close.gt(0)) continue;
      byDate.set(dateIso, close);
    }
    const sorted = Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b));
    if (sorted.length < 2) return null;
    const prev = sorted[sorted.length - 2]![1];
    const last = sorted[sorted.length - 1]![1];
    const changePct = computePct(last, prev);
    return changePct ? { symbol, market, changePct, lastPrice: last.toFixed(), previousClose: prev.toFixed() } : null;
  } catch {
    return null;
  }
}

/** TEFAS/BEFAS fonlari icin `"gunluk"` anahtarini, yoksa `history.csv` ve TEFAS gecmisini cozer. */
export async function fetchTefasDailyBatch(
  items: ReadonlyArray<{ symbol: string; market: "TEFAS" | "BEFAS" }>,
  fetchFn: FetchLike,
  now: Date = new Date(),
): Promise<TefasDailyChangeQuote[]> {
  if (items.length === 0) return [];
  const todayIso = formatIstanbulToday(now);
  const bulkMap = await loadBulkFonfiyatMap(fetchFn, now, todayIso);

  const settled = await Promise.allSettled(
    items.map(async (item): Promise<TefasDailyChangeQuote | null> => {
      const symbol = item.symbol.trim().toUpperCase();
      if (!symbol) return null;
      const fromBulk = bulkMap.get(symbol);
      if (fromBulk) return { symbol, market: item.market, ...fromBulk };
      const fromSingle = await fetchSingleFonfiyatEntry(symbol, fetchFn, todayIso);
      if (fromSingle) return { symbol, market: item.market, ...fromSingle };
      const fromCsv = await fetchFonfiyatHistoryCsvFallback(symbol, item.market, fetchFn, todayIso);
      if (fromCsv) return fromCsv;
      return fetchTefasHistoryFallback(symbol, item.market, fetchFn, todayIso);
    }),
  );

  const out: TefasDailyChangeQuote[] = [];
  for (const res of settled) {
    if (res.status === "fulfilled" && res.value) out.push(res.value);
  }
  return out;
}
