import Decimal from "decimal.js";
import type { BesNetWorthBreakdown } from "./besStateContribution";
import { isValidIsoDate } from "./cashflowEngine";
import type { ChartTimeframe, OhlcPoint } from "./marketChartData";

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const DAY_MS = 86_400_000;

export interface PortfolioCurveMetrics {
  twrReturnPct: string | null;
  valueChangeAmount: string | null;
  valueChangePct: string | null;
  netCapitalFlow: string;
  hasCapitalFlows: boolean;
}

export interface PortfolioCurveStepSample {
  time: string | number;
  timeMs: number;
  isoDate: string;
  closeDec: Decimal;
  hypotheticalPrevQtyValueDec: Decimal | null;
}

export function safeCurveDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number" && !Number.isFinite(raw)) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  try {
    const dec = new Decimal(raw as Decimal.Value);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

export interface NormalizedCurvePoint {
  time: string | number;
  timeMs: number;
  isoDate: string;
  close: Decimal;
}

export function toIsoDateFromMs(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseCurvePointTime(time: string | number): { timeMs: number; isoDate: string } | null {
  if (typeof time === "number" && Number.isFinite(time) && time > 0) {
    const ms = time > 1e12 ? time : time * 1000;
    return { timeMs: ms, isoDate: toIsoDateFromMs(ms) };
  }
  if (typeof time === "string") {
    const trimmed = time.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        const ms = num > 1e12 ? num : num * 1000;
        return { timeMs: ms, isoDate: toIsoDateFromMs(ms) };
      }
    }
    const isoPrefix = trimmed.slice(0, 10);
    if (isValidIsoDate(isoPrefix)) {
      const ms = trimmed.length === 10 ? Date.parse(`${isoPrefix}T00:00:00Z`) : Date.parse(trimmed);
      if (Number.isFinite(ms)) return { timeMs: ms, isoDate: toIsoDateFromMs(ms) };
    }
  }
  return null;
}

export function normalizeCurveHistorySeries(points: ReadonlyArray<OhlcPoint> | undefined): NormalizedCurvePoint[] {
  if (!points || points.length === 0) return [];
  const byTime = new Map<string | number, NormalizedCurvePoint>();
  for (const pt of points) {
    const parsed = parseCurvePointTime(pt.time);
    const closeDec = safeCurveDecimal(pt.close);
    if (!parsed || !closeDec || closeDec.lte(0)) continue;
    byTime.set(pt.time, { time: pt.time, timeMs: parsed.timeMs, isoDate: parsed.isoDate, close: closeDec });
  }
  return Array.from(byTime.values()).sort((a, b) => a.timeMs - b.timeMs);
}

export function findCurvePriceAtOrBefore(
  series: ReadonlyArray<NormalizedCurvePoint>,
  targetMs: number,
  targetIsoDate: string,
): Decimal | null {
  if (series.length === 0) return null;
  let best: NormalizedCurvePoint | null = null;
  for (let i = 0; i < series.length; i += 1) {
    const pt = series[i]!;
    if (pt.timeMs <= targetMs || pt.isoDate <= targetIsoDate) best = pt;
    else break;
  }
  return best ? best.close : null;
}

/**
 * BES devlet katkısı brüt/hak ediş oranını [0, 1] aralığında Decimal string olarak hesaplar.
 */
export function computeBesStateVestingRatio(
  besBreakdown?: BesNetWorthBreakdown | null,
): string {
  if (!besBreakdown) return "1";
  const gross = safeCurveDecimal(besBreakdown.stateContributionGrossTry);
  if (!gross || gross.lte(ZERO)) return "1";
  const vested = safeCurveDecimal(besBreakdown.vestedStateContributionTry) ?? ZERO;
  const ratio = Decimal.min(ONE, Decimal.max(ZERO, vested.div(gross)));
  return ratio.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
}

export function clampVestingRatio(raw?: string): Decimal {
  const parsed = safeCurveDecimal(raw);
  if (!parsed) return ONE;
  return Decimal.min(ONE, Decimal.max(ZERO, parsed));
}

