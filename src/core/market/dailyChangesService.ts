import Decimal from "decimal.js";
import { isDerivedTryCommoditySymbol, isPhysicalGoldSymbol } from "./commodityCatalog";
import {
  combinePcts,
  computePct,
  formatDayInTimezone,
  groupDailyCloses,
  isNearlyEqual,
  latestValidDayFromTimestamps,
  resolveExchangeTimezone,
  toFiniteDecimal,
  toOkxInstId,
  toPositiveDecimal,
  toValidEpochSec,
} from "./dailyChangeMath";
import { normalizeLookupInput, type FetchLike, type LookupMarket } from "./liveQuoteFetcher";
import { fetchTefasDailyBatch } from "./tefasDailyChange";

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

export interface YahooChartMeta {
  regularMarketPrice?: unknown;
  previousClose?: unknown;
  chartPreviousClose?: unknown;
  regularMarketTime?: unknown;
  exchangeTimezoneName?: unknown;
  timezone?: unknown;
  gmtoffset?: unknown;
}

export interface YahooChartResult {
  meta?: YahooChartMeta;
  timestamp?: unknown[];
  indicators?: { quote?: Array<{ close?: unknown[] }> };
}

const FETCH_TIMEOUT_MS = 7_500;
const MAX_BATCH_ITEMS = 60;

