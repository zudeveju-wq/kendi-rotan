import Decimal from "decimal.js";
import {
  calculateHistoricalUsdCost,
  isValidIsoDate,
  parseFiniteDecimal,
  sealBuyCost,
  toDecimal,
  type CurrencyCode,
} from "@/core/finance";
import type { HoldingEditPatch, HoldingRecord } from "./recordTypes";
import { normalizeLocaleNumber, parseLocaleDecimal } from "./recordSanitizers";

export interface ResolvedHoldingCost {
  quantity: string;
  unitPrice: string;
  costTry: string;
  costUsdHistorical: string;
  tradeDate: string;
  fxAtTradeDate: string;
}

/** Boş, NaN, sıfır ve negatif parasal/adet girişlerini decimal.js ile reddeder. */
export function assertPositive(raw: string, label: string, scale: number): string {
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new Error(`${label} boş olamaz.`);
  }
  const normalized = normalizeLocaleNumber(raw);
  if (!normalized) {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  let parsed: Decimal;
  try {
    parsed = parseFiniteDecimal(normalized, label);
  } catch {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  if (!parsed.isFinite() || parsed.isNaN() || parsed.lte(0)) {
    throw new Error(`${label} sıfırdan büyük olmalıdır.`);
  }
  const scaled = parsed.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
  if (!scaled.isFinite() || scaled.lte(0)) {
    throw new Error(`${label} sıfırdan büyük olmalıdır.`);
  }
  return scaled.toFixed(scale);
}

export function assertTradeDate(value: string): string {
  if (!isValidIsoDate(value)) {
    throw new Error("Alış tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır.");
  }
  return value;
}

function sameMoney(left: string, right: string): boolean {
  const leftDec = parseLocaleDecimal(left);
  const rightDec = parseLocaleDecimal(right);
  return Boolean(leftDec && rightDec && leftDec.eq(rightDec));
}

export function suggestUnitPrice(
  costTry: string,
  quantity: string,
  currency: CurrencyCode,
  fxAtTradeDate: string,
): string {
  const cost = toDecimal(assertPositive(costTry, "Maliyet", 2));
  const qty = toDecimal(assertPositive(quantity, "Adet", 8));
  const fx = toDecimal(assertPositive(fxAtTradeDate, "USD/TRY kuru", 6));
  const unit = currency === "USD" ? cost.div(fx).div(qty) : cost.div(qty);
  return assertPositive(unit.toFixed(12), "Birim fiyat", 8);
}

/**
 * Adet/birim fiyat değişince sealBuyCost, maliyet veya alış tarihi değişince
 * calculateHistoricalUsdCost ile tarihsel USD/TRY maliyetini yeniden yazar.
 */
export function resolveHoldingCost(
  current: HoldingRecord,
  patch: HoldingEditPatch,
  usdTryRate: string,
): ResolvedHoldingCost {
  const currency = patch.currency ?? current.currency;
  const tradeDate = assertTradeDate(patch.tradeDate ?? current.tradeDate ?? "2026-01-15");
  const oldFx = current.fxAtTradeDate ?? usdTryRate;
  const fxAtTradeDate = assertPositive(String(patch.fxAtTradeDate ?? oldFx), "USD/TRY kuru", 6);
  const quantity = assertPositive(String(patch.quantity ?? current.quantity), "Adet", 8);
  const derivedUnit =
    current.unitPrice ??
    suggestUnitPrice(String(current.costTry), String(current.quantity), current.currency, oldFx);
  const unitPrice = assertPositive(String(patch.unitPrice ?? derivedUnit), "Birim fiyat", 8);
  const explicitCost = assertPositive(String(patch.costTry ?? current.costTry), "Maliyet", 2);

  const qtyChanged =
    patch.quantity !== undefined && !sameMoney(String(patch.quantity), String(current.quantity));
  const unitChanged =
    patch.unitPrice !== undefined && !sameMoney(String(patch.unitPrice), String(derivedUnit));
  const costChanged =
    patch.costTry !== undefined && !sameMoney(String(patch.costTry), String(current.costTry));
  const fxChanged =
    patch.fxAtTradeDate !== undefined && !sameMoney(String(patch.fxAtTradeDate), String(oldFx));
  const driveFromCost = costChanged && !unitChanged;
  const driveFromPrice =
    !driveFromCost &&
    (qtyChanged || unitChanged || (currency === "USD" && fxChanged && !costChanged));

  let costTry = explicitCost;
  let resolvedUnitPrice = unitPrice;
  const hasLedger = Array.isArray(current.trades) && current.trades.length > 0;
  if (driveFromCost) {
    resolvedUnitPrice = suggestUnitPrice(costTry, quantity, currency, fxAtTradeDate);
  } else if (!hasLedger && driveFromPrice && (currency === "TRY" || currency === "USD")) {
    const lotId = current.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || "lot";
    const sealed = sealBuyCost({
      lotId,
      tradeDate,
      quantity,
      unitPrice,
      currency,
      fxAtTradeDate,
      feeAmount: "0",
    });
    const sealedCost = assertPositive(new Decimal(sealed.costTry).toFixed(8), "Maliyet", 2);
    const explicitDec = toDecimal(explicitCost);
    const sealedDec = toDecimal(sealedCost);
    // Mühürlü TL toplam, son fiyat × adet × kur ile uyuşmuyorsa WAC korunur.
    // Aksi halde kur ikinci kez çarpılır veya çok işlemli maliyet şişer.
    if (patch.costTry === undefined || explicitDec.minus(sealedDec).abs().lte("0.05")) {
      costTry = sealedCost;
    }
  }

  return {
    quantity,
    unitPrice: resolvedUnitPrice,
    costTry,
    costUsdHistorical: calculateHistoricalUsdCost(costTry, fxAtTradeDate).toFixed(4),
    tradeDate,
    fxAtTradeDate,
  };
}
