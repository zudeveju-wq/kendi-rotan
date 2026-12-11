import Decimal from "decimal.js";
import type { MacroCpiPoint } from "./cpiFallbackSeries";
import type { CurrencyCode, NumericString } from "./types";

export type InflationMode = "TRY" | "USD";

export interface PurchasingPowerTradeInput {
  side: "buy" | "sell";
  tradeDate: string;
  costTry?: string;
  costUsdHistorical?: string;
  fxAtTradeDate?: string;
}

export interface PurchasingPowerHoldingInput {
  id: string;
  quantity: string;
  marketValueTry: string;
  costTry: string;
  tradeDate?: string;
  purchaseDate?: string;
  fxAtTradeDate?: string;
  historicalUsdTryRate?: string;
  costUsdHistorical?: string;
  trades?: ReadonlyArray<PurchasingPowerTradeInput>;
}

export interface TimeWeightedPurchasingPowerInput {
  holdings: ReadonlyArray<PurchasingPowerHoldingInput>;
  mode: InflationMode;
  cpiSeries: ReadonlyArray<MacroCpiPoint>;
  currentUsdTryRate: string;
  asOfPeriodYm?: string;
}

export interface TimeWeightedPurchasingPowerResult {
  mode: InflationMode;
  currency: Extract<CurrencyCode, "TRY" | "USD">;
  hasData: boolean;
  nominalCost: NumericString;
  inflationAdjustedCost: NumericString;
  currentValue: NumericString;
  marketGrowthAmount: NumericString;
  ownContributionSharePct: NumericString;
  marketGrowthSharePct: NumericString;
  realGapAmount: NumericString;
  realReturnPct: NumericString;
  cumulativeInflationPct: NumericString;
  beatInflation: boolean;
  earliestPeriodYm: string | null;
  latestPeriodYm: string | null;
  elapsedMonths: number;
  coveredCount: number;
}

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const PERIOD_YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function safePositiveDec(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!text) return null;
  try {
    const dec = new Decimal(text);
    return dec.isFinite() && dec.gt(ZERO) ? dec : null;
  } catch {
    return null;
  }
}

function extractPeriodYm(rawDate?: string): string | null {
  if (!rawDate) return null;
  const ym = rawDate.trim().slice(0, 7);
  return PERIOD_YM_RE.test(ym) ? ym : null;
}

interface NormalizedCpiEntry {
  periodYm: string;
  index: Decimal;
}

function normalizeCpiSeries(series: ReadonlyArray<MacroCpiPoint>): NormalizedCpiEntry[] {
  const byYm = new Map<string, Decimal>();
  for (const pt of series) {
    const ym = extractPeriodYm(pt.periodYm);
    const idx = safePositiveDec(pt.indexValue);
    if (!ym || !idx) continue;
    byYm.set(ym, idx);
  }
  return Array.from(byYm.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([periodYm, index]) => ({ periodYm, index }));
}

/**
 * Hedef ay (YYYY-MM) icin CPI endeksini bulur; eksik ay varsa en yakin onceki gecerli aya duser.
 * Hedef ay serinin baslangicindan bile eskiyse serinin ilk gecerli ayini dondurur.
 */
export function findCpiEntryAtOrBefore(
  sortedSeries: ReadonlyArray<NormalizedCpiEntry>,
  targetYm: string | null,
): NormalizedCpiEntry | null {
  if (sortedSeries.length === 0) return null;
  if (!targetYm) return sortedSeries[sortedSeries.length - 1]!;

  let best: NormalizedCpiEntry | null = null;
  for (const entry of sortedSeries) {
    if (entry.periodYm <= targetYm) best = entry;
    else break;
  }
  return best ?? sortedSeries[0]!;
}

export function diffMonthsBetweenYm(startYm: string, endYm: string): number {
  if (!PERIOD_YM_RE.test(startYm) || !PERIOD_YM_RE.test(endYm)) return 0;
  const startYear = Number(startYm.slice(0, 4));
  const startMonth = Number(startYm.slice(5, 7));
  const endYear = Number(endYm.slice(0, 4));
  const endMonth = Number(endYm.slice(5, 7));
  return Math.max(0, (endYear - startYear) * 12 + (endMonth - startMonth));
}

export function formatElapsedMonthsTr(months: number): string {
  if (months <= 0) return "Bu ay";
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0) return `${rem} ay`;
  if (rem === 0) return `${years} yıl`;
  return `${years} yıl ${rem} ay`;
}

function resolveTradeBaseCost(
  trade: PurchasingPowerTradeInput,
  mode: InflationMode,
  fallbackFx: Decimal,
): Decimal | null {
  if (mode === "TRY") {
    return safePositiveDec(trade.costTry);
  }
  const sealedUsd = safePositiveDec(trade.costUsdHistorical);
  if (sealedUsd) return sealedUsd;
  const tryCost = safePositiveDec(trade.costTry);
  if (!tryCost) return null;
  const fx = safePositiveDec(trade.fxAtTradeDate) ?? fallbackFx;
  return tryCost.div(fx);
}

function resolveHoldingBaseCost(
  holding: PurchasingPowerHoldingInput,
  mode: InflationMode,
  fallbackFx: Decimal,
): Decimal | null {
  if (mode === "TRY") {
    return safePositiveDec(holding.costTry) ?? safePositiveDec(holding.marketValueTry);
  }
  const sealedUsd = safePositiveDec(holding.costUsdHistorical);
  if (sealedUsd) return sealedUsd;
  const tryCost = safePositiveDec(holding.costTry) ?? safePositiveDec(holding.marketValueTry);
  if (!tryCost) return null;
  const fx =
    safePositiveDec(holding.fxAtTradeDate) ??
    safePositiveDec(holding.historicalUsdTryRate) ??
    fallbackFx;
  return tryCost.div(fx);
}

