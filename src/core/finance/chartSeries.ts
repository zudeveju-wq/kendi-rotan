import Decimal from "decimal.js";
import type { MonthlyCashflowSummary } from "./cashflowEngine";
import { generateFireTimeline, type FireProjectionInput } from "./fireEngine";
import type { NumericString } from "./types";

const ZERO = new Decimal(0);

export interface RawSeriesPoint {
  label?: string | null;
  value?: Decimal.Value | null;
  secondaryValue?: Decimal.Value | null;
}

export interface ChartPoint {
  label: string;
  value: NumericString;
  secondaryValue?: NumericString;
}

export interface PreparedChartSeries {
  points: ChartPoint[];
  isEmpty: boolean;
  isSinglePoint: boolean;
  minValue: NumericString;
  maxValue: NumericString;
  latestValue: NumericString | null;
  droppedInvalidCount: number;
}

export interface PortfolioSnapshotInput {
  date: string;
  marketValueTry: Decimal.Value | null | undefined;
  costTry?: Decimal.Value | null | undefined;
}

export interface SvgCoordinate {
  x: number;
  y: number;
  label: string;
  value: NumericString;
}

export interface SvgLineGeometry {
  polylinePoints: string;
  coordinates: SvgCoordinate[];
  isEmpty: boolean;
  isSinglePoint: boolean;
}

function tryParseFiniteDecimal(raw: Decimal.Value | null | undefined): Decimal | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === "string" && raw.trim() === "") {
    return null;
  }
  if (typeof raw === "number" && !Number.isFinite(raw)) {
    return null;
  }
  try {
    const dec = new Decimal(raw);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

/**
 * Ham grafik noktalarini temizler; NaN, eksik veya gecersiz degerleri guvenli sekilde eler.
 * Bos seri veya tek nokta durumlarinda asla cokmez.
 */
export function sanitizeSeriesPoints(
  rawPoints: ReadonlyArray<RawSeriesPoint> | null | undefined,
): PreparedChartSeries {
  if (!rawPoints || rawPoints.length === 0) {
    return {
      points: [],
      isEmpty: true,
      isSinglePoint: false,
      minValue: "0.00",
      maxValue: "0.00",
      latestValue: null,
      droppedInvalidCount: 0,
    };
  }

  const validPoints: ChartPoint[] = [];
  let droppedInvalidCount = 0;
  let minDec: Decimal | null = null;
  let maxDec: Decimal | null = null;

  for (const raw of rawPoints) {
    const label = typeof raw?.label === "string" ? raw.label.trim() : "";
    const primary = tryParseFiniteDecimal(raw?.value);

    if (label.length === 0 || primary === null) {
      droppedInvalidCount += 1;
      continue;
    }

    const secondary = tryParseFiniteDecimal(raw?.secondaryValue);
    const primaryRounded = primary.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    if (minDec === null || primaryRounded.lt(minDec)) {
      minDec = primaryRounded;
    }
    if (maxDec === null || primaryRounded.gt(maxDec)) {
      maxDec = primaryRounded;
    }

    validPoints.push({
      label,
      value: primaryRounded.toFixed(2),
      ...(secondary !== null
        ? { secondaryValue: secondary.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2) }
        : {}),
    });
  }

  if (validPoints.length === 0 || minDec === null || maxDec === null) {
    return {
      points: [],
      isEmpty: true,
      isSinglePoint: false,
      minValue: "0.00",
      maxValue: "0.00",
      latestValue: null,
      droppedInvalidCount,
    };
  }

  return {
    points: validPoints,
    isEmpty: false,
    isSinglePoint: validPoints.length === 1,
    minValue: minDec.toFixed(2),
    maxValue: maxDec.toFixed(2),
    latestValue: validPoints[validPoints.length - 1]?.value ?? null,
    droppedInvalidCount,
  };
}

/**
 * Portfoy degerleme anlik goruntulerinden grafik serisi uretir.
 */
export function buildPortfolioSeries(
  snapshots: ReadonlyArray<PortfolioSnapshotInput> | null | undefined,
): PreparedChartSeries {
  if (!snapshots) {
    return sanitizeSeriesPoints([]);
  }
  return sanitizeSeriesPoints(
    snapshots.map((item) => ({
      label: item.date,
      value: item.marketValueTry,
      secondaryValue: item.costTry ?? null,
    })),
  );
}

/**
 * FIRE projeksiyon zaman serisini grafik serisine donusturur.
 */
export function buildFireProgressSeries(
  input: FireProjectionInput,
  yearsHorizon?: number,
): PreparedChartSeries {
  const timeline = generateFireTimeline(input, yearsHorizon);
  return sanitizeSeriesPoints(
    timeline.map((point) => ({
      label: point.yearLabel,
      value: point.portfolioValue,
      secondaryValue: point.fireTarget,
    })),
  );
}

/**
 * Aylik gelir-gider ozetlerinden nakit akisi karsilastirma serisi uretir.
 */
export function buildCashflowComparisonSeries(
  monthlySummaries: ReadonlyArray<MonthlyCashflowSummary> | null | undefined,
): PreparedChartSeries {
  if (!monthlySummaries) {
    return sanitizeSeriesPoints([]);
  }
  return sanitizeSeriesPoints(
    monthlySummaries.map((item) => ({
      label: item.period,
      value: item.totalIncome,
      secondaryValue: item.totalExpense,
    })),
  );
}

/**
 * Hazirlanan seriden SVG cizgi grafik koordinatlarini hesaplar.
 * Bos seri, tek nokta ve sabit (duz) seri durumlarinda sifira bolme yapmaz.
 */
export function computeSvgLineGeometry(
  series: PreparedChartSeries,
  width = 480,
  height = 180,
  padding = 16,
): SvgLineGeometry {
  if (series.isEmpty || series.points.length === 0) {
    return {
      polylinePoints: "",
      coordinates: [],
      isEmpty: true,
      isSinglePoint: false,
    };
  }

  const usableWidth = Math.max(1, width - padding * 2);
  const usableHeight = Math.max(1, height - padding * 2);

  if (series.points.length === 1) {
    const only = series.points[0]!;
    const cx = Number(new Decimal(padding).plus(new Decimal(usableWidth).div(2)).toFixed(2));
    const cy = Number(new Decimal(padding).plus(new Decimal(usableHeight).div(2)).toFixed(2));
    return {
      polylinePoints: `${cx},${cy}`,
      coordinates: [{ x: cx, y: cy, label: only.label, value: only.value }],
      isEmpty: false,
      isSinglePoint: true,
    };
  }

  const minDec = new Decimal(series.minValue);
  const maxDec = new Decimal(series.maxValue);
  const range = maxDec.minus(minDec);
  const lastIndex = new Decimal(series.points.length - 1);

  const coordinates: SvgCoordinate[] = series.points.map((point, index) => {
    const xDec = new Decimal(padding).plus(
      new Decimal(usableWidth).mul(index).div(lastIndex),
    );
    const yRatio = range.eq(ZERO)
      ? new Decimal("0.5")
      : new Decimal(point.value).minus(minDec).div(range);
    const yDec = new Decimal(padding).plus(
      new Decimal(usableHeight).mul(new Decimal(1).minus(yRatio)),
    );

    return {
      x: Number(xDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      y: Number(yDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)),
      label: point.label,
      value: point.value,
    };
  });

  return {
    polylinePoints: coordinates.map((c) => `${c.x},${c.y}`).join(" "),
    coordinates,
    isEmpty: false,
    isSinglePoint: false,
  };
}
