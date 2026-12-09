import {
  createNeonHttpExecutor,
  getDatabaseStatus,
  parsePositiveNumeric,
  recordAssetQuotePokaYoke,
  resolveMarketDelayMetadata,
  type AssetMarket,
  type CurrencyCode,
  type PriceSource,
  type SqlExecutor,
} from "@/core/db";
import { isDerivedTryCommoditySymbol } from "./commodityCatalog";
import {
  defaultCurrencyForMarket,
  fetchCryptoQuote,
  fetchDerivedCommodityQuote,
  fetchTcmbFxQuote,
  fetchTefasQuote,
  fetchYahooQuote,
  type FetchLike,
  type LookupMarket,
} from "./providerQuotes";
import { isExtremePriceDeviation } from "./quoteGuard";
import { isBistSessionOpen, isListedSessionOpen } from "./sessionCalendar";

export type { FetchLike, LookupMarket };

export const LOOKUP_MARKETS: readonly LookupMarket[] = [
  "BIST",
  "US",
  "TEFAS",
  "BEFAS",
  "CRYPTO",
  "COMMODITY",
  "EUROBOND",
  "BYF",
  "FX",
] as const;

const LOOKUP_MARKET_SET = new Set<string>(LOOKUP_MARKETS);
const SYMBOL_REGEX = /^[A-Z0-9.=^/-]{1,20}$/;
const inFlightLookups = new Map<string, Promise<LookupQuoteResult>>();
const CACHE_TTL_MS = 15 * 60 * 1000;
const OPEN_SESSION_TTL_MS = 10 * 60 * 1000;
const TEFAS_PUBLISH_TTL_MS = 45 * 60 * 1000;
const CLOSED_SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const ISTANBUL_WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

