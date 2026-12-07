import Decimal from "decimal.js";

/** Postgres NUMERIC kolonlariyla uyumlu string temsili. */
export type NumericString = string;

export type AssetMarket =
  | "BIST"
  | "US"
  | "TEFAS"
  | "BEFAS"
  | "CRYPTO"
  | "CASH"
  | "COMMODITY"
  | "FX"
  | "EUROBOND"
  | "BYF";
export type CurrencyCode = "TRY" | "USD" | "EUR" | "GBP" | "JPY" | "CHF";
export type PriceSource = "yahoo" | "tefas" | "befas" | "binance" | "tcmb" | "manual";

export interface DatabaseStatus {
  configured: boolean;
  provider: "neon-postgres";
}

export interface DeviceRow {
  id: string;
  recovery_code_hash: string;
  privacy_mode_default: boolean;
  created_at: string;
  last_seen_at: string;
}

export interface AssetRow {
  id: string;
  symbol: string;
  market: AssetMarket;
  currency: CurrencyCode;
  name: string;
  last_price: NumericString | null;
  price_source: PriceSource;
  is_delayed?: boolean;
  delay_minutes?: number;
  price_as_of: string | null;
  stale_since: string | null;
  last_error: string | null;
  updated_at: string;
}

export interface FxRateRow {
  base_currency: "USD" | "EUR";
  quote_currency: "TRY";
  rate_date: string;
  rate: NumericString;
  source: "tcmb" | "tcmb_historical";
  stale_since: string | null;
  updated_at: string;
}

export interface CpiRateRow {
  period_month: string;
  monthly_change_pct: NumericString;
  yearly_change_pct: NumericString;
  index_value: NumericString;
  source: "tuik" | "manual";
  updated_at: string;
}

export interface TransactionRow {
  id: string;
  device_id: string;
  asset_id: string;
  tx_type: "BUY" | "SELL" | "DIVIDEND" | "BES_CONTRIBUTION" | "BES_STATE_MATCH";
  quantity: NumericString;
  unit_price: NumericString;
  fee_amount: NumericString;
  currency: CurrencyCode;
  fx_rate_usd_try: NumericString;
  tx_date: string;
  import_fingerprint?: string | null;
  notes: string;
  created_at: string;
}

export interface CashflowRow {
  id: string;
  device_id: string;
  flow_type: "INCOME" | "FIXED_EXPENSE" | "VARIABLE_EXPENSE";
  category: string;
  amount: NumericString;
  currency: CurrencyCode;
  flow_date: string;
  is_recurring: boolean;
  created_at: string;
}

export interface FireSettingsRow {
  device_id: string;
  annual_expense_target: NumericString;
  withdrawal_rate: NumericString;
  expected_real_return: NumericString;
  monthly_savings_target: NumericString;
  target_currency: CurrencyCode;
  updated_at: string;
}

export type SqlParam = string | number | boolean | null;

export interface SqlQueryResult<T> {
  rows: T[];
  rowCount: number;
}

export type SqlExecutor = <T extends Record<string, unknown>>(
  sql: string,
  params?: ReadonlyArray<SqlParam>,
) => Promise<SqlQueryResult<T>>;

export interface NeonHttpConfig {
  connectionString: string;
  endpointUrl?: string;
  timeoutMs?: number;
}

/**
 * Veritabani yapilandirma durumunu baglanti dizesini ifsa etmeden dondurur.
 * Canli baglanti bilgisi asla istemciye veya loglara yazilmaz.
 */
export function getDatabaseStatus(): DatabaseStatus {
  const url = process.env.DATABASE_URL?.trim();
  return {
    configured: Boolean(url),
    provider: "neon-postgres",
  };
}

/**
 * Postgres NUMERIC kolonlarina yazilacak pozitif degerleri dogrular.
 * 0, negatif, NaN veya gecersiz string degerlerde null doner (Poka-Yoke).
 */
export function parsePositiveNumeric(raw: unknown, scale = 8): NumericString | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const normalized = String(raw).trim().replace(",", ".");
  if (!normalized) {
    return null;
  }
  try {
    const value = new Decimal(normalized);
    if (!value.isFinite() || value.lte(0)) {
      return null;
    }
    return value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale);
  } catch {
    return null;
  }
}

/**
 * Neon Postgres baglanti dizesinden HTTP SQL uc noktasini turetir.
 * Hata mesajlari asla kimlik bilgisi icermez.
 */
export function resolveNeonHttpEndpoint(connectionString: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("Gecersiz DATABASE_URL bicimi.");
  }
  if (!parsed.hostname) {
    throw new Error("DATABASE_URL icinde sunucu adi eksik.");
  }
  return `https://${parsed.hostname}/sql`;
}

/**
 * Serverless ortamlar icin sifir ekstra paketli Neon HTTP SQL yurutucusu olusturur.
 * Sorgular her zaman parametreli ($1, $2, ...) gonderilir.
 */
