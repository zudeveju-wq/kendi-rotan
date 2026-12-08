import Decimal from "decimal.js";
import {
  parsePositiveNumeric,
  type CurrencyCode,
  type PriceSource,
} from "@/core/db";
import {
  getPhysicalGoldMultiplier,
  QUARTER_GOLD_PURE_GRAMS,
  TROY_OUNCE_GRAMS,
} from "./commodityCatalog";

export { QUARTER_GOLD_PURE_GRAMS, TROY_OUNCE_GRAMS };

export type LookupMarket =
  | "BIST"
  | "US"
  | "TEFAS"
  | "BEFAS"
  | "CRYPTO"
  | "COMMODITY"
  | "EUROBOND"
  | "BYF"
  | "FX";

export type FetchLike = typeof fetch;

const FETCH_TIMEOUT_MS = 8000;

export function defaultCurrencyForMarket(market: LookupMarket): CurrencyCode {
  if (market === "US" || market === "CRYPTO" || market === "COMMODITY" || market === "EUROBOND") {
    return "USD";
  }
  return "TRY";
}

export const VERIFIED_YAHOO_CRYPTO_MAP: Readonly<Record<string, string>> = {
  BTCUSDT: "BTC-USD",
  ETHUSDT: "ETH-USD",
  SOLUSDT: "SOL-USD",
  BNBUSDT: "BNB-USD",
  XRPUSDT: "XRP-USD",
  AVAXUSDT: "AVAX-USD",
  ADAUSDT: "ADA-USD",
  DOGEUSDT: "DOGE-USD",
  DOTUSDT: "DOT-USD",
  LINKUSDT: "LINK-USD",
  ARBUSDT: "ARB11841-USD",
  OPUSDT: "OP-USD",
  SUIUSDT: "SUI20947-USD",
  TONUSDT: "TON11419-USD",
  APTUSDT: "APT21794-USD",
};

function normalizeBinanceCryptoPair(symbol: string): string {
  const compact = symbol.trim().toUpperCase().replace(/[-/\s]/g, "");
  if (compact.endsWith("USDT") || compact.endsWith("TRY") || compact.endsWith("EUR")) {
    return compact;
  }
  if (compact.endsWith("USD") && compact.length > 3) {
    return `${compact.slice(0, -3)}USDT`;
  }
  return `${compact}USDT`;
}

function toOkxInstId(pair: string): string | null {
  if (pair.endsWith("USDT") && pair.length > 4) {
    return `${pair.slice(0, -4)}-USDT`;
  }
  if (pair.endsWith("TRY") && pair.length > 3) {
    return `${pair.slice(0, -3)}-TRY`;
  }
  if (pair.endsWith("EUR") && pair.length > 3) {
    return `${pair.slice(0, -3)}-EUR`;
  }
  if (pair.endsWith("USD") && pair.length > 3) {
    return `${pair.slice(0, -3)}-USD`;
  }
  return null;
}

export function resolveVerifiedYahooCryptoSymbol(symbol: string): string | null {
  const pair = normalizeBinanceCryptoPair(symbol);
  return VERIFIED_YAHOO_CRYPTO_MAP[pair] ?? null;
}

