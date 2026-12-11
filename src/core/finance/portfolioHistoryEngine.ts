import Decimal from "decimal.js";
import { isBefasStateContributionFund } from "./besStateContribution";
import { isValidIsoDate } from "./cashflowEngine";
import type { ChartTimeframe, OhlcPoint } from "./marketChartData";
import {
  lockedQuoteCurrency,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  type LookupMarketName,
} from "./marketValuation";
import {
  buildOhlcPointsFromSamples,
  clampCurveEntriesToTimeframe,
  clampVestingRatio,
  computePortfolioCurveMetrics,
  findCurvePriceAtOrBefore,
  normalizeCurveHistorySeries,
  safeCurveDecimal,
  trimLeadingZeroCurveEntries,
  type NormalizedCurvePoint,
  type PortfolioCurveMetrics,
  type PortfolioCurveStepSample,
} from "./portfolioCurveMetrics";
import type { AssetClass, AssetSubType } from "./assetClasses";
import type { CurrencyCode } from "./types";

const ZERO = new Decimal(0);
const ONE = new Decimal(1);

export interface HistoricalPortfolioTradeInput {
  side: "buy" | "sell";
  tradeDate: string;
  quantity: string;
}

export interface HistoricalPortfolioHoldingInput {
  id: string;
  symbol: string;
  name?: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
  quantity: string;
  marketValueTry: string;
  costTry: string;
  tradeDate?: string;
  trades?: ReadonlyArray<HistoricalPortfolioTradeInput>;
  isBesStateContribution?: boolean;
}

export interface BuildRealPortfolioHistoryInput {
  holdings: ReadonlyArray<HistoricalPortfolioHoldingInput>;
  priceHistories: Readonly<Record<string, ReadonlyArray<OhlcPoint>>>;
  usdTryHistory?: ReadonlyArray<OhlcPoint>;
  currentUsdTryRate: string;
  currentPortfolioTry: string;
  displayCurrency?: CurrencyCode;
  todayIsoDate: string;
  timeframe?: ChartTimeframe;
  besStateVestingRatio?: string;
}

export interface RealPortfolioHistoryWithMetrics {
  points: OhlcPoint[];
  metrics: PortfolioCurveMetrics;
}

interface PreparedHolding {
  holding: HistoricalPortfolioHoldingInput;
  quoteCurrency: CurrencyCode;
  series: NormalizedCurvePoint[];
  unitFallbackTry: Decimal;
  vestingMultiplier: Decimal;
}

export function portfolioHistoryAssetKey(market: LookupMarketName, symbol: string): string {
  return `${market}:${symbol.trim().toUpperCase()}`;
}

export function resolveHoldingHistoryTarget(holding: {
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
}): { market: LookupMarketName; symbol: string; key: string; quoteCurrency: CurrencyCode } | null {
  const market = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
  if (!market) return null;
  const symbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
  if (!symbol) return null;
  return {
    market,
    symbol,
    key: portfolioHistoryAssetKey(market, symbol),
    quoteCurrency: lockedQuoteCurrency(market),
  };
}

/**
 * Belirli bir tarihte (isoDate) varligin acik adedini islem defterine veya alis tarihine gore hesaplar.
 */
export function computeHoldingQuantityAtDate(
  holding: Pick<HistoricalPortfolioHoldingInput, "quantity" | "tradeDate" | "trades">,
  isoDate: string,
): Decimal {
  if (holding.trades && holding.trades.length > 0) {
    const sortedTrades = [...holding.trades]
      .filter((t) => isValidIsoDate(t.tradeDate))
      .sort((a, b) => {
        if (a.tradeDate !== b.tradeDate) return a.tradeDate < b.tradeDate ? -1 : 1;
        if (a.side !== b.side) return a.side === "buy" ? -1 : 1;
        return 0;
      });
    let qty = ZERO;
    for (const trade of sortedTrades) {
      if (trade.tradeDate > isoDate) break;
      const tradeQty = safeCurveDecimal(trade.quantity);
      if (!tradeQty || tradeQty.lte(0)) continue;
      qty = trade.side === "buy" ? qty.plus(tradeQty) : Decimal.max(ZERO, qty.minus(tradeQty));
    }
    return qty;
  }

  const currentQty = safeCurveDecimal(holding.quantity);
  if (!currentQty || currentQty.lte(0)) return ZERO;
  if (holding.tradeDate && isValidIsoDate(holding.tradeDate) && isoDate < holding.tradeDate) return ZERO;
  return currentQty;
}

function fallbackUnitValueTry(holding: HistoricalPortfolioHoldingInput): Decimal {
  const qty = safeCurveDecimal(holding.quantity);
  const marketVal = safeCurveDecimal(holding.marketValueTry);
  const costVal = safeCurveDecimal(holding.costTry);
  if (qty && qty.gt(0)) {
    if (marketVal && marketVal.gt(0)) return marketVal.div(qty);
    if (costVal && costVal.gt(0)) return costVal.div(qty);
  }
  return ZERO;
}

