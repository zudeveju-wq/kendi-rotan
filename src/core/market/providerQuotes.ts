import {
  parsePositiveNumeric,
  type CurrencyCode,
  type PriceSource,
} from "@/core/db";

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

function formatTefasDate(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export async function fetchTefasQuote(
  symbol: string,
  market: "TEFAS" | "BEFAS",
  fetchFn: FetchLike,
  now: Date,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const endDate = now;
  const startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const body = new URLSearchParams({
    fontip: market === "BEFAS" ? "EMK" : "YAT",
    fonkod: symbol,
    bastarih: formatTefasDate(startDate),
    bittarih: formatTefasDate(endDate),
  });

  const response = await fetchWithTimeout(fetchFn, "https://www.tefas.gov.tr/api/DB/BindHistoryInfo", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      Referer: "https://www.tefas.gov.tr/TarihselVeriler.aspx",
      "X-Requested-With": "XMLHttpRequest",
      "User-Agent": "kendi-rotan-lookup/1.0",
    },
    body: body.toString(),
  });
  if (!response.ok) {
    return null;
  }
  const payload = (await response.json()) as { data?: Array<{ TARIH?: unknown; FIYAT?: unknown }> };
  const rows = Array.isArray(payload?.data) ? [...payload.data] : [];
  rows.sort((a, b) => Number(b?.TARIH ?? 0) - Number(a?.TARIH ?? 0));
  for (const row of rows) {
    const validPrice = parsePositiveNumeric(row?.FIYAT, 8);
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

export async function fetchCryptoQuote(
  symbol: string,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  const binanceUrl = `https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`;
  try {
    const response = await fetchWithTimeout(fetchFn, binanceUrl);
    if (response.ok) {
      const data = (await response.json()) as { price?: unknown };
      const validPrice = parsePositiveNumeric(data?.price, 8);
      if (validPrice) {
        return { price: validPrice, currency: "USD", priceSource: "binance" };
      }
    }
  } catch {
    // Binance erisilemezse Yahoo Finance yedegine dus
  }
  return fetchYahooQuote(normalizeYahooCryptoSymbol(symbol), "CRYPTO", fetchFn);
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