async function fetchWithTimeout(fetchFn: FetchLike, url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

/** `CRYPTO:ARBUSDT,BIST:THYAO.IS,US:VOO,TEFAS:AFT` sorgusunu dogrulanmis tekil (<= 60) listeye cevirir. */
export function parseDailyChangeItems(raw: string | null): DailyChangeItem[] {
  if (!raw || typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: DailyChangeItem[] = [];
  for (const token of raw.split(",")) {
    if (out.length >= MAX_BATCH_ITEMS) break;
    const trimmed = token.trim();
    const sep = trimmed.indexOf(":");
    if (sep <= 0) continue;
    const normalized = normalizeLookupInput(trimmed.slice(sep + 1), trimmed.slice(0, sep));
    if (!normalized) continue;
    const key = `${normalized.market}::${normalized.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
  }
  return out;
}

async function fetchCryptoDailyBatch(symbols: readonly string[], fetchFn: FetchLike): Promise<DailyChangeQuote[]> {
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
      for (const row of Array.isArray(payload) ? payload : [payload]) {
        if (!row || typeof row !== "object") continue;
        const rec = row as { symbol?: unknown; priceChangePercent?: unknown; lastPrice?: unknown; prevClosePrice?: unknown };
        const sym = typeof rec.symbol === "string" ? rec.symbol.trim().toUpperCase() : "";
        const pct = toFiniteDecimal(rec.priceChangePercent);
        if (!sym || !pct) continue;
        const last = toPositiveDecimal(rec.lastPrice);
        const prev = toPositiveDecimal(rec.prevClosePrice);
        found.set(sym, {
          symbol: sym,
          market: "CRYPTO",
          changePct: pct.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
          ...(last ? { lastPrice: last.toFixed() } : {}),
          ...(prev ? { previousClose: prev.toFixed() } : {}),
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
        const res = await fetchWithTimeout(fetchFn, `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(instId)}`);
        if (!res.ok) return null;
        const json = (await res.json()) as { data?: Array<{ last?: unknown; open24h?: unknown }> };
        const last = toPositiveDecimal(json?.data?.[0]?.last);
        const open24h = toPositiveDecimal(json?.data?.[0]?.open24h);
        if (!last || !open24h) return null;
        const changePct = computePct(last, open24h);
        return changePct
          ? { symbol: pair, market: "CRYPTO", changePct, lastPrice: last.toFixed(), previousClose: open24h.toFixed() }
          : null;
      }),
    );
    for (const settled of okxResults) {
      if (settled.status === "fulfilled" && settled.value) found.set(settled.value.symbol, settled.value);
    }
  }
  return Array.from(found.values());
}

/**
 * Yahoo `range=5d` ve `range=1d` yanitlarini borsa yerel islem gunune gore
 * birlestirir; 2 gun kaymali `meta.previousClose` (MOGAN vakasi) ve hafta sonu
 * / seans oncesi `%0` carpisma hatasini deterministik olarak engeller.
 */
export function resolveYahooDailyChangeFromCharts(
  yahooSymbol: string,
  chart5d: YahooChartResult,
  chart1d: YahooChartResult | null = null,
  now: Date = new Date(),
): { changePct: string; lastPrice: string; previousClose: string } | null {
  const meta5d = chart5d.meta ?? {};
  const meta1d = chart1d?.meta ?? {};
  const timeZone = resolveExchangeTimezone(yahooSymbol, meta5d.exchangeTimezoneName || meta5d.timezone ? meta5d : meta1d);
  const todayLocalDay = Number.isNaN(now.getTime())
    ? null
    : formatDayInTimezone(Math.floor(now.getTime() / 1000), timeZone);

  const timestamps5d = Array.isArray(chart5d.timestamp) ? chart5d.timestamp : [];
  const rawCloses5d = chart5d.indicators?.quote?.[0]?.close ?? [];
  const dayCloses = timestamps5d.length > 0 ? groupDailyCloses(timestamps5d, rawCloses5d, timeZone, todayLocalDay) : [];
  const flatCloses = rawCloses5d.map(toPositiveDecimal).filter((d): d is Decimal => d !== null);

  const metaLast5d = toPositiveDecimal(meta5d.regularMarketPrice);
  const metaLast1d = toPositiveDecimal(meta1d.regularMarketPrice);
  const regTs5d = toValidEpochSec(meta5d.regularMarketTime);
  const regTs1d = toValidEpochSec(meta1d.regularMarketTime);
  const use1dLast = metaLast1d !== null && (metaLast5d === null || (regTs1d !== null && (regTs5d === null || regTs1d >= regTs5d)));
  const last = (use1dLast ? metaLast1d : metaLast5d) ?? dayCloses[dayCloses.length - 1]?.close ?? flatCloses[flatCloses.length - 1] ?? null;
  if (!last) return null;

  const dayCandidates = [
    dayCloses[dayCloses.length - 1]?.day ?? null,
    regTs5d ? formatDayInTimezone(regTs5d, timeZone) : null,
    regTs1d ? formatDayInTimezone(regTs1d, timeZone) : null,
    latestValidDayFromTimestamps(Array.isArray(chart1d?.timestamp) ? chart1d.timestamp : [], timeZone, todayLocalDay),
  ].filter((d): d is string => d !== null && (!todayLocalDay || d <= todayLocalDay));
  const effectiveDay = dayCandidates.length > 0 ? dayCandidates.reduce((m, c) => (c > m ? c : m)) : todayLocalDay;

  let prev: Decimal | null = null;
  if (dayCloses.length > 0 && effectiveDay) {
    for (let i = dayCloses.length - 1; i >= 0; i -= 1) {
      if (dayCloses[i]!.day < effectiveDay) {
        prev = dayCloses[i]!.close;
        break;
      }
    }
  }

  const chartPrev1d = toPositiveDecimal(meta1d.chartPreviousClose);
  const metaPrev5d = toPositiveDecimal(meta5d.previousClose);
  if (!prev) {
    if (dayCloses.length === 0) {
      if (metaPrev5d && !isNearlyEqual(last, metaPrev5d)) prev = metaPrev5d;
      else if (chartPrev1d && !isNearlyEqual(last, chartPrev1d)) prev = chartPrev1d;
      else if (flatCloses.length >= 2) {
        const latestFlat = flatCloses[flatCloses.length - 1]!;
        prev = isNearlyEqual(last, latestFlat) ? flatCloses[flatCloses.length - 2]! : latestFlat;
      } else prev = metaPrev5d ?? chartPrev1d;
    } else {
      if (chartPrev1d && !isNearlyEqual(last, chartPrev1d)) prev = chartPrev1d;
      else if (metaPrev5d && !isNearlyEqual(last, metaPrev5d)) prev = metaPrev5d;
      else prev = chartPrev1d ?? metaPrev5d;
    }
  }

  if (!prev) return null;
  const changePct = computePct(last, prev);
  return changePct ? { changePct, lastPrice: last.toFixed(), previousClose: prev.toFixed() } : null;
}

async function fetchYahooChart(yahooSymbol: string, range: "5d" | "1d", fetchFn: FetchLike): Promise<YahooChartResult | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=${range}`;
    const res = await fetchWithTimeout(fetchFn, url, { headers: { "User-Agent": "kendi-rotan-daily/1.0" } });
    if (!res.ok) return null;
    const json = (await res.json()) as { chart?: { result?: YahooChartResult[] } };
    return json?.chart?.result?.[0] ?? null;
  } catch {
    return null;
  }
}

async function fetchYahooDailyChange(
  yahooSymbol: string,
  fetchFn: FetchLike,
  now: Date = new Date(),
): Promise<{ changePct: string; lastPrice: string; previousClose: string } | null> {
  const [chart5d, chart1d] = await Promise.all([
    fetchYahooChart(yahooSymbol, "5d", fetchFn),
    fetchYahooChart(yahooSymbol, "1d", fetchFn),
  ]);
  return chart5d ? resolveYahooDailyChangeFromCharts(yahooSymbol, chart5d, chart1d, now) : null;
}

function resolveYahooSymbol(item: DailyChangeItem): string {
  if (item.market === "COMMODITY") {
    if (item.symbol === "GRAM-GUMUS") return "SI=F";
    if (isPhysicalGoldSymbol(item.symbol)) return "GC=F";
  }
  if (item.market === "FX") {
    const code = item.symbol.replace(/=X$/i, "").replace(/\/TRY$/i, "").replace(/TRY$/i, "");
    return `${code}TRY=X`;
  }
  return item.symbol;
}

function isDerivedTryCommodity(item: DailyChangeItem): boolean {
  return item.market === "COMMODITY" && isDerivedTryCommoditySymbol(item.symbol);
}

/** Tum piyasalardan anonim gunluk degisim yuzdelerini paralel ve tekil isteklerle toplar. */
export async function fetchDailyChangesBatch(
  items: readonly DailyChangeItem[],
  fetchFn: FetchLike = fetch,
  now: Date = new Date(),
): Promise<DailyChangeQuote[]> {
  if (items.length === 0) return [];
  const cryptoItems = items.filter((item) => item.market === "CRYPTO");
  const tefasItems = items.filter(
    (item): item is { market: "TEFAS" | "BEFAS"; symbol: string } => item.market === "TEFAS" || item.market === "BEFAS",
  );
  const yahooItems = items.filter((item) => item.market !== "CRYPTO" && item.market !== "TEFAS" && item.market !== "BEFAS");
  const needsUsdTry = yahooItems.some((item) => isDerivedTryCommodity(item) || resolveYahooSymbol(item) === "USDTRY=X");
  const usdTryPromise = needsUsdTry ? fetchYahooDailyChange("USDTRY=X", fetchFn, now) : Promise.resolve(null);
  const needsGold = yahooItems.some((item) => item.market === "COMMODITY" && isPhysicalGoldSymbol(item.symbol));
  const gcPromise = needsGold ? fetchYahooDailyChange("GC=F", fetchFn, now) : Promise.resolve(null);

  let paxgFallbackPromise: Promise<Map<string, DailyChangeQuote>> | null = null;
  const getPaxgFallbackMap = (): Promise<Map<string, DailyChangeQuote>> => {
    if (!paxgFallbackPromise) {
      paxgFallbackPromise = fetchCryptoDailyBatch(["PAXGUSDT", "USDTTRY"], fetchFn).then(
        (list) => new Map(list.map((q) => [q.symbol, q])),
      );
    }
    return paxgFallbackPromise;
  };

  const [cryptoQuotes, tefasQuotes, yahooSettled] = await Promise.all([
    fetchCryptoDailyBatch(cryptoItems.map((item) => item.symbol), fetchFn),
    fetchTefasDailyBatch(tefasItems, fetchFn, now),
    Promise.allSettled(
      yahooItems.map(async (item): Promise<DailyChangeQuote | null> => {
        const yahooSym = resolveYahooSymbol(item);
        const [res, usdTryQuote] = await Promise.all([
          yahooSym === "USDTRY=X"
            ? usdTryPromise
            : yahooSym === "GC=F"
              ? gcPromise
              : fetchYahooDailyChange(yahooSym, fetchFn, now),
          isDerivedTryCommodity(item) ? usdTryPromise : Promise.resolve(null),
        ]);
        if (res) {
          const pct =
            isDerivedTryCommodity(item) && usdTryQuote
              ? (combinePcts(res.changePct, usdTryQuote.changePct) ?? res.changePct)
              : res.changePct;
          return { symbol: item.symbol, market: item.market, changePct: pct, lastPrice: res.lastPrice, previousClose: res.previousClose };
        }
        if (item.market === "COMMODITY" && isPhysicalGoldSymbol(item.symbol)) {
          const fallbackMap = await getPaxgFallbackMap();
          const paxg = fallbackMap.get("PAXGUSDT");
          if (!paxg) return null;
          const fxPct = usdTryQuote?.changePct ?? fallbackMap.get("USDTTRY")?.changePct ?? null;
          if (!fxPct) return null;
          const combined = combinePcts(paxg.changePct, fxPct);
          return combined
            ? { symbol: item.symbol, market: item.market, changePct: combined, lastPrice: paxg.lastPrice, previousClose: paxg.previousClose }
            : null;
        }
        return null;
      }),
    ),
  ]);

  const out: DailyChangeQuote[] = [...cryptoQuotes, ...tefasQuotes];
  for (const settled of yahooSettled) {
    if (settled.status === "fulfilled" && settled.value) out.push(settled.value);
  }
  return out;
}
