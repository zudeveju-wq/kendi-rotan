import Decimal from "decimal.js";
import { ASSET_CLASSES, type AssetClass, type AssetSubType } from "./assetClasses";
import { mapAssetClassToLookupMarket, normalizeMatchSymbol } from "./marketValuation";
import type { CurrencyCode, NumericString } from "./types";

export type DailyDisplayCurrency = "TRY" | "USD";

export interface DailyChangeMapLike {
  byMarketSymbol: ReadonlyMap<string, string>;
  bySymbol: ReadonlyMap<string, string>;
  usdTryChangePct?: string | null;
}

export interface DailyPerformanceHoldingInput {
  id?: string;
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency?: CurrencyCode;
  quantity?: Decimal.Value;
  marketValueTry: Decimal.Value;
}

export interface DailyPerformanceOptions {
  displayCurrency?: DailyDisplayCurrency;
  usdTryRate?: Decimal.Value | null;
  usdTryChangePct?: Decimal.Value | null;
}

export interface EffectiveDailyRateResult {
  effectiveRate: Decimal;
  effectivePct: Decimal;
  fxApplied: boolean;
  fxFallbackUsed: boolean;
}

export interface HoldingDailyPerformance {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  currency: DailyDisplayCurrency;
  currentValue: NumericString;
  previousValue: NumericString;
  dailyDelta: NumericString;
  dailyChangePct: NumericString;
  rawChangePct: NumericString;
  fxApplied: boolean;
  fxFallbackUsed: boolean;
}

export interface GroupDailyPerformance {
  assetClass: AssetClass;
  currency: DailyDisplayCurrency;
  currentValue: NumericString;
  previousValue: NumericString;
  dailyDelta: NumericString;
  dailyChangePct: NumericString;
  coveredCount: number;
  fxFallbackUsed: boolean;
}

export interface PortfolioDailyPerformanceSummary {
  currency: DailyDisplayCurrency;
  currentValue: NumericString;
  previousValue: NumericString;
  dailyDelta: NumericString;
  dailyChangePct: NumericString;
  coveredCount: number;
  ignoredCount: number;
  fxFallbackUsed: boolean;
  usdTryChangePct: NumericString | null;
}

export interface PortfolioDailyPerformanceReport {
  currency: DailyDisplayCurrency;
  summary: PortfolioDailyPerformanceSummary | null;
  byHoldingId: ReadonlyMap<string, HoldingDailyPerformance>;
  byAssetClass: ReadonlyMap<AssetClass, GroupDailyPerformance>;
  holdings: HoldingDailyPerformance[];
  groups: GroupDailyPerformance[];
  fxFallbackUsed: boolean;
  ignoredCount: number;
}

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const MIN_VALID_PCT = new Decimal(-100);

function parseFiniteDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  if (raw instanceof Decimal) return raw.isFinite() ? raw : null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    try {
      const dec = new Decimal(raw);
      return dec.isFinite() ? dec : null;
    } catch {
      return null;
    }
  }
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  try {
    const dec = new Decimal(cleaned);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

function parsePositiveDecimal(raw: unknown): Decimal | null {
  const dec = parseFiniteDecimal(raw);
  return dec && dec.gt(ZERO) ? dec : null;
}

function parseValidChangePct(raw: unknown): Decimal | null {
  const dec = parseFiniteDecimal(raw);
  return dec && dec.gt(MIN_VALID_PCT) ? dec : null;
}

/** Varligin piyasa gunluk % kaynaginin baz para birimini (TRY veya USD) cozer. */
export function resolveAssetNativeDailyCurrency(
  holding: Pick<DailyPerformanceHoldingInput, "symbol" | "assetClass" | "subType" | "currency">,
): DailyDisplayCurrency {
  if (holding.assetClass === "US_EQUITY" || holding.assetClass === "EUROBOND") return "USD";
  if (holding.assetClass === "CRYPTO") {
    const matchSym = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
    return matchSym.endsWith("TRY") ? "TRY" : "USD";
  }
  return "TRY";
}

/** Index icinden USD/TRY gunluk degisim yuzdesini guvenli sekilde cozer. */
export function extractUsdTryChangePct(
  index: DailyChangeMapLike | null | undefined,
  explicitOverride?: Decimal.Value | null,
): Decimal | null {
  const fromOverride = parseValidChangePct(explicitOverride);
  if (fromOverride) return fromOverride;
  if (!index) return null;
  const candidates: unknown[] = [
    index.usdTryChangePct,
    index.byMarketSymbol.get("FX::USD"),
    index.byMarketSymbol.get("FX::USDTRY=X"),
    index.byMarketSymbol.get("FX::USDTRY"),
    index.bySymbol.get("USDTRY=X"),
    index.bySymbol.get("USDTRY"),
    index.bySymbol.get("USD"),
  ];
  for (const candidate of candidates) {
    const parsed = parseValidChangePct(candidate);
    if (parsed) return parsed;
  }
  return null;
}

/**
 * TL ve USD gorunumleri icin kesin bilesik kur etkisiyle efektif gunluk orani hesaplar:
 * - TRY + USD varlik: (1 + r_usd) * (1 + r_usdtry) - 1
 * - USD + USD varlik: r_usd (saf USD %)
 * - USD + TRY varlik: (1 + r_try) / (1 + r_usdtry) - 1
 */
export function calculateEffectiveDailyRate(
  rawChangePct: Decimal.Value,
  nativeCurrency: DailyDisplayCurrency,
  displayCurrency: DailyDisplayCurrency,
  usdTryChangePct?: Decimal.Value | null,
): EffectiveDailyRateResult | null {
  const rawPctDec = parseValidChangePct(rawChangePct);
  if (!rawPctDec) return null;
  const rRaw = rawPctDec.div(HUNDRED);

  if (nativeCurrency === displayCurrency) {
    if (ONE.plus(rRaw).lte(ZERO)) return null;
    return { effectiveRate: rRaw, effectivePct: rawPctDec, fxApplied: false, fxFallbackUsed: false };
  }

  const fxPctDec = parseValidChangePct(usdTryChangePct);
  const fxFallbackUsed = fxPctDec === null;
  const rFx = fxPctDec ? fxPctDec.div(HUNDRED) : ZERO;
  const onePlusFx = ONE.plus(rFx);
  if (onePlusFx.lte(ZERO)) return null;

  const effectiveRate =
    displayCurrency === "TRY"
      ? ONE.plus(rRaw).mul(onePlusFx).minus(ONE)
      : ONE.plus(rRaw).div(onePlusFx).minus(ONE);

  if (!effectiveRate.isFinite() || ONE.plus(effectiveRate).lte(ZERO)) return null;
  return {
    effectiveRate,
    effectivePct: effectiveRate.mul(HUNDRED),
    fxApplied: !fxFallbackUsed,
    fxFallbackUsed,
  };
}

function lookupRawChangePct(holding: DailyPerformanceHoldingInput, index: DailyChangeMapLike): Decimal | null {
  if (holding.assetClass === "TL_CASH") return null;
  const lookupMarket = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
  const matchSymbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
  const rawUpper = holding.symbol.trim().toUpperCase();
  const raw =
    (lookupMarket && matchSymbol ? index.byMarketSymbol.get(`${lookupMarket}::${matchSymbol}`) : undefined) ??
    (lookupMarket && rawUpper ? index.byMarketSymbol.get(`${lookupMarket}::${rawUpper}`) : undefined) ??
    (matchSymbol ? index.bySymbol.get(matchSymbol) : undefined) ??
    (rawUpper ? index.bySymbol.get(rawUpper) : undefined);
  return parseValidChangePct(raw);
}

/**
 * Portfoydeki tum varliklar, kategori basliklari ve ozet karti icin tek ortak
 * `decimal.js` gunluk performans raporunu uretir.
 * Garanti: `summary.dailyDelta === sum(groups.dailyDelta) === sum(holdings.dailyDelta)`.
 */
export function calculatePortfolioDailyPerformance(
  holdings: ReadonlyArray<DailyPerformanceHoldingInput>,
  index: DailyChangeMapLike,
  options: DailyPerformanceOptions = {},
): PortfolioDailyPerformanceReport {
  const displayCurrency: DailyDisplayCurrency = options.displayCurrency ?? "TRY";
  const usdTryRateDec = displayCurrency === "USD" ? parsePositiveDecimal(options.usdTryRate) : null;
  const usdTryPctDec = extractUsdTryChangePct(index, options.usdTryChangePct);

  const byHoldingId = new Map<string, HoldingDailyPerformance>();
  const computedHoldings: HoldingDailyPerformance[] = [];
  const groupAcc = new Map<
    AssetClass,
    { current: Decimal; prev: Decimal; delta: Decimal; count: number; fxFallback: boolean }
  >();

  let ignoredCount = 0;
  let anyFxFallback = false;

  if (displayCurrency === "USD" && !usdTryRateDec) {
    return {
      currency: displayCurrency,
      summary: null,
      byHoldingId,
      byAssetClass: new Map(),
      holdings: [],
      groups: [],
      fxFallbackUsed: true,
      ignoredCount: holdings.length,
    };
  }

  for (let i = 0; i < holdings.length; i += 1) {
    const holding = holdings[i]!;
    if (holding.quantity !== undefined) {
      const qty = parseFiniteDecimal(holding.quantity);
      if (!qty || qty.lte(ZERO)) continue;
    }

    const valueTryDec = parsePositiveDecimal(holding.marketValueTry);
    const rawPctDec = lookupRawChangePct(holding, index);
    if (!valueTryDec || !rawPctDec) {
      if (holding.assetClass !== "TL_CASH") ignoredCount += 1;
      continue;
    }

    const rateInfo = calculateEffectiveDailyRate(
      rawPctDec,
      resolveAssetNativeDailyCurrency(holding),
      displayCurrency,
      usdTryPctDec,
    );
    if (!rateInfo) {
      ignoredCount += 1;
      continue;
    }

    const currentExact =
      displayCurrency === "USD" && usdTryRateDec ? valueTryDec.div(usdTryRateDec) : valueTryDec;
    const prevExact = currentExact.div(ONE.plus(rateInfo.effectiveRate));
    if (!currentExact.isFinite() || !prevExact.isFinite() || prevExact.lte(ZERO)) {
      ignoredCount += 1;
      continue;
    }

    const currentRounded = currentExact.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const deltaRounded = currentExact.minus(prevExact).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const prevConsistent = currentRounded.minus(deltaRounded);
    if (prevConsistent.lte(ZERO)) {
      ignoredCount += 1;
      continue;
    }

    if (rateInfo.fxFallbackUsed) anyFxFallback = true;
    const holdingId = holding.id ?? `${holding.assetClass}:${holding.symbol}:${i}`;
    const entry: HoldingDailyPerformance = {
      id: holdingId,
      symbol: holding.symbol,
      assetClass: holding.assetClass,
      currency: displayCurrency,
      currentValue: currentRounded.toFixed(2),
      previousValue: prevConsistent.toFixed(2),
      dailyDelta: deltaRounded.toFixed(2),
      dailyChangePct: rateInfo.effectivePct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      rawChangePct: rawPctDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      fxApplied: rateInfo.fxApplied,
      fxFallbackUsed: rateInfo.fxFallbackUsed,
    };

    byHoldingId.set(holdingId, entry);
    computedHoldings.push(entry);

    const bucket = groupAcc.get(holding.assetClass) ?? {
      current: ZERO,
      prev: ZERO,
      delta: ZERO,
      count: 0,
      fxFallback: false,
    };
    bucket.current = bucket.current.plus(currentRounded);
    bucket.prev = bucket.prev.plus(prevConsistent);
    bucket.delta = bucket.delta.plus(deltaRounded);
    bucket.count += 1;
    bucket.fxFallback = bucket.fxFallback || rateInfo.fxFallbackUsed;
    groupAcc.set(holding.assetClass, bucket);
  }

  const byAssetClass = new Map<AssetClass, GroupDailyPerformance>();
  const groups: GroupDailyPerformance[] = [];
  let totalCurrent = ZERO;
  let totalPrev = ZERO;
  let totalDelta = ZERO;
  let totalCovered = 0;

  for (const assetClass of ASSET_CLASSES) {
    const acc = groupAcc.get(assetClass);
    if (!acc || acc.count === 0 || acc.prev.lte(ZERO)) continue;
    const groupEntry: GroupDailyPerformance = {
      assetClass,
      currency: displayCurrency,
      currentValue: acc.current.toFixed(2),
      previousValue: acc.prev.toFixed(2),
      dailyDelta: acc.delta.toFixed(2),
      dailyChangePct: acc.delta.div(acc.prev).mul(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      coveredCount: acc.count,
      fxFallbackUsed: acc.fxFallback,
    };
    byAssetClass.set(assetClass, groupEntry);
    groups.push(groupEntry);
    totalCurrent = totalCurrent.plus(acc.current);
    totalPrev = totalPrev.plus(acc.prev);
    totalDelta = totalDelta.plus(acc.delta);
    totalCovered += acc.count;
  }

  const summary: PortfolioDailyPerformanceSummary | null =
    totalCovered > 0 && totalPrev.gt(ZERO)
      ? {
          currency: displayCurrency,
          currentValue: totalCurrent.toFixed(2),
          previousValue: totalPrev.toFixed(2),
          dailyDelta: totalDelta.toFixed(2),
          dailyChangePct: totalDelta.div(totalPrev).mul(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
          coveredCount: totalCovered,
          ignoredCount,
          fxFallbackUsed: anyFxFallback,
          usdTryChangePct: usdTryPctDec ? usdTryPctDec.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4) : null,
        }
      : null;

  return {
    currency: displayCurrency,
    summary,
    byHoldingId,
    byAssetClass,
    holdings: computedHoldings,
    groups,
    fxFallbackUsed: anyFxFallback,
    ignoredCount,
  };
}
