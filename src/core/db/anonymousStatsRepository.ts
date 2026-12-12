import { KR_ERROR_CODES, isKrErrorCode, type KrErrorCode } from "../observability/errorCatalog";
import type { SqlExecutor } from "./index";

export { KR_ERROR_CODES, type KrErrorCode };

export const ANONYMOUS_STAT_EVENTS = [
  "app_open",
  "trade_added",
  "cashflow_added",
  "vault_sync",
  "notification_opt_in",
  "notification_opt_out",
  "android_widget_refresh",
] as const;

export type AnonymousStatEventType = (typeof ANONYMOUS_STAT_EVENTS)[number];

export const ANONYMOUS_STAT_PLATFORMS = ["web", "android", "pwa"] as const;

export type AnonymousStatPlatform = (typeof ANONYMOUS_STAT_PLATFORMS)[number];

const ALLOWED_EVENTS = new Set<string>(ANONYMOUS_STAT_EVENTS);
const ALLOWED_PLATFORMS = new Set<string>(ANONYMOUS_STAT_PLATFORMS);
const ALLOWED_EVENT_KEYS = new Set<string>(["eventType", "platform"]);
const ALLOWED_ERROR_KEYS = new Set<string>(["errorCode", "platform"]);
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface AnonymousStatPayload {
  eventType: AnonymousStatEventType;
  platform: AnonymousStatPlatform;
}

export interface AnonymousErrorStatPayload {
  errorCode: KrErrorCode;
  platform: AnonymousStatPlatform;
}

export type ValidatedAnonymousPayload = AnonymousStatPayload | AnonymousErrorStatPayload;

export interface AnonymousDailyStatRow {
  stat_date: string;
  event_type: AnonymousStatEventType;
  platform: AnonymousStatPlatform;
  event_count: number;
  updated_at: string;
}

export interface AnonymousDailyErrorRow {
  stat_date: string;
  error_code: KrErrorCode;
  platform: AnonymousStatPlatform;
  error_count: number;
  updated_at: string;
}

export interface RecordAnonymousStatResult {
  recorded: true;
  statDate: string;
  eventType: AnonymousStatEventType;
  platform: AnonymousStatPlatform;
  eventCount: number;
}

export interface RecordAnonymousErrorResult {
  recorded: true;
  statDate: string;
  errorCode: KrErrorCode;
  platform: AnonymousStatPlatform;
  errorCount: number;
}

export interface AnonymousStatsSummary {
  days: number;
  totalsByEvent: Record<string, number>;
  daily: AnonymousDailyStatRow[];
  totalsByErrorCode?: Record<string, number>;
  dailyErrors?: AnonymousDailyErrorRow[];
}

export class AnonymousStatValidationError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AnonymousStatValidationError";
    this.code = code;
  }
}

/**
 * Poka-Yoke doğrulayıcı: Yalnızca izin verilen alanları ve sabit enum/KR-* kodlarını kabul eder.
 * Kimlik bilgisi (deviceId, email, IP), serbest metin veya finansal tutar içeren tüm ek alanları reddeder.
 */
export function validateAnonymousStatPayload(raw: unknown): ValidatedAnonymousPayload {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new AnonymousStatValidationError(
      "INVALID_PAYLOAD",
      "İstek gövdesi geçerli bir JSON nesnesi olmalıdır.",
    );
  }

  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record);
  const hasEventType = "eventType" in record;
  const hasErrorCode = "errorCode" in record;

  if (hasEventType && hasErrorCode) {
    throw new AnonymousStatValidationError(
      "UNEXPECTED_FIELDS",
      "Aynı istekte hem eventType hem errorCode gönderilemez.",
    );
  }

  const allowedKeys = hasErrorCode ? ALLOWED_ERROR_KEYS : ALLOWED_EVENT_KEYS;
  const unexpectedKeys = keys.filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AnonymousStatValidationError(
      "UNEXPECTED_FIELDS",
      "Anonim istatistik isteği yalnızca izin verilen alanları içerebilir.",
    );
  }

  const platformRaw = record.platform === undefined ? "web" : record.platform;
  const platform = typeof platformRaw === "string" ? platformRaw.trim() : "";
  if (!ALLOWED_PLATFORMS.has(platform)) {
    throw new AnonymousStatValidationError(
      "INVALID_PLATFORM",
      "Geçersiz platform türü (web, android veya pwa olmalıdır).",
    );
  }

  if (hasErrorCode) {
    const errorCode = typeof record.errorCode === "string" ? record.errorCode.trim() : "";
    if (!isKrErrorCode(errorCode)) {
      throw new AnonymousStatValidationError(
        "INVALID_ERROR_CODE",
        "Geçersiz opak hata kodu.",
      );
    }
    return {
      errorCode,
      platform: platform as AnonymousStatPlatform,
    };
  }

  const eventType = typeof record.eventType === "string" ? record.eventType.trim() : "";
  if (!ALLOWED_EVENTS.has(eventType)) {
    throw new AnonymousStatValidationError(
      "INVALID_EVENT_TYPE",
      "Geçersiz anonim istatistik olay türü.",
    );
  }

  return {
    eventType: eventType as AnonymousStatEventType,
    platform: platform as AnonymousStatPlatform,
  };
}

