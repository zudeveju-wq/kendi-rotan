import {
  createNeonHttpExecutor,
  getDatabaseStatus,
  parsePositiveNumeric,
  type SqlExecutor,
} from "@/core/db";
import { isValidIsoDate } from "@/core/finance";

export type HistoricalFxSource = "db" | "tcmb_historical" | "latest_fallback";

export interface HistoricalFxLookupResult {
  found: boolean;
  requestedDate: string;
  rateDate: string | null;
  usdTry: string | null;
  source: HistoricalFxSource | null;
}

export interface HistoricalFxDeps {
  executor?: SqlExecutor | null;
  fetchImpl?: typeof fetch;
  todayIso?: string;
}

interface FxRow extends Record<string, unknown> {
  rate?: string | number | null;
  rate_date?: string | null;
}

const MAX_BACKTRACK_DAYS = 7;
const DB_MATCH_TOLERANCE_DAYS = 5;
const FETCH_TIMEOUT_MS = 4500;

/** Veritabanı ve TCMB boşsa kullanılan güncel USD/TRY yedeği. */
export const USD_TRY_FALLBACK_RATE = "36.000000";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map((part) => Number(part));
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function diffDaysIso(laterIso: string, earlierIso: string): number {
  const [y1, m1, d1] = laterIso.split("-").map((part) => Number(part));
  const [y2, m2, d2] = earlierIso.split("-").map((part) => Number(part));
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t1 - t2) / 86_400_000);
}

function buildTcmbArchiveUrl(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `https://www.tcmb.gov.tr/kurlar/${year}${month}/${day}${month}${year}.xml`;
}

/**
 * TCMB gunluk/arsiv XML yanitindan USD/TRY kurunu (ForexSelling veya ForexBuying) cikarir.
 */
export function parseTcmbUsdTryXml(xml: string): string | null {
  if (typeof xml !== "string" || xml.length === 0) {
    return null;
  }
  const usdBlock = /<Currency[^>]*CurrencyCode="USD"[^>]*>([\s\S]*?)<\/Currency>/i.exec(xml);
  if (!usdBlock) {
    return null;
  }
  const block = usdBlock[1];
  const selling = /<ForexSelling>([^<]+)<\/ForexSelling>/i.exec(block)?.[1]?.trim();
  const buying = /<ForexBuying>([^<]+)<\/ForexBuying>/i.exec(block)?.[1]?.trim();
  const candidate = selling || buying;
  if (!candidate) {
    return null;
  }
  return parsePositiveNumeric(candidate.replace(",", "."), 6);
}

async function fetchTcmbHistoricalRate(
  requestedDate: string,
  fetchImpl: typeof fetch,
): Promise<{ rateDate: string; usdTry: string } | null> {
  for (let offset = 0; offset <= MAX_BACKTRACK_DAYS; offset += 1) {
    const probeDate = shiftIsoDate(requestedDate, -offset);
    const url = buildTcmbArchiveUrl(probeDate);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: "application/xml,text/xml;q=0.9,*/*;q=0.8" },
      }).finally(() => clearTimeout(timer));

      if (!res.ok) {
        continue;
      }
      const xml = await res.text();
      const rate = parseTcmbUsdTryXml(xml);
      if (rate) {
        return { rateDate: probeDate, usdTry: rate };
      }
    } catch {
      // Tatil/hafta sonu veya gecici ag hatasinda onceki gun denenir
    }
  }
  return null;
}

function resolveExecutor(override?: SqlExecutor | null): SqlExecutor | null {
  if (override !== undefined) {
    return override;
  }
  if (!getDatabaseStatus().configured) {
    return null;
  }
  try {
    return createNeonHttpExecutor();
  } catch {
    return null;
  }
}

/**
 * Verilen YYYY-MM-DD tarihi icin USD/TRY kurunu anonim olarak dondurur.
 * Oncelik: Neon DB fx_rates -> TCMB arsiv XML (ve DB onbellekleme) -> DB en guncel kur.
 */
export async function lookupHistoricalUsdTryRate(
  dateInput: string,
  deps: HistoricalFxDeps = {},
): Promise<HistoricalFxLookupResult> {
  const trimmed = typeof dateInput === "string" ? dateInput.trim() : "";
  if (!isValidIsoDate(trimmed)) {
    throw new Error("Geçerli bir YYYY-MM-DD tarihi girilmelidir.");
  }

  const todayIso = deps.todayIso ?? new Date().toISOString().slice(0, 10);
  const effectiveDate = trimmed > todayIso ? todayIso : trimmed;
  const executor = resolveExecutor(deps.executor);
  const fetchImpl = deps.fetchImpl ?? fetch;

  if (executor) {
    try {
      const dbRes = await executor<FxRow>(
        `SELECT rate, rate_date::text AS rate_date
         FROM fx_rates
         WHERE base_currency = 'USD'
           AND quote_currency = 'TRY'
           AND rate_date <= $1::date
         ORDER BY rate_date DESC
         LIMIT 1`,
        [effectiveDate],
      );
      const row = dbRes.rows[0];
      const rate = row ? parsePositiveNumeric(row.rate, 6) : null;
      const rateDate = row?.rate_date ? String(row.rate_date).slice(0, 10) : null;
      if (rate && rateDate && diffDaysIso(effectiveDate, rateDate) <= DB_MATCH_TOLERANCE_DAYS) {
        return {
          found: true,
          requestedDate: trimmed,
          rateDate,
          usdTry: rate,
          source: "db",
        };
      }
    } catch {
      // DB sorgusu basarisizsa TCMB arsivine dus
    }
  }

  const tcmb = await fetchTcmbHistoricalRate(effectiveDate, fetchImpl);
  if (tcmb) {
    if (executor) {
      try {
        await executor(
          `INSERT INTO fx_rates (base_currency, quote_currency, rate_date, rate, source)
           VALUES ('USD', 'TRY', $1::date, $2::numeric, 'tcmb_historical')
           ON CONFLICT (base_currency, quote_currency, rate_date)
           DO UPDATE SET rate = EXCLUDED.rate, updated_at = NOW()`,
          [tcmb.rateDate, tcmb.usdTry],
        );
      } catch {
        // Onbellek yazma hatasi yaniti engellemez
      }
    }
    return {
      found: true,
      requestedDate: trimmed,
      rateDate: tcmb.rateDate,
      usdTry: tcmb.usdTry,
      source: "tcmb_historical",
    };
  }

  if (executor) {
    try {
      const latestRes = await executor<FxRow>(
        `SELECT rate, rate_date::text AS rate_date
         FROM fx_rates
         WHERE base_currency = 'USD'
           AND quote_currency = 'TRY'
         ORDER BY rate_date DESC
         LIMIT 1`,
      );
      const row = latestRes.rows[0];
      const rate = row ? parsePositiveNumeric(row.rate, 6) : null;
      const rateDate = row?.rate_date ? String(row.rate_date).slice(0, 10) : null;
      if (rate) {
        return {
          found: true,
          requestedDate: trimmed,
          rateDate,
          usdTry: rate,
          source: "latest_fallback",
        };
      }
    } catch {
      // Sessizce not found don
    }
  }

  return {
    found: false,
    requestedDate: trimmed,
    rateDate: null,
    usdTry: null,
    source: null,
  };
}
