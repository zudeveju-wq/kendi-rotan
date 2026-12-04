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

function normalizeTradeCurrency(currency: CurrencyCode): "TRY" | "USD" {
  if (currency === "TRY" || currency === "USD") {
    return currency;
  }
  return "TRY";
}

function sortTradesChronologically(trades: ReadonlyArray<PortfolioTradeInput>): PortfolioTradeInput[] {
  return [...trades].sort((left, right) => {
    if (left.tradeDate !== right.tradeDate) {
      return left.tradeDate < right.tradeDate ? -1 : 1;
    }
    if (left.side !== right.side) {
      return left.side === "buy" ? -1 : 1;
    }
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

    if (raw.side === "buy") {
      const bought = recordBuy(book, {
        lotId: safeId,
        tradeDate: raw.tradeDate,
        quantity: qtyStr,
        unitPrice: priceStr,
        feeAmount: feeStr,
        currency,
        fxAtTradeDate: fxStr,
      });
      book = bought.book;
      enriched.push({
        id: safeId,
        side: "buy",
        tradeDate: raw.tradeDate,
        quantity: qtyStr,
        unitPrice: priceStr,
        feeAmount: feeStr,
        currency,
        fxAtTradeDate: fxStr,
        costTry: formatFixed(new Decimal(bought.sealed.costTry), 2),
        costUsdHistorical: formatFixed(new Decimal(bought.sealed.costUsdHistorical), 4),
        ...(cleanNote ? { note: cleanNote } : {}),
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
      id: safeId,
      side: "sell",
      tradeDate: raw.tradeDate,
      quantity: qtyStr,
      unitPrice: priceStr,
      feeAmount: feeStr,
      currency,
      fxAtTradeDate: fxStr,
      costTry: formatFixed(releasedTryDec, 2),
      costUsdHistorical: formatFixed(releasedUsdDec, 4),
      proceedsTry: formatFixed(proceedsTryDec, 2),
      realizedPnlTry: formatFixed(realizedTryDec, 2),
      realizedPnlUsd: formatFixed(realizedUsdDec, 4),
      ...(cleanNote ? { note: cleanNote } : {}),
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
    averageCostTry: formatFixed(new Decimal(summary.averageCostTry), 4),
    averageCostUsdHistorical: formatFixed(new Decimal(summary.averageCostUsdHistorical), 4),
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

  let unitPriceDec: Decimal;
  if (holding.unitPrice) {
    unitPriceDec = parseStrictDecimal(String(holding.unitPrice), "Birim fiyat", false);
  } else {
    unitPriceDec = currency === "USD" ? costTryDec.div(fxDec).div(qtyDec) : costTryDec.div(qtyDec);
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

/**
 * Yeni islemin mevcut pozisyona etkisini (maliyet muhuru / WAC / gerceklesen K-Z) onizler.
 */
export function previewTradeImpact(
  assetId: string,
  existingTrades: ReadonlyArray<PortfolioTradeInput>,
  candidate: PortfolioTradeInput,
): {
  replay: PortfolioTradeReplayResult;
  appliedTrade: PortfolioTradeRecord;
} {
  const replay = replayHoldingTrades(assetId, [...existingTrades, candidate]);
  const safeId = sanitizeToken(candidate.id, "preview");
  const appliedTrade =
    replay.trades.find((item) => item.id === safeId) ?? replay.trades[replay.trades.length - 1];
  return { replay, appliedTrade };
}
