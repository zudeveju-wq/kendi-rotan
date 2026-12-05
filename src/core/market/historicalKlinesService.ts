import type { ChartTimeframe, ChartViewMode, OhlcPoint } from "@/core/finance";
import {
  isValidLookupMarket,
  normalizeSymbolForMarket,
  type FetchLike,
  type LookupMarket,
} from "./liveQuoteFetcher";

const FETCH_TIMEOUT_MS = 8000;
const SYMBOL_REGEX = /^[A-Z0-9.=^/-]{1,20}$/;

const VALID_TIMEFRAMES: readonly ChartTimeframe[] = ["1G", "1H", "1A", "1Y", "TÜMÜ"];
const VALID_TIMEFRAME_SET = new Set<string>(VALID_TIMEFRAMES);

export interface HistoricalKlinesResult {
  found: boolean;
  symbol: string;
  market: string;
  timeframe: ChartTimeframe;
  defaultChartMode: ChartViewMode;
  source?: "binance" | "okx" | "yahoo" | "tefas" | "befas";
  points: OhlcPoint[];
}

export function normalizeHistoryParams(
  rawSymbol: string | null | undefined,
  rawMarket: string | null | undefined,
  rawTimeframe: string | null | undefined,
): { symbol: string; market: LookupMarket; timeframe: ChartTimeframe } | null {
  if (typeof rawSymbol !== "string" || typeof rawMarket !== "string") {
    return null;
  }
  const cleanSymbol = rawSymbol.trim().toUpperCase();
  const cleanMarket = rawMarket.trim().toUpperCase();
  if (!SYMBOL_REGEX.test(cleanSymbol) || !isValidLookupMarket(cleanMarket)) {
    return null;
  }
  const tfRaw = (rawTimeframe ?? "1A").trim().toUpperCase();
  const timeframe = (tfRaw === "TUMU" ? "TÜMÜ" : tfRaw) as ChartTimeframe;
  if (!VALID_TIMEFRAME_SET.has(timeframe)) {
    return null;
  }
  return {
    symbol: normalizeSymbolForMarket(cleanSymbol, cleanMarket),
    market: cleanMarket,
    timeframe,
  };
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

function toIsoDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatTefasDate(ms: number): string {
  const d = new Date(ms);
  const day = String(d.getUTCDate()).padStart(2, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const y = d.getUTCFullYear();
  return `${day}.${m}.${y}`;
}

function toFinitePositive(val: unknown): number | null {
  const num = typeof val === "number" ? val : Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function sortAndDedupePoints(points: OhlcPoint[]): OhlcPoint[] {
  const map = new Map<string | number, OhlcPoint>();
  for (const pt of points) {
    map.set(pt.time, pt);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (typeof a.time === "number" && typeof b.time === "number") {
      return a.time - b.time;
    }
    return String(a.time).localeCompare(String(b.time));
  });
}

const CRYPTO_TF_MAP: Record<ChartTimeframe, { iv: string; lim: number; okxBar: string; intraday: boolean }> = {
  "1G": { iv: "15m", lim: 96, okxBar: "15m", intraday: true },
  "1H": { iv: "1h", lim: 168, okxBar: "1H", intraday: true },
  "1A": { iv: "4h", lim: 180, okxBar: "4H", intraday: true },
  "1Y": { iv: "1d", lim: 365, okxBar: "1D", intraday: false },
  "TÜMÜ": { iv: "1w", lim: 260, okxBar: "1W", intraday: false },
};

function parseKlineArray(
  rows: unknown[],
  intraday: boolean,
): OhlcPoint[] {
  const points: OhlcPoint[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const tsMs = Number(row[0]);
    const open = toFinitePositive(row[1]);
    const high = toFinitePositive(row[2]);
    const low = toFinitePositive(row[3]);
    const close = toFinitePositive(row[4]);
    if (!Number.isFinite(tsMs) || tsMs <= 0 || !open || !high || !low || !close) continue;
    const time = intraday ? Math.floor(tsMs / 1000) : toIsoDate(tsMs);
    points.push({ time, open, high, low, close, value: close });
  }
  return sortAndDedupePoints(points);
}

function toOkxInstId(pair: string): string {
  if (pair.endsWith("USDT") && pair.length > 4) return `${pair.slice(0, -4)}-USDT`;
  if (pair.endsWith("TRY") && pair.length > 3) return `${pair.slice(0, -3)}-TRY`;
  if (pair.endsWith("EUR") && pair.length > 3) return `${pair.slice(0, -3)}-EUR`;
  return `${pair}-USDT`;
}

async function fetchCryptoKlines(
  pair: string,
  timeframe: ChartTimeframe,
  fetchFn: FetchLike,
): Promise<{ points: OhlcPoint[]; source: "binance" | "okx" } | null> {
  const cfg = CRYPTO_TF_MAP[timeframe];
  const binanceUrls = [
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${cfg.iv}&limit=${cfg.lim}`,
    `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${cfg.iv}&limit=${cfg.lim}`,
  ];
  for (const url of binanceUrls) {
    try {
      const res = await fetchWithTimeout(fetchFn, url);
      if (!res.ok) continue;
      const data = (await res.json()) as unknown;
      if (!Array.isArray(data)) continue;
      const points = parseKlineArray(data, cfg.intraday);
      if (points.length > 0) {
        return { points, source: "binance" };
      }
    } catch {
      // Sonraki Binance veya OKX ucuna gec
    }
  }

  try {
    const instId = toOkxInstId(pair);
    const okxUrl = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(instId)}&bar=${cfg.okxBar}&limit=${Math.min(cfg.lim, 300)}`;
    const res = await fetchWithTimeout(fetchFn, okxUrl);
    if (res.ok) {
      const json = (await res.json()) as { data?: unknown[] };
      if (Array.isArray(json?.data)) {
        const points = parseKlineArray(json.data, cfg.intraday);
        if (points.length > 0) {
          return { points, source: "okx" };
        }
      }
    }
  } catch {
    // Veri bulunamadi
  }
  return null;
}

const YAHOO_TF_MAP: Record<ChartTimeframe, { range: string; interval: string; intraday: boolean }> = {
  "1G": { range: "1d", interval: "15m", intraday: true },
  "1H": { range: "5d", interval: "1h", intraday: true },
  "1A": { range: "1mo", interval: "1d", intraday: false },
  "1Y": { range: "1y", interval: "1d", intraday: false },
  "TÜMÜ": { range: "5y", interval: "1wk", intraday: false },
};

function resolveYahooHistorySymbol(symbol: string, market: LookupMarket): string {
  const clean = symbol.trim().toUpperCase();
  if (market === "COMMODITY") {
    if (clean === "GRAM-GUMUS" || clean === "XAG") return "SI=F";
    if (clean === "GRAM-ALTIN" || clean === "CEYREK-ALTIN" || clean === "XAU") return "GC=F";
    return clean;
  }
  if (market === "FX") {
    const code = clean.replace(/\/TRY$/i, "").replace(/TRY$/i, "");
    return `${code}TRY=X`;
  }
  return clean;
}

async function fetchYahooKlines(
  symbol: string,
  market: LookupMarket,
  timeframe: ChartTimeframe,
  fetchFn: FetchLike,
): Promise<OhlcPoint[] | null> {
  const cfg = YAHOO_TF_MAP[timeframe];
  const yahooSym = resolveYahooHistorySymbol(symbol, market);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=${cfg.range}&interval=${cfg.interval}`;
  try {
    const res = await fetchWithTimeout(fetchFn, url, {
      headers: { "User-Agent": "kendi-rotan-history/1.0" },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: unknown[];
          indicators?: {
            quote?: Array<{
              open?: unknown[];
              high?: unknown[];
              low?: unknown[];
              close?: unknown[];
            }>;
          };
        }>;
      };
    };
    const result = json?.chart?.result?.[0];
    const timestamps = result?.timestamp;
    const quote = result?.indicators?.quote?.[0];
    if (!Array.isArray(timestamps) || !quote) return null;

    const points: OhlcPoint[] = [];
    for (let i = 0; i < timestamps.length; i += 1) {
      const tsSec = Number(timestamps[i]);
      const open = toFinitePositive(quote.open?.[i]);
      const high = toFinitePositive(quote.high?.[i]);
      const low = toFinitePositive(quote.low?.[i]);
      const close = toFinitePositive(quote.close?.[i]);
      if (!Number.isFinite(tsSec) || tsSec <= 0 || !open || !high || !low || !close) continue;
      const time = cfg.intraday ? Math.floor(tsSec) : toIsoDate(tsSec * 1000);
      points.push({ time, open, high, low, close, value: close });
    }
    const sorted = sortAndDedupePoints(points);
    return sorted.length > 0 ? sorted : null;
  } catch {
    return null;
  }
}

const TEFAS_DAYS_MAP: Record<ChartTimeframe, number> = {
  "1G": 7,
  "1H": 10,
  "1A": 30,
  "1Y": 365,
  "TÜMÜ": 1095,
};

async function fetchTefasHistory(
  symbol: string,
  market: "TEFAS" | "BEFAS",
  timeframe: ChartTimeframe,
  fetchFn: FetchLike,
): Promise<OhlcPoint[] | null> {
  const nowMs = Date.now();
  const startMs = nowMs - TEFAS_DAYS_MAP[timeframe] * 86_400_000;
  const body = new URLSearchParams({
    fontip: market === "BEFAS" ? "EMK" : "YAT",
    sfontur: "",
    fonkod: symbol.trim().toUpperCase(),
    fongrup: "",
    bastarih: formatTefasDate(startMs),
    bittarih: formatTefasDate(nowMs),
    fonturkod: "",
    fonunvantip: "",
  });

  try {
    const res = await fetchWithTimeout(fetchFn, "https://www.tefas.gov.tr/api/DB/BindHistoryInfo", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "User-Agent": "kendi-rotan-history/1.0",
      },
      body: body.toString(),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: Array<{ TARIH?: unknown; FIYAT?: unknown }> };
    if (!Array.isArray(json?.data)) return null;

    const points: OhlcPoint[] = [];
    for (const row of json.data) {
      const tsMs = Number(row?.TARIH);
      const price = toFinitePositive(row?.FIYAT);
      if (!Number.isFinite(tsMs) || tsMs <= 0 || !price) continue;
      points.push({
        time: toIsoDate(tsMs),
        open: price,
        high: price,
        low: price,
        close: price,
        value: price,
      });
    }
    const sorted = sortAndDedupePoints(points);
    return sorted.length > 0 ? sorted : null;
  } catch {
    return null;
  }
}

/**
 * Secilen varlik ve zaman araligi icin gercek gecmis mum/fiyat serisi dondurur.
 * TL_CASH veya veri bulunamayan durumlarda sahte egri uretmez ({ found: false, points: [] }).
 */
export async function fetchHistoricalKlines(
  symbol: string,
  market: LookupMarket | "TL_CASH",
  timeframe: ChartTimeframe,
  fetchFn: FetchLike = fetch,
): Promise<HistoricalKlinesResult> {
  if (market === "TL_CASH") {
    return {
      found: false,
      symbol,
      market,
      timeframe,
      defaultChartMode: "area",
      points: [],
    };
  }

  if (market === "CRYPTO") {
    const res = await fetchCryptoKlines(symbol, timeframe, fetchFn);
    if (!res) {
      return { found: false, symbol, market, timeframe, defaultChartMode: "candlestick", points: [] };
    }
    return {
      found: true,
      symbol,
      market,
      timeframe,
      defaultChartMode: "candlestick",
      source: res.source,
      points: res.points,
    };
  }

  if (market === "TEFAS" || market === "BEFAS") {
    const points = await fetchTefasHistory(symbol, market, timeframe, fetchFn);
    if (!points) {
      return { found: false, symbol, market, timeframe, defaultChartMode: "area", points: [] };
    }
    return {
      found: true,
      symbol,
      market,
      timeframe,
      defaultChartMode: "area",
      source: market === "BEFAS" ? "befas" : "tefas",
      points,
    };
  }

  const points = await fetchYahooKlines(symbol, market, timeframe, fetchFn);
  if (!points) {
    return { found: false, symbol, market, timeframe, defaultChartMode: "candlestick", points: [] };
  }
  return {
    found: true,
    symbol,
    market,
    timeframe,
    defaultChartMode: "candlestick",
    source: "yahoo",
    points,
  };
}