export function createNeonHttpExecutor(config?: Partial<NeonHttpConfig>): SqlExecutor {
  const connectionString = (config?.connectionString ?? process.env.DATABASE_URL ?? "").trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL tanimli degil.");
  }
  const endpoint = config?.endpointUrl ?? resolveNeonHttpEndpoint(connectionString);
  const timeoutMs = config?.timeoutMs ?? 8000;

  return async function executeNeonSql<T extends Record<string, unknown>>(
    query: string,
    params: ReadonlyArray<SqlParam> = [],
  ): Promise<SqlQueryResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Neon-Connection-String": connectionString,
        },
        body: JSON.stringify({ query, params }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(`Neon SQL istegi basarisiz (HTTP ${response.status}).`);
      }

      const payload = (await response.json()) as { rows?: T[]; rowCount?: number };
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      return {
        rows,
        rowCount: typeof payload.rowCount === "number" ? payload.rowCount : rows.length,
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Verilen tarih veya oncesindeki en yakin gecerli doviz kurunu getirir
 * (hafta sonu / resmi tatil fallback'i).
 */
export async function findFxRateOnOrBefore(
  executor: SqlExecutor,
  baseCurrency: "USD" | "EUR",
  targetDate: string,
  quoteCurrency: "TRY" = "TRY",
): Promise<FxRateRow | null> {
  const result = await executor<FxRateRow & Record<string, unknown>>(
    `SELECT base_currency, quote_currency, rate_date, rate, source, stale_since, updated_at
     FROM fx_rates
     WHERE base_currency = $1
       AND quote_currency = $2
       AND rate_date <= $3::date
     ORDER BY rate_date DESC
     LIMIT 1`,
    [baseCurrency, quoteCurrency, targetDate],
  );
  return result.rows[0] ?? null;
}

const DELAYED_MARKETS = new Set<AssetMarket>(["BIST", "EUROBOND", "BYF"]);

/**
 * Piyasa turune gore 15 dk gecikmeli kaynak meta bilgisini dondurur.
 */
export function resolveMarketDelayMetadata(market: AssetMarket): {
  isDelayed: boolean;
  delayMinutes: number;
} {
  const isDelayed = DELAYED_MARKETS.has(market);
  return {
    isDelayed,
    delayMinutes: isDelayed ? 15 : 0,
  };
}

/**
 * Varlik fiyatini Poka-Yoke kurallariyla gunceller:
 * - Gecerli (>0) fiyat gelirse fiyati gunceller ve stale_since'i temizler.
 * - Gecersiz fiyat/hata durumunda mevcut last_price korunur, stale_since isaretlenir.
 */
export async function recordAssetQuotePokaYoke(
  executor: SqlExecutor,
  input: {
    symbol: string;
    market: AssetMarket;
    currency: CurrencyCode;
    priceSource: PriceSource;
    rawPrice: unknown;
    asOfIso: string;
    errorReason?: string | null;
  },
): Promise<{ updated: boolean; stale: boolean }> {
  const delayMeta = resolveMarketDelayMetadata(input.market);
  const validPrice = parsePositiveNumeric(input.rawPrice, 8);
  if (validPrice !== null) {
    await executor(
      `INSERT INTO assets (symbol, market, currency, last_price, price_source, is_delayed, delay_minutes, price_as_of, stale_since, last_error, updated_at)
       VALUES ($1, $2, $3, $4::numeric, $5, $6, $7, $8::timestamptz, NULL, NULL, NOW())
       ON CONFLICT (symbol, market) DO UPDATE SET
         last_price = EXCLUDED.last_price,
         price_source = EXCLUDED.price_source,
         is_delayed = EXCLUDED.is_delayed,
         delay_minutes = EXCLUDED.delay_minutes,
         price_as_of = EXCLUDED.price_as_of,
         stale_since = NULL,
         last_error = NULL,
         updated_at = NOW()`,
      [
        input.symbol,
        input.market,
        input.currency,
        validPrice,
        input.priceSource,
        delayMeta.isDelayed,
        delayMeta.delayMinutes,
        input.asOfIso,
      ],
    );
    return { updated: true, stale: false };
  }

  await executor(
    `UPDATE assets
     SET stale_since = COALESCE(stale_since, $3::timestamptz),
         last_error = $4,
         is_delayed = $5,
         delay_minutes = $6,
         updated_at = NOW()
     WHERE symbol = $1 AND market = $2`,
    [
      input.symbol,
      input.market,
      input.asOfIso,
      (input.errorReason ?? "invalid_or_zero_price").slice(0, 240),
      delayMeta.isDelayed,
      delayMeta.delayMinutes,
    ],
  );
  return { updated: false, stale: true };
}

export {
  VaultUnauthorizedError,
  VaultVersionConflictError,
  assertDeviceVaultAccess,
  deleteEncryptedVaultByDevice,
  insertEncryptedVaultRecord,
  listEncryptedVaultRecords,
  syncEncryptedVaultRecord,
  type DeleteVaultResult,
  type EncryptedVaultRecordRow,
  type SyncVaultRecordResult,
} from "./vaultRepository";

export {
  ANONYMOUS_STAT_EVENTS,
  ANONYMOUS_STAT_PLATFORMS,
  AnonymousStatValidationError,
  listAnonymousDailyStats,
  recordAnonymousStatEvent,
  validateAnonymousStatPayload,
  type AnonymousDailyStatRow,
  type AnonymousStatEventType,
  type AnonymousStatPayload,
  type AnonymousStatPlatform,
  type AnonymousStatsSummary,
  type RecordAnonymousStatResult,
} from "./anonymousStatsRepository";