async function fetchWithTimeout(
  fetchFn: FetchLike,
  url: string,
  init?: RequestInit,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchYahooQuote(
  querySymbol: string,
  market: LookupMarket,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(querySymbol)}?interval=1d&range=1d`;
  const response = await fetchWithTimeout(fetchFn, url, {
    headers: { "User-Agent": "kendi-rotan-lookup/1.0" },
  });
  if (!response.ok) {
    return null;
  }
  const json = (await response.json()) as {
    chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown; chartPreviousClose?: unknown; currency?: unknown } }> };
  };
  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta) {
    return null;
  }
  const rawPrice = meta.regularMarketPrice ?? meta.chartPreviousClose;
  const validPrice = parsePositiveNumeric(rawPrice, 8);
  if (!validPrice) {
    return null;
  }
  const rawCurr = typeof meta.currency === "string" ? meta.currency.trim() : "";
  const normalized = normalizeYahooMoney(rawCurr, validPrice, market);
  if (!normalized) {
    return null;
  }
  return { price: normalized.price, currency: normalized.currency, priceSource: "yahoo" };
}

function normalizeYahooMoney(
  rawCurr: string,
  price: string,
  market: LookupMarket,
): { price: string; currency: CurrencyCode } | null {
  if (rawCurr === "GBp" || rawCurr.toUpperCase() === "GBX") {
    const pounds = new Decimal(price).div(100);
    const formatted = parsePositiveNumeric(pounds.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8), 8);
    if (!formatted) return null;
    return { price: formatted, currency: "GBP" };
  }
  const curr = rawCurr.toUpperCase();
  if (curr === "TRY" || curr === "USD" || curr === "EUR" || curr === "GBP" || curr === "JPY" || curr === "CHF") {
    return { price, currency: curr };
  }
  if (!curr) {
    return { price, currency: defaultCurrencyForMarket(market) };
  }
  return null;
}

function extractFonfiyatPrice(row: Record<string, unknown>): string | null {
  for (const key of ["fiyat", "price", "birim_fiyat", "last_price", "FIYAT"] as const) {
    const valid = parsePositiveNumeric(row[key], 8);
    if (valid) {
      return valid;
    }
  }
  return null;
}

function extractFonfiyatCode(row: Record<string, unknown>): string {
  for (const key of ["kod", "code", "fon_kodu", "symbol", "FONKODU"] as const) {
    const val = row[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim().toUpperCase();
    }
  }
  return "";
}

function unwrapFonfiyatRows(payload: unknown): Array<Record<string, unknown>> {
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

export async function fetchTefasQuote(
  symbol: string,
  market: "TEFAS" | "BEFAS",
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const cleanCode = symbol.trim().toUpperCase();
  if (!cleanCode) {
    return null;
  }
  const url = `https://fonfiyat.com.tr/v1/funds/${encodeURIComponent(cleanCode)}.json`;
  const response = await fetchWithTimeout(fetchFn, url, {
    headers: { "User-Agent": "kendi-rotan-lookup/1.0" },
  });
  if (!response.ok) {
    return null;
  }
  const payload = (await response.json()) as unknown;
  const rows = unwrapFonfiyatRows(payload);
  for (const row of rows) {
    const rowCode = extractFonfiyatCode(row);
    if (rowCode && rowCode !== cleanCode) {
      continue;
    }
    const validPrice = extractFonfiyatPrice(row);
    if (validPrice) {
      return {
        price: validPrice,
        currency: "TRY",
        priceSource: market === "BEFAS" ? "befas" : "tefas",
      };
    }
  }
  return null;
}

async function fetchPaxgGramGoldTry(
  fetchFn: FetchLike,
): Promise<{ gramGoldTry: Decimal; priceSource: PriceSource } | null> {
  const [paxgUsdt, usdtTry] = await Promise.all([
    fetchCryptoQuote("PAXGUSDT", fetchFn).catch(() => null),
    fetchCryptoQuote("USDTTRY", fetchFn).catch(() => null),
  ]);
  if (!paxgUsdt || !usdtTry) {
    return null;
  }
  const gramGoldTry = new Decimal(paxgUsdt.price)
    .mul(new Decimal(usdtTry.price))
    .div(TROY_OUNCE_GRAMS);
  if (!gramGoldTry.isFinite() || gramGoldTry.lte(0)) {
    return null;
  }
  return { gramGoldTry, priceSource: "binance" };
}

