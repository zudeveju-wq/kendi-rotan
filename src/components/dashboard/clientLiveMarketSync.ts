import Decimal from "decimal.js";
import {
  applyMarketPricesToHoldings,
  normalizeMatchSymbol,
  quoteFractionDigits,
  type MarketPriceQuote,
  type ValuationHoldingLike,
} from "@/core/finance";

export const LIVE_MARKET_INTERVAL_MS = 900_000;
export const LIVE_FETCH_TIMEOUT_MS = 8_000;

const LIVE_CRYPTO_TICKER_ENDPOINT = "https://data-api.binance.vision/api/v3/ticker/price";
const BIST_OPEN_MIN = 9 * 60 + 55;
const BIST_CLOSE_MIN = 18 * 60 + 15;
const WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

export type MarketBadgeKind = "live" | "last" | "offline";

interface TickerRow {
  symbol: string;
  price: string;
}

export interface LiveCryptoOverlayResult<T> {
  holdings: T[];
  badgeKind: MarketBadgeKind;
  statusMessage: string;
  priceTryBySymbol: Record<string, string>;
}

function istanbulParts(now: Date): { weekday: string; minutes: number; hhmm: string } | null {
  if (Number.isNaN(now.getTime())) return null;
  const bag = new Map(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const weekday = bag.get("weekday") ?? "";
  const hour = Number(bag.get("hour"));
  const minute = Number(bag.get("minute"));
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return {
    weekday,
    minutes: hour * 60 + minute,
    hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

/** Hafta içi 09:55–18:15, İstanbul. Hafta sonu ve seans dışı false. */
export function isBistMarketHours(now: Date): boolean {
  const parts = istanbulParts(now);
  if (!parts || !WEEKDAYS.has(parts.weekday)) return false;
  return parts.minutes >= BIST_OPEN_MIN && parts.minutes <= BIST_CLOSE_MIN;
}

export function formatMarketBadge(kind: MarketBadgeKind, at: Date): string {
  const hhmm = istanbulParts(at)?.hhmm ?? "--:--";
  if (kind === "live") return `Canlı · ${hhmm}`;
  if (kind === "last") return `Son Fiyat · ${hhmm}`;
  return `Çevrimdışı · ${hhmm}`;
}

export function beginRefreshClick(lock: { current: boolean }): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function endRefreshClick(lock: { current: boolean }): void {
  lock.current = false;
}

/** Sekme görünürken 15 dakikada bir yeniler. */
export function installVisibleMarketRefresh(refresh: () => void): () => void {
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible") refresh();
  }, LIVE_MARKET_INTERVAL_MS);
  return () => window.clearInterval(timer);
}

function positiveDecimalText(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().replace(",", ".");
  if (!text) return null;
  try {
    const dec = new Decimal(text);
    return dec.isFinite() && dec.gt(0) ? text : null;
  } catch {
    return null;
  }
}

/** USDT fiyatı × USDTTRY. Geçersiz girdide null; mevcut fiyatın üzerine yazılmaz. */
export function computeCryptoPriceTry(usdtPrice: string, usdtTryRate: string): string | null {
  const priceText = positiveDecimalText(usdtPrice);
  const rateText = positiveDecimalText(usdtTryRate);
  if (!priceText || !rateText) return null;
  const tryPrice = new Decimal(priceText).mul(new Decimal(rateText));
  if (!tryPrice.isFinite() || tryPrice.lte(0)) return null;
  const scale = quoteFractionDigits(tryPrice);
  return tryPrice.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale);
}

function cryptoPairs(holdings: ReadonlyArray<ValuationHoldingLike>): string[] {
  const pairs = new Set<string>();
  for (const holding of holdings) {
    if (holding.assetClass !== "CRYPTO") continue;
    const pair = normalizeMatchSymbol(holding.symbol, "CRYPTO", holding.subType);
    if (pair) pairs.add(pair);
  }
  return [...pairs];
}

function parseTickerRows(payload: unknown): TickerRow[] | null {
  const rows = Array.isArray(payload) ? payload : [payload];
  if (rows.length === 0) return null;
  const parsed: TickerRow[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") return null;
    const record = row as { symbol?: unknown; price?: unknown };
    if (typeof record.symbol !== "string") return null;
    const price = typeof record.price === "string" || typeof record.price === "number"
      ? String(record.price)
      : "";
    if (!price) return null;
    parsed.push({ symbol: record.symbol, price });
  }
  return parsed;
}

async function fetchTickerRows(symbols: readonly string[], fetchImpl: typeof fetch): Promise<TickerRow[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIVE_FETCH_TIMEOUT_MS);
  try {
    const query = new URLSearchParams();
    query.set("symbols", JSON.stringify(symbols));
    const endpoint = `${LIVE_CRYPTO_TICKER_ENDPOINT}?${query.toString()}`;
    const response = await fetchImpl(endpoint, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) return null;
    return parseTickerRows(await response.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function offlineResult<T>(holdings: ReadonlyArray<T>, now: Date): LiveCryptoOverlayResult<T> {
  return {
    holdings: [...holdings],
    badgeKind: "offline",
    statusMessage: formatMarketBadge("offline", now),
    priceTryBySymbol: {},
  };
}

/**
 * Kripto için tek toplu istek. Fon ve BIST bu fonksiyondan dışarı çıkmaz.
 * Sıfır, negatif, NaN, boş veya zaman aşımı mevcut fiyatı değiştirmez.
 */
export async function overlayLiveCryptoPrices<T extends ValuationHoldingLike>(
  holdings: ReadonlyArray<T>,
  fallbackUsdTryRate: string,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<LiveCryptoOverlayResult<T>> {
  const pairs = cryptoPairs(holdings);
  if (pairs.length === 0) {
    return {
      holdings: [...holdings],
      badgeKind: "last",
      statusMessage: formatMarketBadge("last", now),
      priceTryBySymbol: {},
    };
  }

  const rows = await fetchTickerRows([...pairs, "USDTTRY"], fetchImpl);
  if (!rows) return offlineResult(holdings, now);

  const usdtTry = positiveDecimalText(rows.find((row) => row.symbol.toUpperCase() === "USDTTRY")?.price)
    ?? positiveDecimalText(fallbackUsdTryRate);
  if (!usdtTry) return offlineResult(holdings, now);

  const priceTryBySymbol: Record<string, string> = {};
  const quotes: MarketPriceQuote[] = [];
  for (const pair of pairs) {
    const row = rows.find((item) => item.symbol.toUpperCase() === pair);
    const priceTry = row ? computeCryptoPriceTry(row.price, usdtTry) : null;
    if (!priceTry) continue;
    priceTryBySymbol[pair] = priceTry;
    quotes.push({
      symbol: pair,
      market: "CRYPTO",
      currency: "TRY",
      lastPrice: priceTry,
      priceAsOf: now.toISOString(),
      staleSince: null,
      isDelayed: false,
    });
  }
  if (quotes.length === 0) return offlineResult(holdings, now);

  const applied = applyMarketPricesToHoldings(holdings, quotes, usdtTry);
  return {
    holdings: applied.holdings,
    badgeKind: "live",
    statusMessage: formatMarketBadge("live", now),
    priceTryBySymbol,
  };
}
