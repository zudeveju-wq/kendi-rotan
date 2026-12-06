import Decimal from "decimal.js";
import { fetchHistoricalKlines } from "./historicalKlinesService";
import {
  normalizeLookupInput,
  type FetchLike,
  type LookupMarket,
} from "./liveQuoteFetcher";

export interface DailyChangeItem {
  market: LookupMarket;
  symbol: string;
}

export interface DailyChangeQuote {
  symbol: string;
  market: LookupMarket;
  changePct: string;
  lastPrice?: string;
  previousClose?: string;
}

const FETCH_TIMEOUT_MS = 7_500;
const MAX_BATCH_ITEMS = 60;
const HUNDRED = new Decimal(100);
const ONE = new Decimal(1);

function toFiniteDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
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

function combinePcts(pctA: string, pctB: string): string | null {
  const a = toFiniteDecimal(pctA);
  const b = toFiniteDecimal(pctB);
  if (!a || !b) return null;
  const combined = ONE.plus(a.div(HUNDRED)).mul(ONE.plus(b.div(HUNDRED))).minus(ONE).mul(HUNDRED);
  return combined.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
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

/**
 * `CRYPTO:ARBUSDT,BIST:THYAO.IS,US:VOO,TEFAS:AFT` sorgu metnini dogrulanmis,
 * tekil (<= 60) sembol listesine donusturur. Hicbir kullanici verisi icermez.
 */
export function parseDailyChangeItems(raw: string | null): DailyChangeItem[] {
  if (!raw || typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: DailyChangeItem[] = [];
  for (const token of raw.split(",")) {
    if (out.length >= MAX_BATCH_ITEMS) break;
    const trimmed = token.trim();
    const sep = trimmed.indexOf(":");
    if (sep <= 0) continue;
    const marketPart = trimmed.slice(0, sep);
    const symbolPart = trimmed.slice(sep + 1);
    const normalized = normalizeLookupInput(symbolPart, marketPart);
    if (!normalized) continue;
    const key = `${normalized.market}::${normalized.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
  }
  return out;
}

function toOkxInstId(pair: string): string | null {
  if (pair.endsWith("USDT") && pair.length > 4) return `${pair.slice(0, -4)}-USDT`;
  if (pair.endsWith("TRY") && pair.length > 3) return `${pair.slice(0, -3)}-TRY`;
  if (pair.endsWith("EUR") && pair.length > 3) return `${pair.slice(0, -3)}-EUR`;
  if (pair.endsWith("USD") && pair.length > 3) return `${pair.slice(0, -3)}-USD`;
  return null;
}

async function fetchCryptoDailyBatch(
  symbols: readonly string[],
  fetchFn: FetchLike,
): Promise<DailyChangeQuote[]> {
  if (symbols.length === 0) return [];
  const found = new Map<string, DailyChangeQuote>();
  const query = new URLSearchParams({ symbols: JSON.stringify(symbols) }).toString();
  const binanceUrls = [
    `https://data-api.binance.vision/api/v3/ticker/24hr?${query}`,
    `https://api.binance.com/api/v3/ticker/24hr?${query}`,
  ];

  for (const url of binanceUrls) {
    try {
      const res = await fetchWithTimeout(fetchFn, url);
      if (!res.ok) continue;
      const payload = (await res.json()) as unknown;
      const rows = Array.isArray(payload) ? payload : [payload];
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const rec = row as { symbol?: unknown; priceChangePercent?: unknown; lastPrice?: unknown; prevClosePrice?: unknown };
        const sym = typeof rec.symbol === "string" ? rec.symbol.trim().toUpperCase() : "";
        const pct = toFiniteDecimal(rec.priceChangePercent);
        if (!sym || !pct) continue;
        const last = toFiniteDecimal(rec.lastPrice);
        const prev = toFiniteDecimal(rec.prevClosePrice);
        found.set(sym, {
          symbol: sym,
          market: "CRYPTO",
          changePct: pct.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
          ...(last && last.gt(0) ? { lastPrice: last.toFixed() } : {}),
          ...(prev && prev.gt(0) ? { previousClose: prev.toFixed() } : {}),
        });
      }
      if (found.size > 0) break;
    } catch {
      // Sonraki Binance ucuna veya OKX yedegine gec
    }
  }

  const missing = symbols.filter((sym) => !found.has(sym));
  if (missing.length > 0) {
    const okxResults = await Promise.allSettled(
      missing.map(async (pair): Promise<DailyChangeQuote | null> => {
        const instId = toOkxInstId(pair);
        if (!instId) return null;
        const res = await fetchWithTimeout(
          fetchFn,
          `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(instId)}`,
        );
        if (!res.ok) return null;
        const json = (await res.json()) as { data?: Array<{ last?: unknown; open24h?: unknown }> };
        const last = toFiniteDecimal(json?.data?.[0]?.last);
        const open24h = toFiniteDecimal(json?.data?.[0]?.open24h);
        if (!last || !open24h) return null;
        const changePct = computePct(last, open24h);
        if (!changePct) return null;
        return {
          symbol: pair,
          market: "CRYPTO",
          changePct,
          lastPrice: last.toFixed(),
          previousClose: open24h.toFixed(),
        };
      }),
    );
    for (const settled of okxResults) {
      if (settled.status === "fulfilled" && settled.value) {
        found.set(settled.value.symbol, settled.value);
      }
    }
  }

  return Array.from(found.values());
}

async function fetchYahooDailyChange(
  yahooSymbol: string,
  fetchFn: FetchLike,
): Promise<{ changePct: string; lastPrice: string; previousClose: string } | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=5d`;
    const res = await fetchWithTimeout(fetchFn, url, {
      headers: { "User-Agent": "kendi-rotan-daily/1.0" },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: { regularMarketPrice?: unknown; previousClose?: unknown; chartPreviousClose?: unknown };
          indicators?: { quote?: Array<{ close?: unknown[] }> };
        }>;
      };
    };
    const result = json?.chart?.result?.[0];
    if (!result) return null;

    const rawCloses = result.indicators?.quote?.[0]?.close ?? [];
    const closes = rawCloses
      .map((val) => toFiniteDecimal(val))
      .filter((dec): dec is Decimal => Boolean(dec && dec.gt(0)));

    const metaLast = toFiniteDecimal(result.meta?.regularMarketPrice);
    const metaPrev = toFiniteDecimal(result.meta?.previousClose);

    let last = metaLast && metaLast.gt(0) ? metaLast : closes[closes.length - 1] ?? null;
    let prev: Decimal | null = null;

    if (metaPrev && metaPrev.gt(0) && last && !last.eq(metaPrev)) {
      prev = metaPrev;
    } else if (closes.length >= 2) {
      const latestClose = closes[closes.length - 1]!;
      const prevClose = closes[closes.length - 2]!;
      last = last ?? latestClose;
      prev = last.eq(latestClose) ? prevClose : latestClose;
    } else if (metaPrev && metaPrev.gt(0)) {
      prev = metaPrev;
    }

    if (!last || !prev) return null;
    const changePct = computePct(last, prev);
    if (!changePct) return null;
    return { changePct, lastPrice: last.toFixed(), previousClose: prev.toFixed() };
  } catch {
    return null;
  }
}

function resolveYahooSymbol(item: DailyChangeItem): string {
  if (item.market === "COMMODITY") {
    if (item.symbol === "GRAM-GUMUS") return "SI=F";
    if (item.symbol === "GRAM-ALTIN" || item.symbol === "CEYREK-ALTIN") return "GC=F";
  }
  if (item.market === "FX") {
    const code = item.symbol.replace(/\/TRY$/i, "").replace(/TRY$/i, "");
    return `${code}TRY=X`;
  }
  return item.symbol;
}

function isDerivedTryCommodity(item: DailyChangeItem): boolean {
  return (
    item.market === "COMMODITY" &&
    (item.symbol === "GRAM-ALTIN" || item.symbol === "CEYREK-ALTIN" || item.symbol === "GRAM-GUMUS")
  );
}

async function fetchTefasDailyChange(
  item: DailyChangeItem,
  fetchFn: FetchLike,
): Promise<DailyChangeQuote | null> {
  try {
    const history = await fetchHistoricalKlines(item.symbol, item.market, "1H", fetchFn);
    if (!history.found || history.points.length < 2) return null;
    const prev = toFiniteDecimal(history.points[history.points.length - 2]?.close);
    const last = toFiniteDecimal(history.points[history.points.length - 1]?.close);
    if (!prev || !last) return null;
    const changePct = computePct(last, prev);
    if (!changePct) return null;
    return {
      symbol: item.symbol,
      market: item.market,
      changePct,
      lastPrice: last.toFixed(),
      previousClose: prev.toFixed(),
    };
  } catch {
    return null;
  }
}

/**
 * Tum piyasalardan (CRYPTO, BIST, US, TEFAS, BEFAS, COMMODITY, FX, BYF, EUROBOND)
 * anonim gunluk degisim yuzdelerini paralel ve tekil isteklerle toplar.
 */
export async function fetchDailyChangesBatch(
  items: readonly DailyChangeItem[],
  fetchFn: FetchLike = fetch,
): Promise<DailyChangeQuote[]> {
  if (items.length === 0) return [];

  const cryptoItems = items.filter((item) => item.market === "CRYPTO");
  const tefasItems = items.filter((item) => item.market === "TEFAS" || item.market === "BEFAS");
  const yahooItems = items.filter(
    (item) => item.market !== "CRYPTO" && item.market !== "TEFAS" && item.market !== "BEFAS",
  );
  const needsUsdTry = yahooItems.some(isDerivedTryCommodity);

  const usdTryPromise = needsUsdTry
    ? fetchYahooDailyChange("USDTRY=X", fetchFn)
    : Promise.resolve(null);

  const [cryptoQuotes, tefasSettled, yahooSettled] = await Promise.all([
    fetchCryptoDailyBatch(cryptoItems.map((item) => item.symbol), fetchFn),
    Promise.allSettled(tefasItems.map((item) => fetchTefasDailyChange(item, fetchFn))),
    Promise.allSettled(
      yahooItems.map(async (item): Promise<DailyChangeQuote | null> => {
        const [res, usdTryQuote] = await Promise.all([
          fetchYahooDailyChange(resolveYahooSymbol(item), fetchFn),
          isDerivedTryCommodity(item) ? usdTryPromise : Promise.resolve(null),
        ]);
        if (!res) return null;
        const pct =
          isDerivedTryCommodity(item) && usdTryQuote
            ? (combinePcts(res.changePct, usdTryQuote.changePct) ?? res.changePct)
            : res.changePct;
        return {
          symbol: item.symbol,
          market: item.market,
          changePct: pct,
          lastPrice: res.lastPrice,
          previousClose: res.previousClose,
        };
      }),
    ),
  ]);

  const out: DailyChangeQuote[] = [...cryptoQuotes];
  for (const settled of [...tefasSettled, ...yahooSettled]) {
    if (settled.status === "fulfilled" && settled.value) {
      out.push(settled.value);
    }
  }
  return out;
}
