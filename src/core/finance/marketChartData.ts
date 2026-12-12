import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import { quoteFractionDigits } from "./privacyMask";

export type ChartTimeframe = "1G" | "1H" | "1A" | "1Y" | "TÜMÜ";
export type ChartViewMode = "area" | "line" | "candlestick";

export const CHART_TIMEFRAMES: readonly ChartTimeframe[] = ["1G", "1H", "1A", "1Y", "TÜMÜ"];

/** Seçili aralığın mum periyodu. 1s = 1 saat, 1h = 1 hafta. */
export const CHART_INTERVAL_LABELS: Record<ChartTimeframe, string> = {
  "1G": "1G · 15dk mum",
  "1H": "1H · 1s mum",
  "1A": "1A · 4s mum",
  "1Y": "1Y · 1g mum",
  "TÜMÜ": "TÜMÜ · 1h mum",
};

/** Dönem yüzdesi: (bitiş − başlangıç) / başlangıç. Loose float kullanmaz. */
export function quotePeriodChangePct(firstClose: DecimalInput, lastClose: DecimalInput): string | null {
  try {
    const first = new Decimal(firstClose);
    const last = new Decimal(lastClose);
    if (!first.isFinite() || !last.isFinite() || !first.gt(0)) {
      return null;
    }
    return last.minus(first).div(first).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  } catch {
    return null;
  }
}

export const CHART_VIEW_MODES: ReadonlyArray<{ id: ChartViewMode; label: string }> = [
  { id: "area", label: "Alan" },
  { id: "line", label: "Çizgi" },
  { id: "candlestick", label: "Mum" },
];

export interface OhlcPoint {
  time: string | number;
  open: number;
  high: number;
  low: number;
  close: number;
  value: number;
}

const TIMEFRAME_DAYS: Record<ChartTimeframe, number> = {
  "1G": 14,
  "1H": 21,
  "1A": 30,
  "1Y": 90,
  "TÜMÜ": 150,
};

const WAVE_FACTORS = [
  "-0.018",
  "0.012",
  "-0.007",
  "0.021",
  "0.009",
  "-0.014",
  "0.016",
  "0.004",
  "-0.011",
  "0.019",
  "0.006",
  "-0.008",
];

