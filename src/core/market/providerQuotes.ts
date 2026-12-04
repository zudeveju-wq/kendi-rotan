import Decimal from "decimal.js";
import {
  parsePositiveNumeric,
  type CurrencyCode,
  type PriceSource,
} from "@/core/db";

export const TROY_OUNCE_GRAMS = new Decimal("31.1034768");
export const QUARTER_GOLD_PURE_GRAMS = new Decimal("1.6054");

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

function normalizeYahooCryptoSymbol(symbol: string): string {
  const clean = symbol.trim().toUpperCase().replace(/\//g, "-");
  if (clean.endsWith("-USD")) {
    return clean;
  }
  if (clean.endsWith("USDT")) {
    return `${clean.slice(0, -4)}-USD`;
  }
  if (clean.endsWith("USD") && clean.length > 3) {
    return `${clean.slice(0, -3)}-USD`;
  }
  return `${clean}-USD`;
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
  const rawCurr = typeof meta.currency === "string" ? meta.currency.trim().toUpperCase() : "";
  const currency: CurrencyCode =
    rawCurr === "TRY" || rawCurr === "USD" || rawCurr === "EUR"
      ? rawCurr
      : defaultCurrencyForMarket(market);
  return { price: validPrice, currency, priceSource: "yahoo" };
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

export async function fetchDerivedCommodityQuote(
  symbol: string,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const clean = symbol.trim().toUpperCase();
  const yahooSymbol = clean === "GRAM-GUMUS" ? "SI=F" : "GC=F";
  const [ounceQuote, usdTry] = await Promise.all([
    fetchYahooQuote(yahooSymbol, "COMMODITY", fetchFn),
    fetchTcmbFxQuote("USD", fetchFn),
  ]);
  if (!ounceQuote || !usdTry) {
    return null;
  }
  let priceDec = new Decimal(ounceQuote.price).mul(new Decimal(usdTry.price)).div(TROY_OUNCE_GRAMS);
  if (clean === "CEYREK-ALTIN") {
    priceDec = priceDec.mul(QUARTER_GOLD_PURE_GRAMS);
  }
  const formatted = parsePositiveNumeric(priceDec.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8), 8);
  if (!formatted) {
    return null;
  }
  return { price: formatted, currency: "TRY", priceSource: "yahoo" };
}

export async function fetchCryptoQuote(
  symbol: string,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const clean = symbol.trim().toUpperCase();
  const binanceCurrency: CurrencyCode = clean.endsWith("TRY")
    ? "TRY"
    : clean.endsWith("EUR")
      ? "EUR"
      : "USD";
  const urls = [
    `https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(clean)}`,
    `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(clean)}`,
  ];
  for (const binanceUrl of urls) {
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
      // Bir sonraki Binance ucuna veya Yahoo yedegine gec
    }
  }
  return fetchYahooQuote(normalizeYahooCryptoSymbol(clean), "CRYPTO", fetchFn);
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
