import Decimal from "decimal.js";
import type { AssetClass, AssetSubType } from "./assetClasses";
import { isBesHolding } from "./besStateContribution";
import {
  DEFAULT_PORTFOLIO_ID,
  filterHoldingsByPortfolio,
  type CustomPortfolio,
} from "./customPortfolios";
import type { ChartTimeframe } from "./marketChartData";
import type { NormalizedCurvePoint } from "./portfolioCurveMetrics";

export type BenchmarkRange = "1A" | "3A" | "6A" | "YBB" | "1Y" | "TÜMÜ";

export const BENCHMARK_RANGES: readonly BenchmarkRange[] = [
  "1A",
  "3A",
  "6A",
  "YBB",
  "1Y",
  "TÜMÜ",
];

const DAY_MS = 86_400_000;

/** Benchmark zaman aralığını `/api/market-prices/history` API timeframe parametresine eşler. */
export function mapBenchmarkRangeToHistoryTimeframe(range: BenchmarkRange): ChartTimeframe {
  switch (range) {
    case "1A":
      return "1A";
    case "3A":
    case "6A":
    case "YBB":
    case "1Y":
      return "1Y";
    case "TÜMÜ":
      return "TÜMÜ";
  }
}

/**
 * Günlük normalize edilmiş seriyi seçilen Benchmark aralığına (1A/3A/6A/YBB/1Y/TÜMÜ) göre keser.
 * Saf fonksiyon: Date.now() kullanmaz; serinin son tarihini (veya verilen anchorIsoDate'i) baz alır.
 */
export function sliceSeriesByBenchmarkRange<T extends Pick<NormalizedCurvePoint, "isoDate" | "timeMs">>(
  series: ReadonlyArray<T>,
  range: BenchmarkRange,
  anchorIsoDate?: string,
): T[] {
  if (series.length === 0 || range === "TÜMÜ") {
    return [...series];
  }

  const last = series[series.length - 1]!;
  const effectiveAnchorIso =
    anchorIsoDate && /^\d{4}-\d{2}-\d{2}$/.test(anchorIsoDate) ? anchorIsoDate : last.isoDate;

  if (range === "YBB") {
    const ytdStart = `${effectiveAnchorIso.slice(0, 4)}-01-01`;
    return series.filter((pt) => pt.isoDate >= ytdStart);
  }

  const daysMap: Record<Exclude<BenchmarkRange, "YBB" | "TÜMÜ">, number> = {
    "1A": 30,
    "3A": 90,
    "6A": 180,
    "1Y": 365,
  };
  const anchorMs = Date.parse(`${effectiveAnchorIso}T00:00:00Z`);
  const safeAnchorMs = Number.isFinite(anchorMs) ? anchorMs : last.timeMs;
  const cutoffMs = safeAnchorMs - daysMap[range] * DAY_MS;

  return series.filter((pt) => pt.timeMs >= cutoffMs);
}

export type BenchmarkClassScopeId =
  | "CLASS:BIST"
  | "CLASS:US_EQUITY"
  | "CLASS:CRYPTO"
  | "CLASS:FUND"
  | "CLASS:BES"
  | "CLASS:GOLD_FX";

export type BenchmarkScopeId = "ALL" | BenchmarkClassScopeId | `PORTFOLIO:${string}`;

export interface BenchmarkScopeOption {
  id: BenchmarkScopeId;
  label: string;
  kind: "all" | "class" | "portfolio";
}

export interface BenchmarkScopeHoldingLike {
  symbol: string;
  name?: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  quantity: string;
  marketValueTry: string;
  portfolioId?: string;
  isBesStateContribution?: boolean;
  trades?: ReadonlyArray<unknown>;
}

const ZERO = new Decimal(0);

function isHoldingActiveForScope(h: BenchmarkScopeHoldingLike): boolean {
  try {
    if (new Decimal(h.quantity).gt(ZERO)) return true;
  } catch {
    // ignore
  }
  return Boolean(h.trades && h.trades.length > 0);
}

