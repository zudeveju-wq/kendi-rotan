import Decimal from "decimal.js";
import { isValidIsoDate } from "./cashflowEngine";
import type { CostLot, CurrencyCode, NumericString, TradeSide } from "./types";
import {
  FX_SCALE,
  MONEY_SCALE,
  QUANTITY_SCALE,
  createPositionBook,
  recordBuy,
  recordSell,
  summarizePosition,
} from "./usdCostEngine";

export interface PortfolioTradeInput {
  id: string;
  side: TradeSide;
  tradeDate: string;
  quantity: NumericString;
  unitPrice: NumericString;
  feeAmount?: NumericString;
  currency: CurrencyCode;
  fxAtTradeDate: NumericString;
  note?: string;
  externalId?: string;
  importFingerprint?: string;
  fileRowNumber?: number;
  updatedAt?: string;
}

export interface PortfolioTradeRecord {
  id: string;
  side: TradeSide;
  tradeDate: string;
  quantity: NumericString;
  unitPrice: NumericString;
  feeAmount: NumericString;
  currency: CurrencyCode;
  fxAtTradeDate: NumericString;
  costTry: NumericString;
  costUsdHistorical: NumericString;
  realizedPnlTry?: NumericString;
  realizedPnlUsd?: NumericString;
  proceedsTry?: NumericString;
  note?: string;
  externalId?: string;
  importFingerprint?: string;
  updatedAt?: string;
}

export interface PortfolioTradeReplayResult {
  assetId: string;
  openQuantity: NumericString;
  openCostTry: NumericString;
  openCostUsdHistorical: NumericString;
  averageCostTry: NumericString;
  averageCostUsdHistorical: NumericString;
  totalRealizedPnlTry: NumericString;
  totalRealizedPnlUsd: NumericString;
  isClosed: boolean;
  lastTradeDate?: string;
  lastUnitPrice?: NumericString;
  lastFxAtTradeDate?: NumericString;
  trades: PortfolioTradeRecord[];
  lots: CostLot[];
}

export interface LegacyHoldingSeedInput {
  id: string;
  quantity: NumericString;
  costTry: NumericString;
  currency: CurrencyCode;
  tradeDate?: string;
  unitPrice?: NumericString;
  fxAtTradeDate?: NumericString;
}

const ZERO = new Decimal(0);

function sanitizeToken(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return cleaned.length > 0 ? cleaned : fallback;
}

