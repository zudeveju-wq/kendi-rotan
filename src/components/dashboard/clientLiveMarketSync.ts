import Decimal from "decimal.js";
import {
  applyMarketPricesToHoldings,
  normalizeMatchSymbol,
  quoteFractionDigits,
  type MarketPriceQuote,
  type ValuationHoldingLike,
} from "@/core/finance";
import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { formatMarketBadge, type MarketBadgeKind } from "@/core/market/marketStatusBadge";
import { isBistSessionOpen } from "@/core/market/sessionCalendar";

export { formatMarketBadge, type MarketBadgeKind };

export const LIVE_MARKET_INTERVAL_MS = 900_000;
export const LIVE_FETCH_TIMEOUT_MS = 8_000;
export const MARKET_RESUME_COOLDOWN_MS = 60_000;

const LIVE_CRYPTO_TICKER_ENDPOINT = "https://data-api.binance.vision/api/v3/ticker/price";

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

/** Hafta içi 09:55–18:15, İstanbul. Hafta sonu ve seans dışı false. */
export function isBistMarketHours(now: Date): boolean {
  return isBistSessionOpen(now);
}

export function beginRefreshClick(lock: { current: boolean }): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function endRefreshClick(lock: { current: boolean }): void {
  lock.current = false;
}

export interface VisibleMarketRefreshOptions {
  cooldownMs?: number;
  getLastSuccessAtMs?: () => number | null;
  nowMs?: () => number;
}

/**
 * Sekme gorunurken 15 dakikada bir yeniler.
 * Arka planda (hidden/pagehide) zamanlayiciyi durdurur, on plana donuste cooldown uygular.
 */
export function installVisibleMarketRefresh(
  refresh: () => void,
  options?: VisibleMarketRefreshOptions,
): () => void {
  const cooldownMs = options?.cooldownMs ?? MARKET_RESUME_COOLDOWN_MS;
  const nowFn = options?.nowMs ?? (() => Date.now());
  let timer: number | null = null;
  let lastRefreshAtMs: number | null = null;

  const isForegroundOnline = () => {
    const visible = typeof document === "undefined" || document.visibilityState === "visible";
    const online = typeof navigator === "undefined" || navigator.onLine !== false;
    return visible && online;
  };

  const triggerRefresh = () => {
    if (!isForegroundOnline()) return;
    lastRefreshAtMs = nowFn();
    refresh();
  };

  const stopInterval = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };

  const startInterval = () => {
    if (timer !== null) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    timer = window.setInterval(() => {
      if (isForegroundOnline()) {
        triggerRefresh();
      }
    }, LIVE_MARKET_INTERVAL_MS);
  };

  const handleResume = () => {
    if (!isForegroundOnline()) {
      stopInterval();
      return;
    }
    startInterval();
    const now = nowFn();
    const externalLast = options?.getLastSuccessAtMs?.();
    const lastSuccess = externalLast ?? lastRefreshAtMs;
    if (lastSuccess === null || now - lastSuccess >= cooldownMs) {
      triggerRefresh();
    }
  };

  const handleBackground = () => {
    stopInterval();
  };

  startInterval();
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleResume);
  }
  window.addEventListener("pagehide", handleBackground);
  window.addEventListener("online", handleResume);
  window.addEventListener("offline", handleBackground);

  return () => {
    stopInterval();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleResume);
    }
    window.removeEventListener("pagehide", handleBackground);
    window.removeEventListener("online", handleResume);
    window.removeEventListener("offline", handleBackground);
  };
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
    if (!price) continue;
    parsed.push({ symbol: record.symbol, price });
  }
  return parsed.length > 0 ? parsed : null;
}

async function fetchTickerRows(symbols: readonly string[], fetchImpl: typeof fetch): Promise<TickerRow[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIVE_FETCH_TIMEOUT_MS);
  try {
    const query = new URLSearchParams();
    query.set("symbols", JSON.stringify(symbols));
    const endpoint = `${LIVE_CRYPTO_TICKER_ENDPOINT}?${query.toString()}`;
    const response = await fetchImpl(endpoint, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) {
      recordBlackBoxEvent({
        code: "KR-MKT-01",
        module: "market",
        severity: "warn",
        httpStatus: response.status,
      });
      return null;
    }
    return parseTickerRows(await response.json());
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
    recordBlackBoxEvent({
      code: isTimeout ? "KR-NET-01" : "KR-MKT-01",
      module: "market",
      severity: "warn",
    });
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

function cacheResult<T>(holdings: ReadonlyArray<T>, now: Date): LiveCryptoOverlayResult<T> {
  return {
    holdings: [...holdings],
    badgeKind: "cache",
    statusMessage: formatMarketBadge("cache", now),
    priceTryBySymbol: {},
  };
}

/**
 * Kripto için tek toplu istek. Fon ve BIST bu fonksiyondan dışarı çıkmaz.
 * Sıfır, negatif, NaN veya boş fiyat mevcut degeri degistirmez.
 * Cevrimdisi yalnizca ag kesintisinde doner.
 */
export async function overlayLiveCryptoPrices<T extends ValuationHoldingLike>(
  holdings: ReadonlyArray<T>,
  fallbackUsdTryRate: string,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
  online = true,
): Promise<LiveCryptoOverlayResult<T>> {
  if (!online) return offlineResult(holdings, now);
  const pairs = cryptoPairs(holdings);
  if (pairs.length === 0) return cacheResult(holdings, now);

  const rows = await fetchTickerRows([...pairs, "USDTTRY"], fetchImpl);
  if (!rows) return offlineResult(holdings, now);

  const usdtTry = positiveDecimalText(rows.find((row) => row.symbol.toUpperCase() === "USDTTRY")?.price)
    ?? positiveDecimalText(fallbackUsdTryRate);
  if (!usdtTry) return cacheResult(holdings, now);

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
  if (quotes.length === 0) return cacheResult(holdings, now);

  const applied = applyMarketPricesToHoldings(holdings, quotes, usdtTry);
  return {
    holdings: applied.holdings,
    badgeKind: "live",
    statusMessage: formatMarketBadge("live", now),
    priceTryBySymbol,
  };
}
