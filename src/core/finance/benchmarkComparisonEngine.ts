import Decimal from "decimal.js";
import type { OhlcPoint } from "./marketChartData";
import {
  findCurvePriceAtOrBefore,
  normalizeCurveHistorySeries,
  type NormalizedCurvePoint,
} from "./portfolioCurveMetrics";
import {
  sliceSeriesByBenchmarkRange,
  type BenchmarkRange,
} from "./benchmarkRanges";
import type { CurrencyCode, NumericString } from "./types";

export type BenchmarkId = "GOLD" | "USD" | "BIST100" | "SP500" | "BTC";

export interface BenchmarkDefinition {
  id: BenchmarkId;
  label: string;
  symbol: string;
  historySymbol: string;
  historyMarket: "COMMODITY" | "FX" | "BIST" | "US" | "CRYPTO";
  currency: Extract<CurrencyCode, "TRY" | "USD">;
}

export const BENCHMARK_DEFINITIONS: ReadonlyArray<BenchmarkDefinition> = [
  {
    id: "GOLD",
    label: "Gram Altın",
    symbol: "GRAM-ALTIN",
    historySymbol: "GRAM-ALTIN",
    historyMarket: "COMMODITY",
    currency: "TRY",
  },
  {
    id: "USD",
    label: "USD",
    symbol: "USDTRY=X",
    historySymbol: "USD",
    historyMarket: "FX",
    currency: "TRY",
  },
  {
    id: "BIST100",
    label: "BIST 100",
    symbol: "XU100.IS",
    historySymbol: "XU100.IS",
    historyMarket: "BIST",
    currency: "TRY",
  },
  {
    id: "SP500",
    label: "S&P 500",
    symbol: "^GSPC",
    historySymbol: "^GSPC",
    historyMarket: "US",
    currency: "USD",
  },
  {
    id: "BTC",
    label: "BTC",
    symbol: "BTC-USD",
    historySymbol: "BTCUSDT",
    historyMarket: "CRYPTO",
    currency: "USD",
  },
];

export function getBenchmarkDefinition(id: BenchmarkId): BenchmarkDefinition {
  return BENCHMARK_DEFINITIONS.find((item) => item.id === id) ?? BENCHMARK_DEFINITIONS[0]!;
}

export interface BenchmarkNormalizedPoint {
  isoDate: string;
  portfolioPct: NumericString;
  benchmarkPct: NumericString;
}

export interface BenchmarkComparisonInput {
  benchmarkId: BenchmarkId;
  portfolioPoints: ReadonlyArray<OhlcPoint>;
  benchmarkPoints: ReadonlyArray<OhlcPoint>;
  range?: BenchmarkRange;
  anchorIsoDate?: string;
}

export interface BenchmarkComparisonResult {
  benchmarkId: BenchmarkId;
  benchmarkLabel: string;
  benchmarkSymbol: string;
  hasEnoughData: boolean;
  startIsoDate: string | null;
  endIsoDate: string | null;
  portfolioReturnPct: NumericString | null;
  benchmarkReturnPct: NumericString | null;
  /** Dönemdeki ilk hizalı benchmark kapanışı (decimal.js, 2 hane). */
  benchmarkStartPrice: NumericString | null;
  /** Dönemdeki son hizalı benchmark kapanışı (decimal.js, 2 hane). */
  benchmarkEndPrice: NumericString | null;
  alphaPct: NumericString | null;
  outperformed: boolean;
  points: BenchmarkNormalizedPoint[];
}

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const TROY_OUNCE_GRAMS = new Decimal("31.1034768");

/**
 * Ons altin (GC=F USD) ve USD/TRY kapanis serilerinden TL bazli Gram Altin serisi uretir.
 * USD/TRY serisi bossa ons serisini oldugu gibi dondurur.
 */