function parseStrictDecimal(raw: unknown, label: string, allowZero: boolean): Decimal {
  if (typeof raw !== "string") {
    throw new Error(`${label} metin biçiminde sayı olmalıdır.`);
  }
  const trimmed = raw.trim();
  if (!trimmed || (trimmed.includes(",") && trimmed.includes(".")) || /nan|infinity/i.test(trimmed)) {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  const normalized = trimmed.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  const dec = new Decimal(normalized);
  if (!dec.isFinite() || dec.isNaN()) {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  if (allowZero ? dec.lt(ZERO) : dec.lte(ZERO)) {
    throw new Error(allowZero ? `${label} negatif olamaz.` : `${label} sıfırdan büyük olmalıdır.`);
  }
  return dec;
}

function formatFixed(value: Decimal, scale: number): NumericString {
  const rounded = value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
  return (rounded.isZero() ? ZERO : rounded).toFixed(scale);
}

function formatAverageCost(value: Decimal): NumericString {
  if (value.isZero()) return "0.0000";
  if (value.abs().lt("0.01")) return formatFixed(value, MONEY_SCALE);
  const fixed8 = formatFixed(value, MONEY_SCALE);
  if (fixed8.endsWith("0")) {
    const trimmed = fixed8.replace(/0+$/, "");
    const dotIdx = trimmed.indexOf(".");
    const sigDigits = dotIdx >= 0 ? trimmed.length - dotIdx - 1 : 0;
    return formatFixed(value, Math.max(4, sigDigits));
  }
  return formatFixed(value, 4);
}

function normalizeTradeCurrency(currency: CurrencyCode): "TRY" | "USD" {
  return currency === "TRY" || currency === "USD" ? currency : "TRY";
}

function sortTradesChronologically(trades: ReadonlyArray<PortfolioTradeInput>): PortfolioTradeInput[] {
  return [...trades].sort((left, right) => {
    if (left.tradeDate !== right.tradeDate) return left.tradeDate < right.tradeDate ? -1 : 1;
    const lExt = left.externalId?.trim() ?? "";
    const rExt = right.externalId?.trim() ?? "";
    if (lExt && rExt && lExt !== rExt) return lExt < rExt ? -1 : 1;
    if (typeof left.fileRowNumber === "number" && typeof right.fileRowNumber === "number" && left.fileRowNumber !== right.fileRowNumber) {
      return left.fileRowNumber - right.fileRowNumber;
    }
    if (left.side !== right.side) return left.side === "buy" ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/**
 * Bir varligin tum alim/satim islemlerini kronolojik oynatir:
 * - Alimlarda usdCostEngine.recordBuy ile tarihsel USD/TRY maliyetini muhurler.
 * - Satimlarda usdCostEngine.recordSell(..., "average") ile Agirlikli Ortalama Maliyet (WAC)
 *   ve Gerceklesen Kar/Zarar (TL & USD) hesaplar.
 */
export function replayHoldingTrades(
  assetId: string,
  trades: ReadonlyArray<PortfolioTradeInput>,
): PortfolioTradeReplayResult {
  const safeAssetId = sanitizeToken(assetId, "asset");
  let book = createPositionBook(safeAssetId);
  const sorted = sortTradesChronologically(trades);

  let totalRealizedPnlTry = ZERO;
  let totalRealizedPnlUsd = ZERO;
  const enriched: PortfolioTradeRecord[] = [];
  const seenIds = new Set<string>();

  for (let idx = 0; idx < sorted.length; idx += 1) {
    const raw = sorted[idx];
    const safeId = sanitizeToken(raw.id, `tr-${idx + 1}`);
    if (seenIds.has(safeId)) {
      throw new Error("İşlem kimliği tekrarlı olamaz.");
    }
    seenIds.add(safeId);

    if (!isValidIsoDate(raw.tradeDate)) {
      throw new Error("İşlem tarihi geçerli bir YYYY-MM-DD tarihi olmalıdır.");
    }
    if (raw.side !== "buy" && raw.side !== "sell") {
      throw new Error("İşlem yönü alım veya satım olmalıdır.");
    }

    const qtyDec = parseStrictDecimal(raw.quantity, "Adet", false);
    const priceDec = parseStrictDecimal(raw.unitPrice, "Birim fiyat", false);
    const feeDec = parseStrictDecimal(raw.feeAmount ?? "0", "Komisyon", true);
    const fxDec = parseStrictDecimal(raw.fxAtTradeDate, "USD/TRY kuru", false);
    const currency = normalizeTradeCurrency(raw.currency);

    const qtyStr = formatFixed(qtyDec, QUANTITY_SCALE);
    const priceStr = formatFixed(priceDec, MONEY_SCALE);
    const feeStr = formatFixed(feeDec, MONEY_SCALE);
    const fxStr = formatFixed(fxDec, FX_SCALE);
    const cleanNote = raw.note?.trim() || undefined;
    const cleanExt = raw.externalId?.trim() || undefined;
    const cleanFp = raw.importFingerprint?.trim() || undefined;
    const cleanUpdatedAt = typeof raw.updatedAt === "string" && raw.updatedAt.trim() ? raw.updatedAt.trim() : undefined;
    const metaFields = {
      ...(cleanNote ? { note: cleanNote } : {}),
      ...(cleanExt ? { externalId: cleanExt } : {}),
      ...(cleanFp ? { importFingerprint: cleanFp } : {}),
      ...(cleanUpdatedAt ? { updatedAt: cleanUpdatedAt } : {}),
    };

    if (raw.side === "buy") {
      const bought = recordBuy(book, {
        lotId: safeId, tradeDate: raw.tradeDate, quantity: qtyStr,
        unitPrice: priceStr, feeAmount: feeStr, currency, fxAtTradeDate: fxStr,
      });
      book = bought.book;
      enriched.push({
        id: safeId, side: "buy", tradeDate: raw.tradeDate, quantity: qtyStr,
        unitPrice: priceStr, feeAmount: feeStr, currency, fxAtTradeDate: fxStr,
        costTry: formatFixed(new Decimal(bought.sealed.costTry), 2),
        costUsdHistorical: formatFixed(new Decimal(bought.sealed.costUsdHistorical), 4),
        ...metaFields,
      });
      continue;
    }

    const grossProceeds = qtyDec.mul(priceDec).minus(feeDec);
    if (grossProceeds.isNegative()) {
      throw new Error("Komisyon satış tutarını aşamaz.");
    }

    const sold = recordSell(book, qtyStr, "average");
    book = sold.book;

    const proceedsTryDec = currency === "USD" ? grossProceeds.mul(fxDec) : grossProceeds;
    const proceedsUsdDec = proceedsTryDec.div(fxDec);
    const releasedTryDec = new Decimal(sold.released.costTry);
    const releasedUsdDec = new Decimal(sold.released.costUsdHistorical);
    const realizedTryDec = proceedsTryDec.minus(releasedTryDec);
    const realizedUsdDec = proceedsUsdDec.minus(releasedUsdDec);

    totalRealizedPnlTry = totalRealizedPnlTry.plus(realizedTryDec);
    totalRealizedPnlUsd = totalRealizedPnlUsd.plus(realizedUsdDec);

    enriched.push({
      id: safeId, side: "sell", tradeDate: raw.tradeDate, quantity: qtyStr,
      unitPrice: priceStr, feeAmount: feeStr, currency, fxAtTradeDate: fxStr,
      costTry: formatFixed(releasedTryDec, 2),
      costUsdHistorical: formatFixed(releasedUsdDec, 4),
      proceedsTry: formatFixed(proceedsTryDec, 2),
      realizedPnlTry: formatFixed(realizedTryDec, 2),
      realizedPnlUsd: formatFixed(realizedUsdDec, 4),
      ...metaFields,
    });
  }

  const summary = summarizePosition(book);
  const openQtyDec = new Decimal(summary.quantity);
  const latest = enriched[enriched.length - 1];

  return {
    assetId: safeAssetId,
    openQuantity: formatFixed(openQtyDec, QUANTITY_SCALE),
    openCostTry: formatFixed(new Decimal(summary.costTry), 2),
    openCostUsdHistorical: formatFixed(new Decimal(summary.costUsdHistorical), 4),
    averageCostTry: formatAverageCost(new Decimal(summary.averageCostTry)),
    averageCostUsdHistorical: formatAverageCost(new Decimal(summary.averageCostUsdHistorical)),
    totalRealizedPnlTry: formatFixed(totalRealizedPnlTry, 2),
    totalRealizedPnlUsd: formatFixed(totalRealizedPnlUsd, 4),
    isClosed: openQtyDec.isZero(),
    lastTradeDate: latest?.tradeDate,
    lastUnitPrice: latest?.unitPrice,
    lastFxAtTradeDate: latest?.fxAtTradeDate,
    trades: enriched,
    lots: summary.lots,
  };
}

/**
 * Eski (islem gecmisi olmayan) varlik kaydindan geriye donuk uyumlu acilis alimi uretir.
 */
export function buildOpeningSeedTrade(
  holding: LegacyHoldingSeedInput,
  fallbackUsdTryRate: NumericString,
): PortfolioTradeInput {
  const qtyDec = parseStrictDecimal(String(holding.quantity), "Adet", false);
  const costTryDec = parseStrictDecimal(String(holding.costTry), "Maliyet", false);
  const fxDec = parseStrictDecimal(
    String(holding.fxAtTradeDate ?? fallbackUsdTryRate),
    "USD/TRY kuru",
    false,
  );
  const currency = normalizeTradeCurrency(holding.currency);
  const tradeDate =
    holding.tradeDate && isValidIsoDate(holding.tradeDate) ? holding.tradeDate : "2026-01-15";

  const fromCost =
    currency === "USD" ? costTryDec.div(fxDec).div(qtyDec) : costTryDec.div(qtyDec);
  let unitPriceDec = fromCost;
  if (holding.unitPrice) {
    const given = parseStrictDecimal(String(holding.unitPrice), "Birim fiyat", false);
    const impliedTry = currency === "USD" ? qtyDec.mul(given).mul(fxDec) : qtyDec.mul(given);
    // Son işlem fiyatı veya TL'ye çevrilmiş tutar, mühürlü toplamla uyuşmuyorsa
    // adet × birim × kur ikinci kez uygulanmaz; açık maliyet costTry olarak kalır.
    if (impliedTry.minus(costTryDec).abs().lte("0.05")) {
      unitPriceDec = given;
    }
  }

  return {
    id: `${sanitizeToken(holding.id, "seed")}-opening`,
    side: "buy",
    tradeDate,
    quantity: formatFixed(qtyDec, QUANTITY_SCALE),
    unitPrice: formatFixed(unitPriceDec, MONEY_SCALE),
    feeAmount: "0",
    currency,
    fxAtTradeDate: formatFixed(fxDec, FX_SCALE),
    note: "Açılış pozisyonu",
  };
}

function nearly(left: Decimal, right: Decimal): boolean {
  const tol = Decimal.max(new Decimal("0.05"), right.abs().mul("0.002"));
  return left.minus(right).abs().lte(tol);
}

/** costTry ≈ adet × birim × kur × kur ise bir kur çarpanını geri alır. Defter varsa WAC esas. */
function undoDoubleFxCost(holding: LegacyHoldingSeedInput, fallbackUsdTryRate: string): string | null {
  if (holding.currency !== "USD" || !holding.unitPrice) return null;
  let qty: Decimal, unit: Decimal, fx: Decimal, cost: Decimal;
  try {
    qty = new Decimal(holding.quantity);
    unit = new Decimal(holding.unitPrice);
    fx = new Decimal(holding.fxAtTradeDate ?? fallbackUsdTryRate);
    cost = new Decimal(holding.costTry);
  } catch {
    return null;
  }
  if (![qty, unit, fx, cost].every((d) => d.isFinite() && d.gt(0))) return null;
  const once = qty.mul(unit).mul(fx);
  const twice = once.mul(fx);
  return nearly(cost, twice) && once.gt(0) && !nearly(cost, once)
    ? once.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
    : null;
}

/** Açık pozisyonun net TL maliyetini işlem defterindeki WAC ile hizalar. */
export function reconcileOpenCost<
  T extends LegacyHoldingSeedInput & {
    trades?: ReadonlyArray<PortfolioTradeInput>;
    costUsdHistorical?: string;
    averageCostTry?: string;
    averageCostUsdHistorical?: string;
  },
>(holding: T, fallbackUsdTryRate: string): T {
  let qty: Decimal;
  try {
    qty = new Decimal(holding.quantity);
  } catch {
    return holding;
  }
  if (!qty.isFinite() || qty.lte(0)) return holding;
  if (holding.trades && holding.trades.length > 0) {
    try {
      const replay = replayHoldingTrades(holding.id, holding.trades);
      return {
        ...holding,
        quantity: replay.openQuantity,
        costTry: replay.openCostTry,
        costUsdHistorical: replay.openCostUsdHistorical,
        averageCostTry: replay.averageCostTry,
        averageCostUsdHistorical: replay.averageCostUsdHistorical,
      };
    } catch {
      // Bozuk defterde mühürlü toplam korunur
    }
  }
  const undone = undoDoubleFxCost(holding, fallbackUsdTryRate);
  return undone && undone !== holding.costTry ? { ...holding, costTry: undone } : holding;
}

/** Yeni islemin mevcut pozisyona etkisini (maliyet muhuru / WAC / gerceklesen K-Z) onizler. */
export function previewTradeImpact(
  assetId: string,
  existingTrades: ReadonlyArray<PortfolioTradeInput>,
  candidate: PortfolioTradeInput,
): { replay: PortfolioTradeReplayResult; appliedTrade: PortfolioTradeRecord } {
  const replay = replayHoldingTrades(assetId, [...existingTrades, candidate]);
  const safeId = sanitizeToken(candidate.id, "preview");
  const appliedTrade =
    replay.trades.find((item) => item.id === safeId) ?? replay.trades[replay.trades.length - 1];
  return { replay, appliedTrade };
}