function subtractIsoDays(isoDate: string, days: number): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  const shifted = new Date(ms - days * DAY_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Portföy toplam değerinin <= 0 olduğu tüm öncü (leading) noktaları ilk aktif (> 0) günden önce kırpar.
 */
export function trimLeadingZeroCurveEntries<T extends { closeDec: Decimal }>(
  entries: ReadonlyArray<T>,
): T[] {
  const firstActiveIdx = entries.findIndex((entry) => entry.closeDec.gt(ZERO));
  if (firstActiveIdx < 0) return [];
  return entries.slice(firstActiveIdx);
}

/**
 * Seçili zaman penceresine göre portföy eğrisi noktalarını kelepçeler (1H ⊆ 1A ⊆ 1Y ⊆ TÜMÜ).
 */
export function clampCurveEntriesToTimeframe<T extends { timeMs: number; isoDate: string }>(
  entries: ReadonlyArray<T>,
  timeframe: ChartTimeframe | undefined,
  todayIsoDate: string,
): T[] {
  if (!timeframe || timeframe === "TÜMÜ" || entries.length === 0) {
    return [...entries];
  }

  if (timeframe === "1G") {
    if (entries.length <= 2) return [...entries];
    const twoDayCutoff = subtractIsoDays(todayIsoDate, 1);
    const inTwoDays = entries.filter((entry) => entry.isoDate >= twoDayCutoff);
    if (inTwoDays.length >= 2) {
      const lastTimeMs = inTwoDays[inTwoDays.length - 1]!.timeMs;
      const in24h = inTwoDays.filter((entry) => entry.timeMs >= lastTimeMs - DAY_MS);
      return in24h.length >= 2 ? in24h : inTwoDays;
    }
    return entries.slice(-2);
  }

  const lookbackDays = timeframe === "1H" ? 7 : timeframe === "1A" ? 30 : 365;
  const cutoffIso = subtractIsoDays(todayIsoDate, lookbackDays);
  const filtered = entries.filter((entry) => entry.isoDate >= cutoffIso);
  return filtered.length > 0 ? filtered : entries.slice(-1);
}

/**
 * Kırpılmış ve pencereye kelepçelenmiş örneklerden OhlcPoint serisi üretir.
 */
export function buildOhlcPointsFromSamples(
  samples: ReadonlyArray<Pick<PortfolioCurveStepSample, "time" | "closeDec">>,
): OhlcPoint[] {
  const points: OhlcPoint[] = [];
  let prevClose: Decimal | null = null;

  for (const sample of samples) {
    const closeDec = sample.closeDec;
    const openDec = prevClose ?? closeDec;
    const highDec = Decimal.max(openDec, closeDec);
    const lowDec = Decimal.min(openDec, closeDec);
    const closeNum = Number(closeDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));

    points.push({
      time: sample.time,
      open: Number(openDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      high: Number(highDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      low: Number(lowDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      close: closeNum,
      value: closeNum,
    });
    prevClose = closeDec;
  }

  return points;
}

/**
 * Zaman Ağırlıklı Getiri (TWR) ile dış nakit/varlık giriş-çıkışlarını birbirinden ayırır.
 */
export function computePortfolioCurveMetrics(
  samples: ReadonlyArray<PortfolioCurveStepSample>,
): PortfolioCurveMetrics {
  if (samples.length < 2) {
    return {
      twrReturnPct: null,
      valueChangeAmount: null,
      valueChangePct: null,
      netCapitalFlow: "0.00",
      hasCapitalFlows: false,
    };
  }

  const startVal = samples[0]!.closeDec;
  const endVal = samples[samples.length - 1]!.closeDec;
  const valueChangeDec = endVal.minus(startVal);
  const valueChangeAmount = valueChangeDec
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);
  const valueChangePct = startVal.gt(ZERO)
    ? valueChangeDec
        .div(startVal)
        .mul(HUNDRED)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2)
    : null;

  let twrFactor = ONE;
  let netFlowDec = ZERO;

  for (let i = 1; i < samples.length; i += 1) {
    const prevVal = samples[i - 1]!.closeDec;
    const currVal = samples[i]!.closeDec;
    const hypoVal = samples[i]!.hypotheticalPrevQtyValueDec ?? currVal;

    netFlowDec = netFlowDec.plus(currVal.minus(hypoVal));
    if (prevVal.gt(ZERO)) {
      const stepReturn = hypoVal.minus(prevVal).div(prevVal);
      twrFactor = twrFactor.mul(ONE.plus(stepReturn));
    }
  }

  const twrReturnPct = startVal.gt(ZERO)
    ? twrFactor
        .minus(ONE)
        .mul(HUNDRED)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2)
    : null;
  const netCapitalFlow = netFlowDec
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);

  const returnDivergence =
    twrReturnPct !== null &&
    valueChangePct !== null &&
    new Decimal(twrReturnPct).minus(valueChangePct).abs().gte("0.05");
  const hasCapitalFlows = netFlowDec.abs().gte(ONE) || returnDivergence;

  return {
    twrReturnPct,
    valueChangeAmount,
    valueChangePct,
    netCapitalFlow,
    hasCapitalFlows,
  };
}
