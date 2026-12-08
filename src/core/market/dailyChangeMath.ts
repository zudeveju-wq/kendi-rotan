import Decimal from "decimal.js";
import type { YahooChartMeta } from "./dailyChangesService";

const MAX_VALID_EPOCH_SEC = 4_102_444_800;
const HUNDRED = new Decimal(100);
const ONE = new Decimal(1);

export function toFiniteDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  const text = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : raw;
  if (typeof text !== "string") return null;
  const normalized = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) return null;
  try {
    const dec = new Decimal(normalized);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

export function toPositiveDecimal(raw: unknown): Decimal | null {
  const dec = toFiniteDecimal(raw);
  return dec && dec.gt(0) ? dec : null;
}

export function toValidEpochSec(raw: unknown): number | null {
  const ts = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(ts) && ts > 0 && ts <= MAX_VALID_EPOCH_SEC ? ts : null;
}

export function computePct(last: Decimal, prev: Decimal): string | null {
  if (!last.gt(0) || !prev.gt(0)) return null;
  return last.minus(prev).div(prev).mul(HUNDRED).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
}

export function combinePcts(pctA: string, pctB: string): string | null {
  const a = toFiniteDecimal(pctA);
  const b = toFiniteDecimal(pctB);
  if (!a || !b) return null;
  return ONE.plus(a.div(HUNDRED))
    .mul(ONE.plus(b.div(HUNDRED)))
    .minus(ONE)
    .mul(HUNDRED)
    .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
    .toFixed(4);
}

export function toOkxInstId(pair: string): string | null {
  if (pair.endsWith("USDT") && pair.length > 4) return `${pair.slice(0, -4)}-USDT`;
  if (pair.endsWith("TRY") && pair.length > 3) return `${pair.slice(0, -3)}-TRY`;
  if (pair.endsWith("EUR") && pair.length > 3) return `${pair.slice(0, -3)}-EUR`;
  if (pair.endsWith("USD") && pair.length > 3) return `${pair.slice(0, -3)}-USD`;
  return null;
}

export function isNearlyEqual(a: Decimal, b: Decimal): boolean {
  return a.minus(b).abs().lte(Decimal.max(a.abs(), b.abs()).mul("0.00001"));
}

export function resolveExchangeTimezone(yahooSymbol: string, meta: YahooChartMeta): string {
  const upper = yahooSymbol.trim().toUpperCase();
  if (upper.endsWith(".IS") || upper === "^XU100" || upper === "^XU030") return "Europe/Istanbul";
  if (typeof meta.exchangeTimezoneName === "string" && meta.exchangeTimezoneName.includes("/")) {
    return meta.exchangeTimezoneName;
  }
  if (typeof meta.timezone === "string" && meta.timezone.includes("/")) return meta.timezone;
  return "America/New_York";
}

export function formatDayInTimezone(tsSec: number, timeZone: string): string | null {
  if (!Number.isFinite(tsSec) || tsSec <= 0 || tsSec > MAX_VALID_EPOCH_SEC) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(tsSec * 1000));
    const bag = new Map(parts.map((p) => [p.type, p.value]));
    const y = bag.get("year");
    const m = bag.get("month");
    const d = bag.get("day");
    return y && m && d ? `${y}-${m}-${d}` : null;
  } catch {
    return null;
  }
}

export function groupDailyCloses(
  timestamps: readonly unknown[],
  rawCloses: readonly unknown[],
  timeZone: string,
  todayLocalDay: string | null,
): Array<{ day: string; close: Decimal }> {
  const byDay = new Map<string, Decimal>();
  const len = Math.min(timestamps.length, rawCloses.length);
  for (let i = 0; i < len; i += 1) {
    const ts = toValidEpochSec(timestamps[i]);
    const close = toPositiveDecimal(rawCloses[i]);
    if (ts === null || !close) continue;
    const day = formatDayInTimezone(ts, timeZone);
    if (!day || (todayLocalDay && day > todayLocalDay)) continue;
    byDay.set(day, close);
  }
  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, close]) => ({ day, close }));
}

export function latestValidDayFromTimestamps(
  timestamps: readonly unknown[],
  timeZone: string,
  todayLocalDay: string | null,
): string | null {
  let latest: string | null = null;
  for (const rawTs of timestamps) {
    const ts = toValidEpochSec(rawTs);
    if (ts === null) continue;
    const day = formatDayInTimezone(ts, timeZone);
    if (!day || (todayLocalDay && day > todayLocalDay)) continue;
    if (!latest || day > latest) latest = day;
  }
  return latest;
}
