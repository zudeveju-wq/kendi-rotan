import Decimal from "decimal.js";
import type { DecimalInput } from "./index";

export type ChartTimeframe = "1G" | "1H" | "1A" | "1Y" | "TÜMÜ";
export type ChartViewMode = "area" | "line" | "candlestick";

export const CHART_TIMEFRAMES: readonly ChartTimeframe[] = ["1G", "1H", "1A", "1Y", "TÜMÜ"];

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

/**
 * Portfoyun mevcut degeri ve toplam maliyetinden deterministik tarihsel OHLC/deger serisi uretir.
 * Son nokta her zaman guncel portfoy degerine esitlenir.
 */
export function buildPortfolioValueHistory(
  currentPortfolioTry: DecimalInput,
  totalCostTry: DecimalInput,
  timeframe: ChartTimeframe,
  anchorIsoDate = "2026-12-04",
): OhlcPoint[] {
  const endDec = new Decimal(currentPortfolioTry);
  const costDec = new Decimal(totalCostTry);
  if (!endDec.isFinite() || endDec.lte(0)) {
    return [];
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
    const closeDec = i === count - 1
      ? endDec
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

  const nextPrice = Number(liveDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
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
