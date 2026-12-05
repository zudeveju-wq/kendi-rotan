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
const CACHE_TTL_MS = 15 * 60 * 1000;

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
    if (
      market === "COMMODITY" &&
      (symbol === "GRAM-ALTIN" || symbol === "CEYREK-ALTIN" || symbol === "GRAM-GUMUS")
    ) {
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
  return !Number.isNaN(asOfMs) && nowMs - asOfMs < CACHE_TTL_MS;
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