function resolveUtcStatDate(explicitDate?: string): string {
  if (explicitDate && ISO_DATE_PATTERN.test(explicitDate)) {
    return explicitDate;
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Günlük anonim sayacı atomik olarak 1 artırır (sıfır PII, sıfır cihaz ID).
 */
export async function recordAnonymousStatEvent(
  executor: SqlExecutor,
  payload: AnonymousStatPayload,
  statDateOverride?: string,
): Promise<RecordAnonymousStatResult> {
  const statDate = resolveUtcStatDate(statDateOverride);
  const res = await executor<{ event_count: number | string } & Record<string, unknown>>(
    `INSERT INTO anonymous_daily_stats (stat_date, event_type, platform, event_count, updated_at)
     VALUES ($1::date, $2, $3, 1, NOW())
     ON CONFLICT (stat_date, event_type, platform) DO UPDATE
     SET event_count = anonymous_daily_stats.event_count + 1,
         updated_at = NOW()
     RETURNING event_count`,
    [statDate, payload.eventType, payload.platform],
  );

  const rawCount = res.rows[0]?.event_count ?? 1;
  const eventCount = Number.isFinite(Number(rawCount)) ? Math.max(1, Math.trunc(Number(rawCount))) : 1;

  return {
    recorded: true,
    statDate,
    eventType: payload.eventType,
    platform: payload.platform,
    eventCount,
  };
}

/**
 * Günlük anonim opak KR-* hata sayacını atomik olarak 1 artırır (sıfır PII, sıfır serbest metin).
 */
export async function recordAnonymousErrorEvent(
  executor: SqlExecutor,
  payload: AnonymousErrorStatPayload,
  statDateOverride?: string,
): Promise<RecordAnonymousErrorResult> {
  const statDate = resolveUtcStatDate(statDateOverride);
  const res = await executor<{ error_count: number | string } & Record<string, unknown>>(
    `INSERT INTO anonymous_daily_error_counts (stat_date, error_code, platform, error_count, updated_at)
     VALUES ($1::date, $2, $3, 1, NOW())
     ON CONFLICT (stat_date, error_code, platform) DO UPDATE
     SET error_count = anonymous_daily_error_counts.error_count + 1,
         updated_at = NOW()
     RETURNING error_count`,
    [statDate, payload.errorCode, payload.platform],
  );

  const rawCount = res.rows[0]?.error_count ?? 1;
  const errorCount = Number.isFinite(Number(rawCount)) ? Math.max(1, Math.trunc(Number(rawCount))) : 1;

  return {
    recorded: true,
    statDate,
    errorCode: payload.errorCode,
    platform: payload.platform,
    errorCount,
  };
}

/**
 * Son N güne ait toplu anonim sayaç özetini döndürür (1..90 gün arası).
 */
export async function listAnonymousDailyStats(
  executor: SqlExecutor,
  requestedDays = 30,
): Promise<AnonymousStatsSummary> {
  const days = Number.isFinite(requestedDays)
    ? Math.min(90, Math.max(1, Math.trunc(requestedDays)))
    : 30;

  const res = await executor<AnonymousDailyStatRow & Record<string, unknown>>(
    `SELECT TO_CHAR(stat_date, 'YYYY-MM-DD') AS stat_date,
            event_type,
            platform,
            event_count,
            updated_at
     FROM anonymous_daily_stats
     WHERE stat_date >= CURRENT_DATE - ($1::integer - 1)
     ORDER BY stat_date DESC, event_type ASC, platform ASC`,
    [days],
  );

  const totalsByEvent: Record<string, number> = {};
  const daily: AnonymousDailyStatRow[] = res.rows.map((row) => {
    const count = Number.isFinite(Number(row.event_count))
      ? Math.max(0, Math.trunc(Number(row.event_count)))
      : 0;
    totalsByEvent[row.event_type] = (totalsByEvent[row.event_type] ?? 0) + count;
    return {
      stat_date: String(row.stat_date),
      event_type: row.event_type,
      platform: row.platform,
      event_count: count,
      updated_at: String(row.updated_at ?? ""),
    };
  });

  const totalsByErrorCode: Record<string, number> = {};
  let dailyErrors: AnonymousDailyErrorRow[] = [];
  try {
    const errRes = await executor<AnonymousDailyErrorRow & Record<string, unknown>>(
      `SELECT TO_CHAR(stat_date, 'YYYY-MM-DD') AS stat_date,
              error_code,
              platform,
              error_count,
              updated_at
       FROM anonymous_daily_error_counts
       WHERE stat_date >= CURRENT_DATE - ($1::integer - 1)
       ORDER BY stat_date DESC, error_code ASC, platform ASC`,
      [days],
    );
    dailyErrors = errRes.rows
      .filter((row) => isKrErrorCode(row.error_code))
      .map((row) => {
        const count = Number.isFinite(Number(row.error_count))
          ? Math.max(0, Math.trunc(Number(row.error_count)))
          : 0;
        totalsByErrorCode[row.error_code] = (totalsByErrorCode[row.error_code] ?? 0) + count;
        return {
          stat_date: String(row.stat_date),
          error_code: row.error_code,
          platform: row.platform,
          error_count: count,
          updated_at: String(row.updated_at ?? ""),
        };
      });
  } catch {
    // Migration henüz uygulanmadıysa olay özetini kesmeden boş hata listesi dön.
    dailyErrors = [];
  }

  return { days, totalsByEvent, daily, totalsByErrorCode, dailyErrors };
}
