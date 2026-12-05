import {
  createNeonHttpExecutor,
  getDatabaseStatus,
  parsePositiveNumeric,
  type AssetMarket,
  type CurrencyCode,
  type PriceSource,
  type SqlExecutor,
} from "@/core/db";

export interface PublicAssetQuote {
  symbol: string;
  market: AssetMarket;
  currency: CurrencyCode;
  name?: string;
  lastPrice: string;
  priceSource: PriceSource;
  isDelayed: boolean;
  delayMinutes: number;
  priceAsOf: string | null;
  staleSince: string | null;
}

export interface PublicFxRates {
  usdTry: string | null;
  eurTry: string | null;
  asOf: string | null;
}

export interface MarketPricesPayload {
  configured: boolean;
  fx: PublicFxRates;
  assets: PublicAssetQuote[];
  updatedAt: string;
}

interface AssetCacheRow extends Record<string, unknown> {
  symbol?: string;
  market?: AssetMarket;
  currency?: CurrencyCode;
  name?: string | null;
  last_price?: string | number | null;
  price_source?: PriceSource;
  is_delayed?: boolean;
  delay_minutes?: number;
  price_as_of?: string | null;
  stale_since?: string | null;
}

interface FxCacheRow extends Record<string, unknown> {
  base_currency?: string;
  rate?: string | number | null;
  rate_date?: string | null;
  updated_at?: string | null;
}

function toIsoOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Neon DB'deki anonim piyasa fiyatlarini ve guncel TCMB doviz kurlarini okur.
 * Hicbir kullanici verisi, deviceId veya DATABASE_URL bilgisi dondurmez.
 */
export async function buildMarketPricesPayload(
  executorOverride?: SqlExecutor | null,
): Promise<{ payload: MarketPricesPayload; ok: boolean }> {
  const updatedAt = new Date().toISOString();
  const emptyFx: PublicFxRates = { usdTry: null, eurTry: null, asOf: null };

  let executor = executorOverride;
  if (executor === undefined) {
    if (!getDatabaseStatus().configured) {
      return {
        ok: true,
        payload: {
          configured: false,
          fx: emptyFx,
          assets: [],
          updatedAt,
        },
      };
    }
    try {
      executor = createNeonHttpExecutor();
    } catch {
      return {
        ok: false,
        payload: {
          configured: true,
          fx: emptyFx,
          assets: [],
          updatedAt,
        },
      };
    }
  }

  if (!executor) {
    return {
      ok: true,
      payload: {
        configured: false,
        fx: emptyFx,
        assets: [],
        updatedAt,
      },
    };
  }

  try {
    const [assetRes, fxRes] = await Promise.all([
      executor<AssetCacheRow>(
        `SELECT symbol, market, currency, name, last_price, price_source, is_delayed, delay_minutes, price_as_of, stale_since
         FROM assets
         WHERE last_price IS NOT NULL
           AND NOT (market = 'CRYPTO' AND price_source = 'yahoo')
         ORDER BY market ASC, symbol ASC`,
      ),
      executor<FxCacheRow>(
        `SELECT DISTINCT ON (base_currency)
                base_currency, rate, rate_date, updated_at
         FROM fx_rates
         WHERE quote_currency = 'TRY'
           AND base_currency IN ('USD', 'EUR')
         ORDER BY base_currency, rate_date DESC`,
      ),
    ]);

    const assets: PublicAssetQuote[] = [];
    for (const row of assetRes.rows) {
      if (row.market === "CRYPTO" && row.price_source === "yahoo") {
        continue;
      }
      const lastPrice = parsePositiveNumeric(row.last_price, 8);
      if (!lastPrice || !row.symbol || !row.market || !row.currency) {
        continue;
      }
      const cleanName = typeof row.name === "string" ? row.name.trim() : "";
      assets.push({
        symbol: String(row.symbol).trim().toUpperCase(),
        market: row.market,
        currency: row.currency,
        ...(cleanName ? { name: cleanName } : {}),
        lastPrice,
        priceSource: row.price_source ?? "manual",
        isDelayed: Boolean(row.is_delayed),
        delayMinutes: Number.isFinite(Number(row.delay_minutes)) ? Number(row.delay_minutes) : 0,
        priceAsOf: toIsoOrNull(row.price_as_of),
        staleSince: toIsoOrNull(row.stale_since),
      });
    }

    let usdTry: string | null = null;
    let eurTry: string | null = null;
    let fxAsOf: string | null = null;

    for (const row of fxRes.rows) {
      const rate = parsePositiveNumeric(row.rate, 6);
      if (!rate) {
        continue;
      }
      const code = String(row.base_currency ?? "").trim().toUpperCase();
      if (code === "USD") {
        usdTry = rate;
      } else if (code === "EUR") {
        eurTry = rate;
      }
      const candidateIso = toIsoOrNull(row.updated_at) ?? (row.rate_date ? String(row.rate_date).slice(0, 10) : null);
      if (candidateIso && (!fxAsOf || candidateIso > fxAsOf)) {
        fxAsOf = candidateIso;
      }
    }

    return {
      ok: true,
      payload: {
        configured: true,
        fx: { usdTry, eurTry, asOf: fxAsOf },
        assets,
        updatedAt,
      },
    };
  } catch {
    return {
      ok: false,
      payload: {
        configured: true,
        fx: emptyFx,
        assets: [],
        updatedAt,
      },
    };
  }
}