const CLASS_SCOPE_ORDER: ReadonlyArray<{
  id: BenchmarkClassScopeId;
  label: string;
  matches: (h: BenchmarkScopeHoldingLike) => boolean;
}> = [
  {
    id: "CLASS:BIST",
    label: "BIST",
    matches: (h) => h.assetClass === "BIST",
  },
  {
    id: "CLASS:US_EQUITY",
    label: "ABD",
    matches: (h) => h.assetClass === "US_EQUITY",
  },
  {
    id: "CLASS:CRYPTO",
    label: "Kripto",
    matches: (h) => h.assetClass === "CRYPTO",
  },
  {
    id: "CLASS:FUND",
    label: "Fon",
    matches: (h) => h.assetClass === "FUND" && !isBesHolding(h),
  },
  {
    id: "CLASS:BES",
    label: "BES",
    matches: (h) => isBesHolding(h),
  },
  {
    id: "CLASS:GOLD_FX",
    label: "Altın/Döviz",
    matches: (h) => h.assetClass === "COMMODITY" || h.assetClass === "FX",
  },
];

/**
 * Kullanıcının aktif varlıklarına ve özel portföylerine göre Benchmark kapsam seçeneklerini üretir.
 * Boş varlık sınıflarını kalabalık yapmamak için listeye eklemez.
 */
export function buildBenchmarkScopeOptions(
  holdings: ReadonlyArray<BenchmarkScopeHoldingLike>,
  customPortfolios: ReadonlyArray<CustomPortfolio> = [],
): BenchmarkScopeOption[] {
  const options: BenchmarkScopeOption[] = [{ id: "ALL", label: "Tümü", kind: "all" }];
  const active = holdings.filter(isHoldingActiveForScope);

  for (const spec of CLASS_SCOPE_ORDER) {
    if (active.some(spec.matches)) {
      options.push({ id: spec.id, label: spec.label, kind: "class" });
    }
  }

  const showPortfolios =
    customPortfolios.length > 1 ||
    customPortfolios.some((p) => p.id !== DEFAULT_PORTFOLIO_ID);

  if (showPortfolios) {
    for (const portfolio of customPortfolios) {
      const scoped = filterHoldingsByPortfolio(active, customPortfolios, portfolio.id);
      if (scoped.length > 0) {
        options.push({
          id: `PORTFOLIO:${portfolio.id}`,
          label: portfolio.name,
          kind: "portfolio",
        });
      }
    }
  }

  return options;
}

/** Seçili Benchmark kapsamına (Tümü / Varlık Sınıfı / Özel Portföy) göre varlıkları filtreler. */
export function filterHoldingsByBenchmarkScope<T extends BenchmarkScopeHoldingLike>(
  holdings: ReadonlyArray<T>,
  scopeId: BenchmarkScopeId,
  customPortfolios: ReadonlyArray<CustomPortfolio> = [],
): T[] {
  const active = holdings.filter(isHoldingActiveForScope);
  if (scopeId === "ALL") {
    return active;
  }
  if (scopeId.startsWith("PORTFOLIO:")) {
    const portfolioId = scopeId.slice("PORTFOLIO:".length);
    return filterHoldingsByPortfolio(active, customPortfolios, portfolioId);
  }
  const spec = CLASS_SCOPE_ORDER.find((item) => item.id === scopeId);
  return spec ? active.filter(spec.matches) : active;
}

/** Filtrelenmiş varlıkların güncel TL toplam değerini Decimal ile hesaplar. */
export function sumScopeMarketValueTry(holdings: ReadonlyArray<Pick<BenchmarkScopeHoldingLike, "marketValueTry">>): string {
  let total = ZERO;
  for (const h of holdings) {
    try {
      const dec = new Decimal(h.marketValueTry);
      if (dec.isFinite() && dec.gt(ZERO)) total = total.plus(dec);
    } catch {
      // ignore
    }
  }
  return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