export async function fetchDerivedCommodityQuote(
  symbol: string,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const clean = symbol.trim().toUpperCase();
  if (clean === "GRAM-GUMUS") {
    const [ounceQuote, usdTry] = await Promise.all([
      fetchYahooQuote("SI=F", "COMMODITY", fetchFn).catch(() => null),
      fetchTcmbFxQuote("USD", fetchFn).catch(() => null),
    ]);
    if (!ounceQuote || !usdTry) {
      return null;
    }
    const priceDec = new Decimal(ounceQuote.price)
      .mul(new Decimal(usdTry.price))
      .div(TROY_OUNCE_GRAMS);
    const formatted = parsePositiveNumeric(
      priceDec.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8),
      8,
    );
    return formatted ? { price: formatted, currency: "TRY", priceSource: "yahoo" } : null;
  }

  const multiplier = getPhysicalGoldMultiplier(clean);
  if (!multiplier) {
    return null;
  }

  let gramGoldTry: Decimal | null = null;
  let priceSource: PriceSource = "yahoo";

  const [ounceQuote, usdTry] = await Promise.all([
    fetchYahooQuote("GC=F", "COMMODITY", fetchFn).catch(() => null),
    fetchTcmbFxQuote("USD", fetchFn).catch(() => null),
  ]);
  if (ounceQuote && usdTry) {
    gramGoldTry = new Decimal(ounceQuote.price)
      .mul(new Decimal(usdTry.price))
      .div(TROY_OUNCE_GRAMS);
  } else {
    const paxgFallback = await fetchPaxgGramGoldTry(fetchFn);
    if (paxgFallback) {
      gramGoldTry = paxgFallback.gramGoldTry;
      priceSource = paxgFallback.priceSource;
    }
  }

  if (!gramGoldTry || !gramGoldTry.isFinite() || gramGoldTry.lte(0)) {
    return null;
  }

  const priceDec = gramGoldTry.mul(multiplier);
  const formatted = parsePositiveNumeric(
    priceDec.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8),
    8,
  );
  if (!formatted) {
    return null;
  }
  return { price: formatted, currency: "TRY", priceSource };
}

export async function fetchCryptoQuote(
  symbol: string,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const pair = normalizeBinanceCryptoPair(symbol);
  const binanceCurrency: CurrencyCode = pair.endsWith("TRY")
    ? "TRY"
    : pair.endsWith("EUR")
      ? "EUR"
      : "USD";
  const binanceUrls = [
    `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(pair)}`,
    `https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(pair)}`,
  ];
  for (const binanceUrl of binanceUrls) {
    try {
      const response = await fetchWithTimeout(fetchFn, binanceUrl);
      if (response.ok) {
        const data = (await response.json()) as { price?: unknown };
        const validPrice = parsePositiveNumeric(data?.price, 8);
        if (validPrice) {
          return { price: validPrice, currency: binanceCurrency, priceSource: "binance" };
        }
      }
    } catch {
      // Bir sonraki Binance ucuna, OKX veya dogrulanmis Yahoo yedegine gec
    }
  }

  const okxInstId = toOkxInstId(pair);
  if (okxInstId) {
    try {
      const okxUrl = `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(okxInstId)}`;
      const response = await fetchWithTimeout(fetchFn, okxUrl);
      if (response.ok) {
        const payload = (await response.json()) as { data?: Array<{ last?: unknown }> };
        const validPrice = parsePositiveNumeric(payload?.data?.[0]?.last, 8);
        if (validPrice) {
          return { price: validPrice, currency: binanceCurrency, priceSource: "binance" };
        }
      }
    } catch {
      // Dogrulanmis Yahoo haritasina dus
    }
  }

  const verifiedYahooSymbol = resolveVerifiedYahooCryptoSymbol(pair);
  if (!verifiedYahooSymbol) {
    return null;
  }
  return fetchYahooQuote(verifiedYahooSymbol, "CRYPTO", fetchFn);
}

export async function fetchTcmbFxQuote(
  symbol: string,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const code = symbol.replace(/\/TRY$/i, "").replace(/TRY$/i, "").toUpperCase();
  const response = await fetchWithTimeout(fetchFn, "https://www.tcmb.gov.tr/kurlar/today.xml");
  if (!response.ok) {
    return null;
  }
  const xml = await response.text();
  const blockRegex = new RegExp(
    `<Currency[^>]+(?:CurrencyCode|Kod)="${code}"[^>]*>([\\s\\S]*?)<\\/Currency>`,
    "i",
  );
  const block = blockRegex.exec(xml)?.[1];
  if (!block) {
    return null;
  }
  const rateMatch =
    /<ForexSelling>([^<]+)<\/ForexSelling>/i.exec(block) ??
    /<BanknoteSelling>([^<]+)<\/BanknoteSelling>/i.exec(block) ??
    /<ForexBuying>([^<]+)<\/ForexBuying>/i.exec(block);
  const validPrice = parsePositiveNumeric(rateMatch?.[1], 6);
  if (!validPrice) {
    return null;
  }
  return { price: validPrice, currency: "TRY", priceSource: "tcmb" };
}