function istanbulDateParts(date: Date): { weekday: string; dateKey: string; minutes: number } | null {
  if (Number.isNaN(date.getTime())) return null;
  const bag = new Map(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const weekday = bag.get("weekday") ?? "";
  const year = bag.get("year");
  const month = bag.get("month");
  const day = bag.get("day");
  const hour = Number(bag.get("hour"));
  const minute = Number(bag.get("minute"));
  if (!year || !month || !day || !Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return { weekday, dateKey: `${year}-${month}-${day}`, minutes: hour * 60 + minute };
}

export interface LiveQuoteAsset {
  symbol: string;
  market: AssetMarket;
  currency: CurrencyCode;
  lastPrice: string;
  priceSource: PriceSource;
  isDelayed: boolean;
  delayMinutes: number;
  priceAsOf: string | null;
  staleSince: string | null;
}

export interface LookupQuoteResult {
  found: boolean;
  source?: "cache" | "live";
  asset?: LiveQuoteAsset;
}

interface AssetLookupRow extends Record<string, unknown> {
  symbol?: string;
  market?: AssetMarket;
  currency?: CurrencyCode;
  last_price?: string | number | null;
  price_source?: PriceSource;
  is_delayed?: boolean;
  delay_minutes?: number;
  price_as_of?: string | null;
  stale_since?: string | null;
}

export function isValidLookupMarket(raw: string | null | undefined): raw is LookupMarket {
  return typeof raw === "string" && LOOKUP_MARKET_SET.has(raw.trim().toUpperCase());
}

export function normalizeLookupInput(
  rawSymbol: string | null | undefined,
  rawMarket: string | null | undefined,
): { symbol: string; market: LookupMarket } | null {
  if (typeof rawSymbol !== "string" || typeof rawMarket !== "string") {
    return null;
  }
  const cleanSymbol = rawSymbol.trim().toUpperCase();
  const cleanMarket = rawMarket.trim().toUpperCase();
  if (!SYMBOL_REGEX.test(cleanSymbol) || !isValidLookupMarket(cleanMarket)) {
    return null;
  }
  return {
    symbol: normalizeSymbolForMarket(cleanSymbol, cleanMarket),
    market: cleanMarket,
  };
}

export function normalizeSymbolForMarket(symbol: string, market: LookupMarket): string {
  const clean = symbol.trim().toUpperCase();
  if (market === "BIST" || market === "BYF") {
    return clean.endsWith(".IS") ? clean : `${clean}.IS`;
  }
  if (market === "CRYPTO") {
    const compact = clean.replace(/[-/]/g, "");
    if (
      compact.endsWith("USDT") ||
      compact.endsWith("TRY") ||
      compact.endsWith("USD") ||
      compact.endsWith("EUR")
    ) {
      return compact;
    }
    return `${compact}USDT`;
  }
  return clean;
}

async function fetchLiveQuoteByMarket(
  symbol: string,
  market: LookupMarket,
  fetchFn: FetchLike,
): Promise<{ price: string; currency: CurrencyCode; priceSource: PriceSource } | null> {
  try {
    if (market === "TEFAS" || market === "BEFAS") {
      return await fetchTefasQuote(symbol, market, fetchFn);
    }
    if (market === "CRYPTO") {
      return await fetchCryptoQuote(symbol, fetchFn);
    }
    if (market === "FX") {
      return await fetchTcmbFxQuote(symbol, fetchFn);
    }
    if (market === "COMMODITY" && isDerivedTryCommoditySymbol(symbol)) {
      return await fetchDerivedCommodityQuote(symbol, fetchFn);
    }
    return await fetchYahooQuote(symbol, market, fetchFn);
  } catch {
    return null;
  }
}

function isTrustedBaseline(row: AssetLookupRow | null): boolean {
  if (!row) return false;
  return !(row.market === "CRYPTO" && row.price_source === "yahoo");
}

function isFreshCacheRow(row: AssetLookupRow, nowMs: number): boolean {
  if (row.market === "CRYPTO" && row.price_source === "yahoo") {
    return false;
  }
  if (row.stale_since || !row.price_as_of) {
    return false;
  }
  const asOfMs = new Date(row.price_as_of).getTime();
  if (Number.isNaN(asOfMs) || nowMs < asOfMs) {
    return false;
  }
  const ageMs = nowMs - asOfMs;
  const now = new Date(nowMs);
  const market = row.market;

  if (market === "BIST" || market === "BYF") {
    return ageMs <= (isBistSessionOpen(now) ? OPEN_SESSION_TTL_MS : CLOSED_SESSION_TTL_MS);
  }
  if (market === "US") {
    const sym = typeof row.symbol === "string" ? row.symbol : "";
    const open = sym ? isListedSessionOpen(sym, now) : false;
    return ageMs <= (open ? OPEN_SESSION_TTL_MS : CLOSED_SESSION_TTL_MS);
  }
  if (market === "TEFAS" || market === "BEFAS") {
    const nowTr = istanbulDateParts(now);
    const asOfTr = istanbulDateParts(new Date(asOfMs));
    if (nowTr && ISTANBUL_WEEKDAYS.has(nowTr.weekday)) {
      if (!asOfTr || asOfTr.dateKey !== nowTr.dateKey) return false;
      const inPublishWindow = nowTr.minutes >= 9 * 60 && nowTr.minutes <= 17 * 60;
      return ageMs <= (inPublishWindow ? TEFAS_PUBLISH_TTL_MS : CLOSED_SESSION_TTL_MS);
    }
    return ageMs <= CLOSED_SESSION_TTL_MS;
  }
  return ageMs < CACHE_TTL_MS;
}

/**
 * Tekil anonim sembol icin once Neon onbellegini kontrol eder, yoksa sunucu tarafinda
 * canli fiyat cekip yalnizca gecerli pozitif fiyat donerse Neon'a kaydeder.
 */
export async function lookupAndCacheAssetQuote(
  symbol: string,
  market: LookupMarket,
  options?: {
    executorOverride?: SqlExecutor | null;
    fetchFn?: FetchLike;
    now?: Date;
  },
): Promise<LookupQuoteResult> {
  const canDeduplicate =
    options?.executorOverride === undefined &&
    options?.fetchFn === undefined &&
    options?.now === undefined;
  const dedupeKey = `${market}::${symbol}`;
  if (canDeduplicate) {
    const existing = inFlightLookups.get(dedupeKey);
    if (existing) {
      return existing;
    }
  }

  const run = lookupAndCacheAssetQuoteInternal(symbol, market, options);
  if (!canDeduplicate) {
    return run;
  }
  inFlightLookups.set(dedupeKey, run);
  try {
    return await run;
  } finally {
    if (inFlightLookups.get(dedupeKey) === run) {
      inFlightLookups.delete(dedupeKey);
    }
  }
}

async function lookupAndCacheAssetQuoteInternal(
  symbol: string,
  market: LookupMarket,
  options?: {
    executorOverride?: SqlExecutor | null;
    fetchFn?: FetchLike;
    now?: Date;
  },
): Promise<LookupQuoteResult> {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const fetchFn = options?.fetchFn ?? fetch;

  let executor = options?.executorOverride;
  if (executor === undefined && getDatabaseStatus().configured) {
    try {
      executor = createNeonHttpExecutor();
    } catch {
      executor = null;
    }
  }

  let previousPrice: string | null = null;
  let previousRow: AssetLookupRow | null = null;
  if (executor) {
    try {
      const cached = await executor<AssetLookupRow>(
        `SELECT symbol, market, currency, last_price, price_source, is_delayed, delay_minutes, price_as_of, stale_since
         FROM assets
         WHERE symbol = $1 AND market = $2
         LIMIT 1`,
        [symbol, market],
      );
      const row = cached.rows[0];
      const cachedPrice = row ? parsePositiveNumeric(row.last_price, 8) : null;
      if (row && cachedPrice) {
        previousPrice = cachedPrice;
        previousRow = row;
      }
      if (row && cachedPrice && isFreshCacheRow(row, now.getTime())) {
        const delayMeta = resolveMarketDelayMetadata(market);
        return {
          found: true,
          source: "cache",
          asset: {
            symbol,
            market,
            currency: row.currency ?? defaultCurrencyForMarket(market),
            lastPrice: cachedPrice,
            priceSource: row.price_source ?? "manual",
            isDelayed: row.is_delayed ?? delayMeta.isDelayed,
            delayMinutes: row.delay_minutes ?? delayMeta.delayMinutes,
            priceAsOf: row.price_as_of ? new Date(row.price_as_of).toISOString() : null,
            staleSince: null,
          },
        };
      }
    } catch {
      // Onbellek okuma hatasinda canli cekime devam et
    }
  }

  const live = await fetchLiveQuoteByMarket(symbol, market, fetchFn);
  const trusted = Boolean(previousPrice && isTrustedBaseline(previousRow));
  const deviant = Boolean(live && trusted && isExtremePriceDeviation(previousPrice, live.price));
  if (!live || deviant) {
    if (executor && trusted && previousRow) {
      try {
        await recordAssetQuotePokaYoke(executor, {
          symbol,
          market,
          currency: previousRow.currency ?? defaultCurrencyForMarket(market),
          priceSource: previousRow.price_source ?? "yahoo",
          rawPrice: null,
          asOfIso: nowIso,
          errorReason: deviant ? "extreme_deviation" : "invalid_or_zero_price",
        });
      } catch {
        // Bayatlik damgasi yazilamasa da eski fiyat korunur
      }
    }
    if (!trusted || !previousPrice || !previousRow) {
      return { found: false };
    }
    const delayMeta = resolveMarketDelayMetadata(market);
    return {
      found: true,
      source: "cache",
      asset: {
        symbol,
        market,
        currency: previousRow.currency ?? defaultCurrencyForMarket(market),
        lastPrice: previousPrice,
        priceSource: previousRow.price_source ?? "manual",
        isDelayed: previousRow.is_delayed ?? delayMeta.isDelayed,
        delayMinutes: previousRow.delay_minutes ?? delayMeta.delayMinutes,
        priceAsOf: previousRow.price_as_of ? new Date(previousRow.price_as_of).toISOString() : null,
        staleSince: nowIso,
      },
    };
  }

  if (executor) {
    try {
      await recordAssetQuotePokaYoke(executor, {
        symbol,
        market,
        currency: live.currency,
        priceSource: live.priceSource,
        rawPrice: live.price,
        asOfIso: nowIso,
      });
    } catch {
      // DB yazma hatasi canli fiyati dondurmeyi engellemez
    }
  }

  const delayMeta = resolveMarketDelayMetadata(market);
  return {
    found: true,
    source: "live",
    asset: {
      symbol,
      market,
      currency: live.currency,
      lastPrice: live.price,
      priceSource: live.priceSource,
      isDelayed: delayMeta.isDelayed,
      delayMinutes: delayMeta.delayMinutes,
      priceAsOf: nowIso,
      staleSince: null,
    },
  };
}