export function deriveGramGoldTrySeries(
  goldUsdPoints: ReadonlyArray<OhlcPoint>,
  usdTryPoints: ReadonlyArray<OhlcPoint>,
): OhlcPoint[] {
  const goldNorm = normalizeCurveHistorySeries(goldUsdPoints);
  const fxNorm = normalizeCurveHistorySeries(usdTryPoints);
  if (goldNorm.length === 0 || fxNorm.length === 0) {
    return [...goldUsdPoints];
  }
  const derived: OhlcPoint[] = [];
  for (const pt of goldNorm) {
    const fx = findCurvePriceAtOrBefore(fxNorm, pt.timeMs, pt.isoDate) ?? fxNorm[0]!.close;
    const gramTry = pt.close.mul(fx).div(TROY_OUNCE_GRAMS);
    const val = Number(gramTry.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
    derived.push({
      time: pt.isoDate,
      open: val,
      high: val,
      low: val,
      close: val,
      value: val,
    });
  }
  return derived;
}

function collapseDailySeries(series: ReadonlyArray<NormalizedCurvePoint>): NormalizedCurvePoint[] {
  const byDay = new Map<string, NormalizedCurvePoint>();
  for (const pt of series) {
    const prev = byDay.get(pt.isoDate);
    if (!prev || pt.timeMs >= prev.timeMs) {
      byDay.set(pt.isoDate, pt);
    }
  }
  return Array.from(byDay.values()).sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Portfoy deger serisi ile secilen benchmark serisini ayni baslangic gununden %0,00
 * baslayacak sekilde decimal.js ile normalize eder.
 * Hafta sonu/tatil bosluklarinda benchmark fiyati date <= day (forward-fill) ile hizalanir.
 */
export function computeBenchmarkComparison(
  input: BenchmarkComparisonInput,
): BenchmarkComparisonResult {
  const def = getBenchmarkDefinition(input.benchmarkId);
  const fullPortfolioSeries = collapseDailySeries(normalizeCurveHistorySeries(input.portfolioPoints));
  const portfolioSeries = input.range
    ? sliceSeriesByBenchmarkRange(fullPortfolioSeries, input.range, input.anchorIsoDate)
    : fullPortfolioSeries;
  const benchmarkSeries = collapseDailySeries(normalizeCurveHistorySeries(input.benchmarkPoints));

  const empty: BenchmarkComparisonResult = {
    benchmarkId: def.id,
    benchmarkLabel: def.label,
    benchmarkSymbol: def.symbol,
    hasEnoughData: false,
    startIsoDate: null,
    endIsoDate: null,
    portfolioReturnPct: null,
    benchmarkReturnPct: null,
    benchmarkStartPrice: null,
    benchmarkEndPrice: null,
    alphaPct: null,
    outperformed: false,
    points: [],
  };

  if (portfolioSeries.length < 2 || benchmarkSeries.length < 2) {
    return empty;
  }

  const aligned: Array<{ isoDate: string; portfolio: Decimal; benchmark: Decimal }> = [];
  for (const pt of portfolioSeries) {
    const benchPrice = findCurvePriceAtOrBefore(benchmarkSeries, pt.timeMs, pt.isoDate);
    if (benchPrice && benchPrice.gt(ZERO)) {
      aligned.push({ isoDate: pt.isoDate, portfolio: pt.close, benchmark: benchPrice });
    }
  }

  if (aligned.length < 2) {
    return empty;
  }

  const basePortfolio = aligned[0]!.portfolio;
  const baseBenchmark = aligned[0]!.benchmark;
  if (basePortfolio.lte(ZERO) || baseBenchmark.lte(ZERO)) {
    return empty;
  }

  const normalizedPoints: BenchmarkNormalizedPoint[] = aligned.map((row, idx) => {
    if (idx === 0) {
      return { isoDate: row.isoDate, portfolioPct: "0.00", benchmarkPct: "0.00" };
    }
    const pPct = row.portfolio.div(basePortfolio).minus(ONE).mul(HUNDRED);
    const bPct = row.benchmark.div(baseBenchmark).minus(ONE).mul(HUNDRED);
    return {
      isoDate: row.isoDate,
      portfolioPct: pPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      benchmarkPct: bPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    };
  });

  const last = normalizedPoints[normalizedPoints.length - 1]!;
  const lastAligned = aligned[aligned.length - 1]!;
  const alphaDec = new Decimal(last.portfolioPct).minus(last.benchmarkPct);
  const quote = (value: Decimal): NumericString =>
    value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

  return {
    benchmarkId: def.id,
    benchmarkLabel: def.label,
    benchmarkSymbol: def.symbol,
    hasEnoughData: true,
    startIsoDate: normalizedPoints[0]!.isoDate,
    endIsoDate: last.isoDate,
    portfolioReturnPct: last.portfolioPct,
    benchmarkReturnPct: last.benchmarkPct,
    benchmarkStartPrice: quote(baseBenchmark),
    benchmarkEndPrice: quote(lastAligned.benchmark),
    alphaPct: alphaDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    outperformed: alphaDec.gt(ZERO),
    points: normalizedPoints,
  };
}

export interface BenchmarkSvgGeometry {
  portfolioPolyline: string;
  benchmarkPolyline: string;
  zeroY: number;
  minPct: NumericString;
  maxPct: NumericString;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
}

export interface BenchmarkSvgPadding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * %0 bazli ikili benchmark kiyaslama grafigi icin responsive SVG koordinatlarini uretir.
 */
export function computeBenchmarkSvgGeometry(
  points: ReadonlyArray<BenchmarkNormalizedPoint>,
  width = 640,
  height = 200,
  padding: number | BenchmarkSvgPadding = 16,
): BenchmarkSvgGeometry {
  const pad: BenchmarkSvgPadding =
    typeof padding === "number"
      ? { left: padding, right: padding, top: padding, bottom: padding }
      : padding;
  const plotLeft = pad.left;
  const plotRight = Math.max(plotLeft + 1, width - pad.right);
  const plotTop = pad.top;
  const plotBottom = Math.max(plotTop + 1, height - pad.bottom);

  if (points.length === 0) {
    return {
      portfolioPolyline: "",
      benchmarkPolyline: "",
      zeroY: Math.round((plotTop + plotBottom) / 2),
      minPct: "0.00",
      maxPct: "0.00",
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
    };
  }

  let minDec = ZERO;
  let maxDec = ZERO;
  for (const pt of points) {
    const p = new Decimal(pt.portfolioPct);
    const b = new Decimal(pt.benchmarkPct);
    if (p.lt(minDec)) minDec = p;
    if (b.lt(minDec)) minDec = b;
    if (p.gt(maxDec)) maxDec = p;
    if (b.gt(maxDec)) maxDec = b;
  }

  const spanDec = maxDec.minus(minDec);
  const effectiveSpan = spanDec.gt(ZERO) ? spanDec : new Decimal(2);
  const effectiveMin = spanDec.gt(ZERO) ? minDec : minDec.minus(ONE);
  const innerW = Math.max(1, plotRight - plotLeft);
  const innerH = Math.max(1, plotBottom - plotTop);
  const denom = Math.max(1, points.length - 1);

  const toY = (val: Decimal): number => {
    const ratio = val.minus(effectiveMin).div(effectiveSpan);
    const y = new Decimal(plotBottom).minus(ratio.mul(innerH));
    return Number(y.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
  };

  const pCoords: string[] = [];
  const bCoords: string[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const x = Number(
      new Decimal(plotLeft)
        .plus(new Decimal(innerW).mul(i).div(denom))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2),
    );
    pCoords.push(`${x},${toY(new Decimal(points[i]!.portfolioPct))}`);
    bCoords.push(`${x},${toY(new Decimal(points[i]!.benchmarkPct))}`);
  }

  return {
    portfolioPolyline: pCoords.join(" "),
    benchmarkPolyline: bCoords.join(" "),
    zeroY: toY(ZERO),
    minPct: minDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    maxPct: maxDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
  };
}

function formatQuoteTr(raw: string): string {
  const dec = new Decimal(raw);
  const absFixed = dec.abs().toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  const [intPart, frac] = absFixed.split(".");
  const grouped = (intPart ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${dec.isNegative() ? "-" : ""}${grouped},${frac ?? "00"}`;
}

/**
 * Karşılaştırma grafiği ve açıklama paneli için tek ortak gösterge fiyat aralığı biçimlendiricisi.
 */
export function formatBenchmarkPriceRange(
  comparison: BenchmarkComparisonResult,
  masked: boolean,
  privacyMask = "****",
): string | null {
  const start = comparison.benchmarkStartPrice;
  const end = comparison.benchmarkEndPrice;
  if (!start || !end) return null;
  if (masked) return `${privacyMask} → ${privacyMask}`;
  const suffix =
    comparison.benchmarkId === "BIST100"
      ? " puan"
      : getBenchmarkDefinition(comparison.benchmarkId).currency === "TRY"
        ? " TL"
        : "";
  return `${formatQuoteTr(start)} → ${formatQuoteTr(end)}${suffix}`;
}