type TimelineSlot = { time: string | number; timeMs: number; isoDate: string };

function axisUsesUnixSeconds(seriesList: ReadonlyArray<ReadonlyArray<NormalizedCurvePoint>>): boolean {
  const secByDay = new Map<string, number>();
  for (const series of seriesList) {
    for (const pt of series) {
      const raw = pt.time;
      if (typeof raw === "number" || (typeof raw === "string" && /^\d+$/.test(raw.trim()))) return true;
      const sec = Math.floor(pt.timeMs / 1000);
      const prev = secByDay.get(pt.isoDate);
      if (prev !== undefined && prev !== sec) return true;
      secByDay.set(pt.isoDate, sec);
    }
  }
  return false;
}

function rememberSlot(map: Map<string | number, TimelineSlot>, slot: TimelineSlot): void {
  const prev = map.get(slot.time);
  if (!prev || slot.timeMs >= prev.timeMs) map.set(slot.time, slot);
}

function buildTimeline(
  holdingSeriesList: ReadonlyArray<NormalizedCurvePoint[]>,
  todayIsoDate: string,
): TimelineSlot[] {
  const unix = axisUsesUnixSeconds(holdingSeriesList);
  const timelineMap = new Map<string | number, TimelineSlot>();
  for (const series of holdingSeriesList) {
    for (const pt of series) {
      if (unix) {
        rememberSlot(timelineMap, { time: Math.floor(pt.timeMs / 1000), timeMs: pt.timeMs, isoDate: pt.isoDate });
      } else {
        const midnight = Date.parse(`${pt.isoDate}T00:00:00Z`);
        rememberSlot(timelineMap, {
          time: pt.isoDate,
          timeMs: Number.isFinite(midnight) ? midnight : pt.timeMs,
          isoDate: pt.isoDate,
        });
      }
    }
  }

  const strict: TimelineSlot[] = [];
  for (const slot of Array.from(timelineMap.values()).sort((a, b) => a.timeMs - b.timeMs)) {
    const prev = strict[strict.length - 1];
    if (prev && !(slot.timeMs > prev.timeMs && slot.time !== prev.time)) continue;
    strict.push(slot);
  }

  const todayMs = Date.parse(`${todayIsoDate}T00:00:00Z`);
  const safeTodayMs = Number.isFinite(todayMs) ? todayMs : Date.now();
  if (strict.length === 0) {
    if (!unix) return [{ time: todayIsoDate, timeMs: safeTodayMs, isoDate: todayIsoDate }];
    const sec = Math.floor(safeTodayMs / 1000);
    return [{ time: sec, timeMs: sec * 1000, isoDate: todayIsoDate }];
  }

  const last = strict[strict.length - 1]!;
  if (last.isoDate < todayIsoDate) {
    if (unix) {
      const sec = Math.max(Math.floor(safeTodayMs / 1000), Math.floor(last.timeMs / 1000) + 1);
      strict.push({ time: sec, timeMs: sec * 1000, isoDate: todayIsoDate });
    } else {
      strict.push({ time: todayIsoDate, timeMs: Math.max(safeTodayMs, last.timeMs + 1), isoDate: todayIsoDate });
    }
  }
  return strict;
}

function evaluateHoldingTryAtSlot(
  item: PreparedHolding,
  qty: Decimal,
  slot: TimelineSlot,
  fxAtT: Decimal,
  useLiveFallback: boolean,
): Decimal {
  if (qty.lte(ZERO)) return ZERO;
  if (useLiveFallback) {
    if (item.unitFallbackTry.gt(ZERO)) return qty.mul(item.unitFallbackTry).mul(item.vestingMultiplier);
    if (item.series.length > 0) {
      const price = findCurvePriceAtOrBefore(item.series, slot.timeMs, slot.isoDate) ?? item.series[0]!.close;
      const rawTry = item.quoteCurrency === "USD" ? qty.mul(price).mul(fxAtT) : qty.mul(price);
      return rawTry.mul(item.vestingMultiplier);
    }
    return ZERO;
  }

  const histPrice = findCurvePriceAtOrBefore(item.series, slot.timeMs, slot.isoDate);
  if (histPrice !== null) {
    const rawTry = item.quoteCurrency === "USD" ? qty.mul(histPrice).mul(fxAtT) : qty.mul(histPrice);
    return rawTry.mul(item.vestingMultiplier);
  }
  if (item.series.length > 0) {
    const earliest = item.series[0]!.close;
    const rawTry = item.quoteCurrency === "USD" ? qty.mul(earliest).mul(fxAtT) : qty.mul(earliest);
    return rawTry.mul(item.vestingMultiplier);
  }
  return qty.mul(item.unitFallbackTry).mul(item.vestingMultiplier);
}

/**
 * Tarihsel portföy değer serisini ve TWR / Net Akış metriklerini Decimal hassasiyetiyle üretir.
 */