function formatIsoDay(baseDateMs: number, offsetDays: number): string {
  const d = new Date(baseDateMs + offsetDays * 86_400_000);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface PortfolioSnapshotSeriesInput {
  month: string;
  netWorth: string;
}

function buildSnapshotHistoryPoints(
  snapshots: ReadonlyArray<PortfolioSnapshotSeriesInput>,
  endDec: Decimal,
  anchorIsoDate: string,
): OhlcPoint[] | null {
  const valid = snapshots
    .map((s) => {
      try {
        const val = new Decimal(s.netWorth);
        if (!val.isFinite() || val.lte(0) || !/^\d{4}-\d{2}/.test(s.month)) {
          return null;
        }
        return { month: s.month.slice(0, 7), val };
      } catch {
        return null;
      }
    })
    .filter((item): item is { month: string; val: Decimal } => item !== null)
    .sort((a, b) => a.month.localeCompare(b.month));

  if (valid.length < 2) {
    return null;
  }

  const points: OhlcPoint[] = [];
  let prevClose = valid[0]!.val;

  for (let i = 0; i < valid.length; i += 1) {
    const item = valid[i]!;
    const isLast = i === valid.length - 1;
    const isAnchorSameMonth = item.month === anchorIsoDate.slice(0, 7);
    const closeDec = isLast && isAnchorSameMonth ? endDec : item.val;
    const openDec = i === 0 ? closeDec : prevClose;
    const highDec = Decimal.max(openDec, closeDec);
    const lowDec = Decimal.min(openDec, closeDec);
    const closeNum = Number(closeDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));

    points.push({
      time: isLast && isAnchorSameMonth ? anchorIsoDate : `${item.month}-01`,
      open: Number(openDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      high: Number(highDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      low: Number(lowDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      close: closeNum,
      value: closeNum,
    });
    prevClose = closeDec;
  }

  const lastMonth = valid[valid.length - 1]!.month;
  if (lastMonth !== anchorIsoDate.slice(0, 7)) {
    const openDec = prevClose;
    const highDec = Decimal.max(openDec, endDec);
    const lowDec = Decimal.min(openDec, endDec);
    const endNum = Number(endDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
    points.push({
      time: anchorIsoDate,
      open: Number(openDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      high: Number(highDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      low: Number(lowDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      close: endNum,
      value: endNum,
    });
  }

  return points;
}

/**
 * Portfoyun mevcut degeri ve toplam maliyetinden deterministik tarihsel OHLC/deger serisi uretir.
 * En az 2 aylik netWorthSnapshots varsa sentetik dalga yerine gercek snapshot noktalarini kullanir.
 * Son nokta her zaman guncel portfoy degerine esitlenir.
 */
export function buildPortfolioValueHistory(
  currentPortfolioTry: DecimalInput,
  totalCostTry: DecimalInput,
  timeframe: ChartTimeframe,
  anchorIsoDate = "2026-12-04",
  snapshots?: ReadonlyArray<PortfolioSnapshotSeriesInput>,
): OhlcPoint[] {
  const endDec = new Decimal(currentPortfolioTry);
  const costDec = new Decimal(totalCostTry);
  if (!endDec.isFinite() || endDec.lte(0)) {
    return [];
  }

  if (snapshots && snapshots.length >= 2) {
    const snapshotPoints = buildSnapshotHistoryPoints(snapshots, endDec, anchorIsoDate);
    if (snapshotPoints) {
      return snapshotPoints;
    }
  }

  const startDec = costDec.isFinite() && costDec.gt(0) ? costDec : endDec.mul("0.88");
  const count = TIMEFRAME_DAYS[timeframe];
  const anchorMs = Date.parse(`${anchorIsoDate}T00:00:00Z`);
  const safeAnchorMs = Number.isFinite(anchorMs) ? anchorMs : Date.UTC(2026, 11, 4);

  const points: OhlcPoint[] = [];
  let prevClose = startDec;

  for (let i = 0; i < count; i += 1) {
    const progress = count === 1 ? new Decimal(1) : new Decimal(i).div(count - 1);
    const linear = startDec.plus(endDec.minus(startDec).mul(progress));
    const wave = i === count - 1 ? new Decimal(0) : new Decimal(WAVE_FACTORS[i % WAVE_FACTORS.length] ?? "0");
    const closeDec = i === count - 1 || i === 0
      ? (i === count - 1 ? endDec : startDec)
      : Decimal.max(new Decimal(1), linear.mul(new Decimal(1).plus(wave)));

    const openDec = i === 0 ? startDec : prevClose;
    const spread = closeDec.mul("0.012");
    const highDec = Decimal.max(openDec, closeDec).plus(spread);
    const lowDec = Decimal.max(new Decimal(1), Decimal.min(openDec, closeDec).minus(spread));

    const closeNum = Number(closeDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
    points.push({
      time: formatIsoDay(safeAnchorMs, -(count - 1 - i)),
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
 * Kripto enstrumani icin deterministik OHLC serisi uretir; canli WebSocket fiyati geldiginde son mumu gunceller.
 */
export function buildCryptoHistory(
  basePriceUsd: DecimalInput,
  timeframe: ChartTimeframe,
  anchorIsoDate = "2026-12-04",
): OhlcPoint[] {
  const baseDec = new Decimal(basePriceUsd);
  if (!baseDec.isFinite() || baseDec.lte(0)) {
    return [];
  }
  const startDec = baseDec.mul("0.91");
  return buildPortfolioValueHistory(baseDec, startDec, timeframe, anchorIsoDate);
}

function seriesPrecisionFor(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 2;
  const abs = Math.abs(value);
  if (abs < 0.0001) return 8;
  if (abs < 0.01) return 6;
  if (abs < 10) return 4;
  return 2;
}

/**
 * Fiyat büyüklüğüne göre eksen hassasiyeti.
 * < 0,0001 → 8, < 0,01 → 6, < 10 → 4, aksi halde 2 hane. 0,00'a yuvarlanmaz.
 */
export function chartSeriesPriceFormat(points: ReadonlyArray<Pick<OhlcPoint, "open" | "high" | "low" | "close" | "value">>): {
  type: "price";
  precision: number;
  minMove: number;
} {
  let precision = 2;
  for (const point of points) {
    for (const value of [point.open, point.high, point.low, point.close, point.value]) {
      if (typeof value !== "number") continue;
      precision = Math.max(precision, seriesPrecisionFor(value));
    }
  }
  return { type: "price", precision, minMove: Number((10 ** -precision).toFixed(precision)) };
}

/**
 * Canli WebSocket tik verisi geldiginde son veri noktasini immutable sekilde gunceller.
 */
export function updateLatestCandle(
  points: ReadonlyArray<OhlcPoint>,
  livePrice: DecimalInput,
): OhlcPoint[] {
  if (points.length === 0) {
    return [];
  }
  let liveDec: Decimal;
  try {
    liveDec = new Decimal(livePrice);
  } catch {
    return [...points];
  }
  if (!liveDec.isFinite() || liveDec.lte(0)) {
    return [...points];
  }

  const scale = quoteFractionDigits(liveDec);
  const nextPrice = Number(liveDec.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale));
  const updated = [...points];
  const last = updated[updated.length - 1]!;
  updated[updated.length - 1] = {
    ...last,
    high: Math.max(last.high, nextPrice),
    low: Math.min(last.low, nextPrice),
    close: nextPrice,
    value: nextPrice,
  };
  return updated;
}
