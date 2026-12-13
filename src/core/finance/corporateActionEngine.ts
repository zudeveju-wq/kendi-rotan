import Decimal from "decimal.js";
import { isValidIsoDate } from "./cashflowEngine";
import { cleanCorporateActionNote, sanitizeCorporateActions } from "./corporateActionSanitizer";
import {
  CORPORATE_ACTION_MAX_PER_HOLDING,
  type CorporateActionApplyResult,
  type CorporateActionHoldingLike,
  type CorporateActionInput,
  type CorporateActionKind,
  type CorporateActionPreview,
  type CorporateActionRecord,
} from "./corporateActionTypes";
import { replayHoldingTrades, type PortfolioTradeInput } from "./portfolioTradeEngine";
import { FX_SCALE, MONEY_SCALE, QUANTITY_SCALE } from "./usdCostEngine";

export { sanitizeCorporateActions };

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const VALID_KINDS = new Set<CorporateActionKind>(["bonus", "split", "rights"]);

function parseDecimalStr(raw: unknown, label: string, allowZero = false): Decimal {
  if (typeof raw !== "string") throw new Error(`${label} metin biçiminde sayı olmalıdır.`);
  const trimmed = raw.trim();
  if (!trimmed || (trimmed.includes(",") && trimmed.includes(".")) || /nan|infinity/i.test(trimmed)) {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  const normalized = trimmed.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  const dec = new Decimal(normalized);
  if (!dec.isFinite() || dec.isNaN()) throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  if (allowZero ? dec.lt(ZERO) : dec.lte(ZERO)) {
    throw new Error(allowZero ? `${label} negatif olamaz.` : `${label} sıfırdan büyük olmalıdır.`);
  }
  return dec;
}

function fmt(value: Decimal, scale: number): string {
  const rounded = value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
  return (rounded.isZero() ? ZERO : rounded).toFixed(scale);
}

function trimDec(value: Decimal, maxScale = 8): string {
  const fixed = fmt(value, maxScale);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") || "0" : fixed;
}

function isPositiveDecStr(raw: unknown): raw is string {
  try {
    return typeof raw === "string" && parseDecimalStr(raw, "Alan", false).gt(ZERO);
  } catch {
    return false;
  }
}

interface NormalizedRatios {
  ratioNumerator: Decimal;
  ratioDenominator: Decimal;
  multiplier: Decimal;
  ratePct?: Decimal;
}

function normalizeRatios(input: CorporateActionInput): NormalizedRatios {
  if (!VALID_KINDS.has(input.kind)) throw new Error("Geçersiz kurumsal işlem türü.");
  if (!isValidIsoDate(input.effectiveDate)) throw new Error("Bölünme tarihi YYYY-MM-DD biçiminde olmalıdır.");

  if (input.kind === "bonus") {
    const rate = parseDecimalStr(input.ratePct, "Bedelsiz oranı (%)", false);
    const num = HUNDRED.plus(rate);
    return { ratioNumerator: num, ratioDenominator: HUNDRED, multiplier: ONE.plus(rate.div(HUNDRED)), ratePct: rate };
  }
  if (input.kind === "rights") {
    const rate = parseDecimalStr(input.ratePct, "Bedelli oranı (%)", false);
    return { ratioNumerator: rate, ratioDenominator: HUNDRED, multiplier: rate.div(HUNDRED), ratePct: rate };
  }
  const num = parseDecimalStr(input.ratioNumerator, "Yeni adet oranı", false);
  const den = parseDecimalStr(input.ratioDenominator, "Eski adet oranı", false);
  return { ratioNumerator: num, ratioDenominator: den, multiplier: num.div(den) };
}

function isDuplicateAction(
  existing: readonly CorporateActionRecord[] | undefined,
  kind: CorporateActionKind,
  effectiveDate: string,
  ratioNumerator: Decimal,
  ratioDenominator: Decimal,
): boolean {
  if (!existing || existing.length === 0) return false;
  return existing.some((item) => {
    if (item.kind !== kind || item.effectiveDate !== effectiveDate) return false;
    try {
      return new Decimal(item.ratioNumerator).eq(ratioNumerator) && new Decimal(item.ratioDenominator).eq(ratioDenominator);
    } catch {
      return false;
    }
  });
}

function computeEligibleQuantity(holding: CorporateActionHoldingLike, effectiveDate: string): Decimal {
  if (Array.isArray(holding.trades) && holding.trades.length > 0) {
    let net = ZERO;
    for (const trade of holding.trades) {
      if (trade.tradeDate <= effectiveDate) {
        const qty = new Decimal(trade.quantity);
        net = trade.side === "buy" ? net.plus(qty) : net.minus(qty);
      }
    }
    return net.isNegative() ? ZERO : net;
  }
  return new Decimal(holding.quantity);
}

function derivePreAverageCostNative(holding: CorporateActionHoldingLike): Decimal {
  const qty = new Decimal(holding.quantity);
  if (qty.lte(ZERO)) return ZERO;
  if (holding.currency === "USD") {
    if (holding.averageCostUsdHistorical && isPositiveDecStr(holding.averageCostUsdHistorical)) {
      return new Decimal(holding.averageCostUsdHistorical);
    }
    if (holding.costUsdHistorical && isPositiveDecStr(holding.costUsdHistorical)) {
      return new Decimal(holding.costUsdHistorical).div(qty);
    }
  }
  if (holding.averageCostTry && isPositiveDecStr(holding.averageCostTry)) {
    return new Decimal(holding.averageCostTry);
  }
  return new Decimal(holding.costTry).div(qty);
}

function resolveFx(input: CorporateActionInput, holding: CorporateActionHoldingLike, fallback?: string): Decimal {
  const candidate = input.usdTryRate?.trim() || holding.fxAtTradeDate?.trim() || fallback?.trim();
  if (!candidate) return ONE;
  return parseDecimalStr(candidate, "USD/TRY kuru", false);
}

/**
 * State değiştirmeden kurumsal işlemin (bedelsiz / bölünme / bedelli) pozisyona etkisini önizler.
 */
export function previewCorporateAction(
  holding: CorporateActionHoldingLike,
  input: CorporateActionInput,
  fallbackUsdTryRate?: string,
): CorporateActionPreview {
  const { ratioNumerator, ratioDenominator, multiplier } = normalizeRatios(input);
  const preQty = new Decimal(holding.quantity);
  if (preQty.lte(ZERO)) throw new Error("Kapanmış veya sıfır adetli varlığa kurumsal işlem uygulanamaz.");

  const eligibleQty = computeEligibleQuantity(holding, input.effectiveDate);
  const preAvg = derivePreAverageCostNative(holding);
  const isDuplicateWarning = isDuplicateAction(
    holding.corporateActions,
    input.kind,
    input.effectiveDate,
    ratioNumerator,
    ratioDenominator,
  );

  if (input.kind === "rights") {
    if (eligibleQty.lte(ZERO)) {
      throw new Error("Bölünme tarihinde hak eden lot bulunamadı.");
    }
    const addedShares = eligibleQty.mul(multiplier).toDecimalPlaces(QUANTITY_SCALE, Decimal.ROUND_HALF_UP);
    if (addedShares.lte(ZERO)) throw new Error("Eklenecek bedelli lot sayısı sıfırdan büyük olmalıdır.");
    const subPrice = parseDecimalStr(input.subscriptionPrice?.trim() || "1.00", "Rüçhan kullanım fiyatı", true);
    const fee = parseDecimalStr(input.commission?.trim() || "0", "Komisyon", true);
    const fx = resolveFx(input, holding, fallbackUsdTryRate);
    const addedCostNative = addedShares.mul(subPrice).plus(fee);
    const addedCostTry = holding.currency === "USD" ? addedCostNative.mul(fx) : addedCostNative;
    const postQty = preQty.plus(addedShares);
    const postAvg = preQty.mul(preAvg).plus(addedCostNative).div(postQty);
    return {
      kind: input.kind,
      effectiveDate: input.effectiveDate,
      preQuantity: fmt(preQty, QUANTITY_SCALE),
      postQuantity: fmt(postQty, QUANTITY_SCALE),
      preAverageCost: fmt(preAvg, 4),
      postAverageCost: fmt(postAvg, 4),
      addedShares: fmt(addedShares, QUANTITY_SCALE),
      addedCostNative: fmt(addedCostNative, 2),
      addedCostTry: fmt(addedCostTry, 2),
      effectiveMultiplier: trimDec(multiplier, 8),
      ratioNumerator: trimDec(ratioNumerator, 8),
      ratioDenominator: trimDec(ratioDenominator, 8),
      eligibleQuantity: fmt(eligibleQty, QUANTITY_SCALE),
      isDuplicateWarning,
    };
  }

  // bonus / split: yalnızca effectiveDate ve öncesindeki işlemler ölçeklenir
  const postQty = preQty.minus(eligibleQty).plus(eligibleQty.mul(multiplier));
  if (postQty.lte(ZERO)) throw new Error("İşlem sonrası adet sıfırdan büyük olmalıdır.");
  const addedShares = postQty.minus(preQty);
  const postAvg = preQty.mul(preAvg).div(postQty);

  return {
    kind: input.kind,
    effectiveDate: input.effectiveDate,
    preQuantity: fmt(preQty, QUANTITY_SCALE),
    postQuantity: fmt(postQty, QUANTITY_SCALE),
    preAverageCost: fmt(preAvg, 4),
    postAverageCost: fmt(postAvg, 4),
    addedShares: fmt(addedShares, QUANTITY_SCALE),
    addedCostNative: "0.00",
    addedCostTry: "0.00",
    effectiveMultiplier: trimDec(multiplier, 8),
    ratioNumerator: trimDec(ratioNumerator, 8),
    ratioDenominator: trimDec(ratioDenominator, 8),
    eligibleQuantity: fmt(eligibleQty, QUANTITY_SCALE),
    isDuplicateWarning,
  };
}

/**
 * Kurumsal işlemi (bedelsiz / bölünme / bedelli) saf Decimal matematiği ile varlığa uygular.
 */
export function applyCorporateAction<T extends CorporateActionHoldingLike>(
  holding: T,
  input: CorporateActionInput,
  options: { actionId: string; nowIso: string; fallbackUsdTryRate?: string },
): CorporateActionApplyResult<T> {
  const { ratioNumerator, ratioDenominator, multiplier, ratePct } = normalizeRatios(input);
  const preview = previewCorporateAction(holding, input, options.fallbackUsdTryRate);
  const safeActionId = options.actionId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48) || "ca";
  const note = cleanCorporateActionNote(input.note);
  const hasTrades = Array.isArray(holding.trades) && holding.trades.length > 0;
  const subPriceDec = input.kind === "rights"
    ? parseDecimalStr(input.subscriptionPrice?.trim() || "1.00", "Rüçhan kullanım fiyatı", true)
    : undefined;
  const feeDec = input.kind === "rights"
    ? parseDecimalStr(input.commission?.trim() || "0", "Komisyon", true)
    : undefined;
  const fxDec = input.kind === "rights" ? resolveFx(input, holding, options.fallbackUsdTryRate) : undefined;

  let nextHolding: T;
  if (input.kind === "rights") {
    const addedShares = new Decimal(preview.addedShares);
    const addedCostTry = new Decimal(preview.addedCostTry);
    const addedCostUsd = fxDec && fxDec.gt(ZERO) ? addedCostTry.div(fxDec) : ZERO;
    const nextMarketVal = fmt(new Decimal(holding.marketValueTry).plus(addedCostTry), 2);
    const tradeNote = note ?? `Bedelli sermaye artırımı (%${trimDec(ratePct ?? ZERO, 4)})`;

    if (hasTrades && holding.trades && subPriceDec && subPriceDec.gt(ZERO)) {
      const buyTrade: PortfolioTradeInput = {
        id: `corp-rights-${safeActionId}`,
        side: "buy",
        tradeDate: input.effectiveDate,
        quantity: fmt(addedShares, QUANTITY_SCALE),
        unitPrice: fmt(subPriceDec, MONEY_SCALE),
        feeAmount: fmt(feeDec ?? ZERO, MONEY_SCALE),
        currency: holding.currency,
        fxAtTradeDate: fmt(fxDec ?? ONE, FX_SCALE),
        note: tradeNote,
        updatedAt: options.nowIso,
      };
      const replay = replayHoldingTrades(holding.id, [...holding.trades, buyTrade]);
      nextHolding = {
        ...holding,
        quantity: replay.openQuantity,
        costTry: replay.openCostTry,
        costUsdHistorical: replay.openCostUsdHistorical,
        averageCostTry: replay.averageCostTry,
        averageCostUsdHistorical: replay.averageCostUsdHistorical,
        realizedPnlTry: replay.totalRealizedPnlTry,
        realizedPnlUsd: replay.totalRealizedPnlUsd,
        marketValueTry: nextMarketVal,
        tradeDate: replay.lastTradeDate ?? holding.tradeDate,
        unitPrice: replay.lastUnitPrice ?? holding.unitPrice,
        fxAtTradeDate: replay.lastFxAtTradeDate ?? holding.fxAtTradeDate,
        trades: replay.trades,
        updatedAt: options.nowIso,
      };
    } else {
      const nextQty = new Decimal(holding.quantity).plus(addedShares);
      const nextCostTry = new Decimal(holding.costTry).plus(addedCostTry);
      const prevUsd = holding.costUsdHistorical ? new Decimal(holding.costUsdHistorical) : ZERO;
      const nextCostUsd = prevUsd.plus(addedCostUsd);
      nextHolding = {
        ...holding,
        quantity: fmt(nextQty, QUANTITY_SCALE),
        costTry: fmt(nextCostTry, 2),
        costUsdHistorical: fmt(nextCostUsd, 4),
        averageCostTry: fmt(nextCostTry.div(nextQty), 4),
        averageCostUsdHistorical: nextCostUsd.gt(ZERO) ? fmt(nextCostUsd.div(nextQty), 4) : holding.averageCostUsdHistorical,
        marketValueTry: nextMarketVal,
        updatedAt: options.nowIso,
      };
    }
  } else {
    // bonus / split: toplam maliyet değişmezliği
    const nextUnitPrice = holding.unitPrice && isPositiveDecStr(holding.unitPrice)
      ? fmt(new Decimal(holding.unitPrice).div(multiplier), MONEY_SCALE)
      : holding.unitPrice;

    if (hasTrades && holding.trades) {
      const scaledTrades: PortfolioTradeInput[] = holding.trades.map((trade) => {
        if (trade.tradeDate > input.effectiveDate) return trade;
        return {
          ...trade,
          quantity: fmt(new Decimal(trade.quantity).mul(multiplier), QUANTITY_SCALE),
          unitPrice: fmt(new Decimal(trade.unitPrice).div(multiplier), MONEY_SCALE),
          updatedAt: options.nowIso,
        };
      });
      const replay = replayHoldingTrades(holding.id, scaledTrades);
      nextHolding = {
        ...holding,
        quantity: replay.openQuantity,
        costTry: replay.openCostTry,
        costUsdHistorical: replay.openCostUsdHistorical,
        averageCostTry: replay.averageCostTry,
        averageCostUsdHistorical: replay.averageCostUsdHistorical,
        realizedPnlTry: replay.totalRealizedPnlTry,
        realizedPnlUsd: replay.totalRealizedPnlUsd,
        unitPrice: nextUnitPrice,
        trades: replay.trades,
        updatedAt: options.nowIso,
      };
    } else {
      const nextQty = new Decimal(holding.quantity).mul(multiplier);
      const preservedCostTry = new Decimal(holding.costTry);
      const preservedCostUsd = holding.costUsdHistorical ? new Decimal(holding.costUsdHistorical) : undefined;
      nextHolding = {
        ...holding,
        quantity: fmt(nextQty, QUANTITY_SCALE),
        costTry: holding.costTry,
        ...(preservedCostUsd ? { costUsdHistorical: holding.costUsdHistorical } : {}),
        averageCostTry: fmt(preservedCostTry.div(nextQty), 4),
        ...(preservedCostUsd ? { averageCostUsdHistorical: fmt(preservedCostUsd.div(nextQty), 4) } : {}),
        unitPrice: nextUnitPrice,
        updatedAt: options.nowIso,
      };
    }
  }

  const action: CorporateActionRecord = {
    id: safeActionId,
    kind: input.kind,
    effectiveDate: input.effectiveDate,
    ratioNumerator: trimDec(ratioNumerator, 8),
    ratioDenominator: trimDec(ratioDenominator, 8),
    ...(ratePct ? { ratePct: trimDec(ratePct, 4) } : {}),
    ...(subPriceDec !== undefined ? { subscriptionPrice: fmt(subPriceDec, MONEY_SCALE) } : {}),
    ...(feeDec !== undefined && feeDec.gt(ZERO) ? { commission: fmt(feeDec, MONEY_SCALE) } : {}),
    ...(fxDec !== undefined ? { usdTryRate: fmt(fxDec, FX_SCALE) } : {}),
    preQuantity: preview.preQuantity,
    postQuantity: preview.postQuantity,
    ...(note ? { note } : {}),
    appliedAt: options.nowIso,
  };

  const prevActions = sanitizeCorporateActions(holding.corporateActions) ?? [];
  const nextActions = [...prevActions, action].slice(-CORPORATE_ACTION_MAX_PER_HOLDING);

  return {
    holding: { ...nextHolding, corporateActions: nextActions },
    action,
    preview,
  };
}