export function buildRealPortfolioHistoryWithMetrics(
  input: BuildRealPortfolioHistoryInput,
): RealPortfolioHistoryWithMetrics {
  const currentTotalTry = safeCurveDecimal(input.currentPortfolioTry);
  const fallbackFx = safeCurveDecimal(input.currentUsdTryRate);
  const safeFallbackFx = fallbackFx && fallbackFx.gt(0) ? fallbackFx : ONE;
  const displayCurrency = input.displayCurrency === "USD" ? "USD" : "TRY";

  if (!currentTotalTry || currentTotalTry.lte(0) || input.holdings.length === 0) {
    return {
      points: [],
      metrics: computePortfolioCurveMetrics([]),
    };
  }

  const stateVestingRatio = clampVestingRatio(input.besStateVestingRatio);
  const normalizedUsdTry = normalizeCurveHistorySeries(input.usdTryHistory);

  const preparedHoldings: PreparedHolding[] = input.holdings.map((holding) => {
    const target = resolveHoldingHistoryTarget(holding);
    const rawSeries = target ? input.priceHistories[target.key] : undefined;
    const isStateFund = isBefasStateContributionFund({
      symbol: holding.symbol,
      name: holding.name ?? holding.symbol,
      assetClass: holding.assetClass,
      subType: holding.subType,
      isBesStateContribution: holding.isBesStateContribution,
    });
    return {
      holding,
      quoteCurrency: target ? target.quoteCurrency : ("TRY" as CurrencyCode),
      series: normalizeCurveHistorySeries(rawSeries),
      unitFallbackTry: fallbackUnitValueTry(holding),
      vestingMultiplier: isStateFund ? stateVestingRatio : ONE,
    };
  });

  const timeline = buildTimeline(
    preparedHoldings.map((item) => item.series),
    input.todayIsoDate,
  );
  const currentDisplayEnd = displayCurrency === "USD" ? currentTotalTry.div(safeFallbackFx) : currentTotalTry;

  const rawSamples: PortfolioCurveStepSample[] = [];
  let prevQtys: Decimal[] | null = null;

  for (let i = 0; i < timeline.length; i += 1) {
    const slot = timeline[i]!;
    const isLast = i === timeline.length - 1;
    const fxAtT = isLast
      ? safeFallbackFx
      : (findCurvePriceAtOrBefore(normalizedUsdTry, slot.timeMs, slot.isoDate) ?? safeFallbackFx);
    const currQtys = preparedHoldings.map((item) => computeHoldingQuantityAtDate(item.holding, slot.isoDate));

    let closeDec: Decimal;
    if (isLast) {
      closeDec = currentDisplayEnd;
    } else {
      let totalTry = ZERO;
      for (let hIdx = 0; hIdx < preparedHoldings.length; hIdx += 1) {
        totalTry = totalTry.plus(evaluateHoldingTryAtSlot(preparedHoldings[hIdx]!, currQtys[hIdx]!, slot, fxAtT, false));
      }
      closeDec = displayCurrency === "USD" ? totalTry.div(fxAtT) : totalTry;
    }

    let hypotheticalPrevQtyValueDec: Decimal | null = null;
    if (prevQtys !== null) {
      const anyQtyChanged = preparedHoldings.some((_, idx) => !prevQtys![idx]!.eq(currQtys[idx]!));
      if (!anyQtyChanged) {
        hypotheticalPrevQtyValueDec = closeDec;
      } else {
        let hypoTry = ZERO;
        for (let hIdx = 0; hIdx < preparedHoldings.length; hIdx += 1) {
          hypoTry = hypoTry.plus(
            evaluateHoldingTryAtSlot(preparedHoldings[hIdx]!, prevQtys[hIdx]!, slot, fxAtT, isLast),
          );
        }
        hypotheticalPrevQtyValueDec = displayCurrency === "USD" ? hypoTry.div(fxAtT) : hypoTry;
      }
    }

    rawSamples.push({ time: slot.time, timeMs: slot.timeMs, isoDate: slot.isoDate, closeDec, hypotheticalPrevQtyValueDec });
    prevQtys = currQtys;
  }

  const activeSamples = trimLeadingZeroCurveEntries(rawSamples);
  const clampedSamples = clampCurveEntriesToTimeframe(activeSamples, input.timeframe, input.todayIsoDate);
  return {
    points: buildOhlcPointsFromSamples(clampedSamples),
    metrics: computePortfolioCurveMetrics(clampedSamples),
  };
}

export const buildRealPortfolioCurveSummary = buildRealPortfolioHistoryWithMetrics;

/**
 * Portfoydeki varliklarin gercek piyasa kapanislari, USD/TRY kur tarihcesi ve islem tarihleri
 * uzerinden Decimal hassasiyetli tarihsel portfoy deger serisi uretir.
 */
export function buildRealPortfolioHistory(input: BuildRealPortfolioHistoryInput): OhlcPoint[] {
  return buildRealPortfolioHistoryWithMetrics(input).points;
}