/**
 * Her aktif yatirimin alis tarihinden bugune kadar gecen suredeki kumulatif enflasyon carpanini
 * (latestIndex / entryMonthIndex) decimal.js ile hesaplar.
 */
export function calculateTimeWeightedPurchasingPower(
  input: TimeWeightedPurchasingPowerInput,
): TimeWeightedPurchasingPowerResult {
  const currency: Extract<CurrencyCode, "TRY" | "USD"> = input.mode === "USD" ? "USD" : "TRY";
  const sortedCpi = normalizeCpiSeries(input.cpiSeries);
  const latestEntry = findCpiEntryAtOrBefore(sortedCpi, input.asOfPeriodYm ?? null);
  const currentFx = safePositiveDec(input.currentUsdTryRate) ?? ONE;

  const emptyResult: TimeWeightedPurchasingPowerResult = {
    mode: input.mode,
    currency,
    hasData: false,
    nominalCost: "0.00",
    inflationAdjustedCost: "0.00",
    currentValue: "0.00",
    marketGrowthAmount: "0.00",
    ownContributionSharePct: "0.00",
    marketGrowthSharePct: "0.00",
    realGapAmount: "0.00",
    realReturnPct: "0.00",
    cumulativeInflationPct: "0.00",
    beatInflation: false,
    earliestPeriodYm: null,
    latestPeriodYm: latestEntry?.periodYm ?? null,
    elapsedMonths: 0,
    coveredCount: 0,
  };

  if (!latestEntry || input.holdings.length === 0) {
    return emptyResult;
  }

  let totalNominalCost = ZERO;
  let totalAdjustedCost = ZERO;
  let totalCurrentValue = ZERO;
  let earliestYm: string | null = null;
  let coveredCount = 0;

  for (const holding of input.holdings) {
    const qty = safePositiveDec(holding.quantity);
    const mvTry = safePositiveDec(holding.marketValueTry);
    if (!qty || !mvTry) continue;

    const currentValInMode = input.mode === "USD" ? mvTry.div(currentFx) : mvTry;
    const baseCostInMode = resolveHoldingBaseCost(holding, input.mode, currentFx);
    if (!baseCostInMode) continue;

    totalCurrentValue = totalCurrentValue.plus(currentValInMode);
    totalNominalCost = totalNominalCost.plus(baseCostInMode);
    coveredCount += 1;

    const buySlices: Array<{ ym: string; cost: Decimal }> = [];
    if (holding.trades && holding.trades.length > 0) {
      for (const trade of holding.trades) {
        if (trade.side !== "buy") continue;
        const ym = extractPeriodYm(trade.tradeDate);
        const sliceCost = resolveTradeBaseCost(trade, input.mode, currentFx);
        if (ym && sliceCost) {
          buySlices.push({ ym, cost: sliceCost });
        }
      }
    }

    if (buySlices.length > 0) {
      let totalBuySliceCost = ZERO;
      for (const s of buySlices) totalBuySliceCost = totalBuySliceCost.plus(s.cost);
      const scale = baseCostInMode.div(totalBuySliceCost);

      for (const slice of buySlices) {
        const entry = findCpiEntryAtOrBefore(sortedCpi, slice.ym) ?? latestEntry;
        const multiplier = latestEntry.index.div(entry.index);
        totalAdjustedCost = totalAdjustedCost.plus(slice.cost.mul(scale).mul(multiplier));
        if (!earliestYm || entry.periodYm < earliestYm) earliestYm = entry.periodYm;
      }
    } else {
      const ym = extractPeriodYm(holding.tradeDate ?? holding.purchaseDate);
      const entry = ym ? (findCpiEntryAtOrBefore(sortedCpi, ym) ?? latestEntry) : latestEntry;
      const multiplier = latestEntry.index.div(entry.index);
      totalAdjustedCost = totalAdjustedCost.plus(baseCostInMode.mul(multiplier));
      if (!earliestYm || entry.periodYm < earliestYm) earliestYm = entry.periodYm;
    }
  }

  if (coveredCount === 0 || totalAdjustedCost.lte(ZERO) || totalNominalCost.lte(ZERO)) {
    return emptyResult;
  }

  const realGap = totalCurrentValue.minus(totalAdjustedCost);
  const realReturnPct = totalCurrentValue.div(totalAdjustedCost).minus(ONE).mul(HUNDRED);
  const cumulativeInflationPct = totalAdjustedCost.div(totalNominalCost).minus(ONE).mul(HUNDRED);
  const marketGrowth = totalCurrentValue.minus(totalNominalCost);
  const ownSharePct = totalCurrentValue.gt(ZERO)
    ? Decimal.min(HUNDRED, totalNominalCost.div(totalCurrentValue).mul(HUNDRED))
    : ZERO;
  const marketSharePct = totalCurrentValue.gt(ZERO) ? HUNDRED.minus(ownSharePct) : ZERO;
  const elapsedMonths = earliestYm ? diffMonthsBetweenYm(earliestYm, latestEntry.periodYm) : 0;

  return {
    mode: input.mode,
    currency,
    hasData: true,
    nominalCost: totalNominalCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    inflationAdjustedCost: totalAdjustedCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    currentValue: totalCurrentValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    marketGrowthAmount: marketGrowth.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    ownContributionSharePct: ownSharePct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    marketGrowthSharePct: marketSharePct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    realGapAmount: realGap.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    realReturnPct: realReturnPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    cumulativeInflationPct: cumulativeInflationPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    beatInflation: realGap.gt(ZERO),
    earliestPeriodYm: earliestYm,
    latestPeriodYm: latestEntry.periodYm,
    elapsedMonths,
    coveredCount,
  };
}
