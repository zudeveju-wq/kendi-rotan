import Decimal from "decimal.js";
import type {
  BuyResult,
  BuySealInput,
  CostLot,
  CostMethod,
  MarketQuote,
  PortfolioPosition,
  PositionBook,
  SellResult,
  Trade,
  TradeResult,
  Valuation,
} from "./types";

export const QUANTITY_SCALE = 8;
export const MONEY_SCALE = 8;
export const FX_SCALE = 6;
export const PERCENT_SCALE = 4;

const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function fail(message: string): never {
  throw new Error(message);
}

function formatScale(value: Decimal, scale: number): string {
  const rounded = value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
  return (rounded.isZero() ? new Decimal(0) : rounded).toFixed(scale);
}

function readDecimal(raw: unknown, label: string): Decimal {
  if (typeof raw !== "string") {
    fail(`${label} NUMERIC string olmalidir.`);
  }
  const trimmed = raw.trim();
  if (trimmed.includes(",") && trimmed.includes(".")) {
    fail(`${label} gecersiz sayisal deger.`);
  }
  const normalized = trimmed.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    fail(`${label} gecersiz sayisal deger.`);
  }
  return new Decimal(normalized);
}

function readPositive(raw: unknown, label: string): Decimal {
  const value = readDecimal(raw, label);
  if (value.lte(0)) {
    fail(`${label} pozitif olmalidir.`);
  }
  return value;
}

function readNonNegative(raw: unknown, label: string): Decimal {
  const value = readDecimal(raw, label);
  if (value.isNegative()) {
    fail(`${label} negatif olamaz.`);
  }
  return value;
}

function assertToken(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    fail(`${label} kisisel veri icermeyen kisa bir kimlik olmalidir.`);
  }
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function assertTradeDate(value: unknown): asserts value is string {
  if (typeof value !== "string") {
    fail("Islem tarihi YYYY-MM-DD olmalidir.");
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    fail("Islem tarihi YYYY-MM-DD olmalidir.");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12) {
    fail("Islem tarihi gecersiz.");
  }
  const maxDay = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month];
  if (day < 1 || day > maxDay) {
    fail("Islem tarihi gecersiz.");
  }
}

function assertCurrency(currency: unknown): asserts currency is "TRY" | "USD" {
  if (currency !== "TRY" && currency !== "USD") {
    fail("Maliyet muhurleme yalnizca TRY veya USD islemlerinde yapilir.");
  }
}

function assertMethod(method: unknown): asserts method is CostMethod {
  if (method !== "average" && method !== "fifo") {
    fail("Maliyet yontemi average veya fifo olmalidir.");
  }
}

function loadLot(lot: CostLot): CostLot {
  assertToken(lot.lotId, "Lot kimligi");
  assertTradeDate(lot.tradeDate);
  const quantity = readPositive(lot.quantity, "Lot adedi");
  const costTry = readNonNegative(lot.costTry, "Lot TL maliyeti");
  const costUsd = readPositive(lot.costUsdHistorical, "Lot tarihsel USD maliyeti");
  const fx = readPositive(lot.fxAtTradeDate, "Lot USD/TRY kuru");
  return {
    lotId: lot.lotId,
    tradeDate: lot.tradeDate,
    quantity: formatScale(quantity, QUANTITY_SCALE),
    costTry: formatScale(costTry, MONEY_SCALE),
    costUsdHistorical: formatScale(costUsd, MONEY_SCALE),
    fxAtTradeDate: formatScale(fx, FX_SCALE),
  };
}

function loadBook(book: PositionBook): PositionBook {
  assertToken(book.assetId, "Varlik kimligi");
  if (!Array.isArray(book.lots)) {
    fail("Pozisyon lotlari liste olmalidir.");
  }
  const seen = new Set<string>();
  const lots = book.lots.map((lot) => {
    const loaded = loadLot(lot);
    if (seen.has(loaded.lotId)) {
      fail("Lot kimligi tekrarli.");
    }
    seen.add(loaded.lotId);
    return loaded;
  });
  return { assetId: book.assetId, lots };
}

function totals(lots: readonly CostLot[]): { quantity: Decimal; costTry: Decimal; costUsd: Decimal } {
  return lots.reduce(
    (sum, lot) => ({
      quantity: sum.quantity.plus(lot.quantity),
      costTry: sum.costTry.plus(lot.costTry),
      costUsd: sum.costUsd.plus(lot.costUsdHistorical),
    }),
    { quantity: new Decimal(0), costTry: new Decimal(0), costUsd: new Decimal(0) },
  );
}

function allocate(total: Decimal, take: Decimal, whole: Decimal): { released: Decimal; remaining: Decimal } {
  const released = Decimal.min(
    total,
    total.mul(take).div(whole).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP),
  );
  return { released, remaining: total.minus(released) };
}

function percent(pnl: Decimal, cost: Decimal): string {
  if (cost.isZero()) {
    if (pnl.isZero()) {
      return formatScale(new Decimal(0), PERCENT_SCALE);
    }
    fail("Maliyet sifir ise getiri tanimsizdir.");
  }
  return formatScale(pnl.div(cost).mul(100), PERCENT_SCALE);
}

function fifoOrder(lots: readonly CostLot[]): CostLot[] {
  return [...lots].sort((left, right) => {
    if (left.tradeDate !== right.tradeDate) {
      return left.tradeDate < right.tradeDate ? -1 : 1;
    }
    return left.lotId < right.lotId ? -1 : left.lotId > right.lotId ? 1 : 0;
  });
}

/**
 * Alim aninda cost_try ve cost_usd_historical = cost_try / fx_at_trade_date muhurler.
 * Komisyon maliyete eklenir. Guncel kur bu muhuru degistirmez.
 */
export function sealBuyCost(input: BuySealInput): CostLot {
  assertToken(input.lotId, "Lot kimligi");
  assertTradeDate(input.tradeDate);
  assertCurrency(input.currency);
  const quantity = new Decimal(formatScale(readPositive(input.quantity, "Adet"), QUANTITY_SCALE));
  const unitPrice = new Decimal(formatScale(readPositive(input.unitPrice, "Birim fiyat"), MONEY_SCALE));
  const fee = new Decimal(formatScale(readNonNegative(input.feeAmount ?? "0", "Komisyon"), MONEY_SCALE));
  const fx = new Decimal(formatScale(readPositive(input.fxAtTradeDate, "USD/TRY kuru"), FX_SCALE));
  const gross = quantity.mul(unitPrice).plus(fee);
  const costTry = new Decimal(formatScale(input.currency === "USD" ? gross.mul(fx) : gross, MONEY_SCALE));
  if (costTry.lte(0)) {
    fail("TL maliyet pozitif olmalidir.");
  }
  const costUsd = new Decimal(formatScale(costTry.div(fx), MONEY_SCALE));
  if (costUsd.lte(0)) {
    fail("Tarihsel USD maliyet pozitif olmalidir.");
  }
  return {
    lotId: input.lotId,
    tradeDate: input.tradeDate,
    quantity: formatScale(quantity, QUANTITY_SCALE),
    costTry: formatScale(costTry, MONEY_SCALE),
    costUsdHistorical: formatScale(costUsd, MONEY_SCALE),
    fxAtTradeDate: formatScale(fx, FX_SCALE),
  };
}

export function createPositionBook(assetId: string): PositionBook {
  assertToken(assetId, "Varlik kimligi");
  return { assetId, lots: [] };
}

export function recordBuy(book: PositionBook, input: BuySealInput): BuyResult {
  const loaded = loadBook(book);
  const sealed = sealBuyCost(input);
  if (loaded.lots.some((lot) => lot.lotId === sealed.lotId)) {
    fail("Lot kimligi tekrarli.");
  }
  return { book: { assetId: loaded.assetId, lots: [...loaded.lots, sealed] }, sealed };
}

function releaseAll(book: PositionBook, sum: { quantity: Decimal; costTry: Decimal; costUsd: Decimal }): SellResult {
  return {
    book: { assetId: book.assetId, lots: [] },
    released: {
      quantity: formatScale(sum.quantity, QUANTITY_SCALE),
      costTry: formatScale(sum.costTry, MONEY_SCALE),
      costUsdHistorical: formatScale(sum.costUsd, MONEY_SCALE),
    },
  };
}

function sellAverage(book: PositionBook, take: Decimal, sum: { quantity: Decimal; costTry: Decimal; costUsd: Decimal }): SellResult {
  if (take.eq(sum.quantity)) {
    return releaseAll(book, sum);
  }
  const costTry = allocate(sum.costTry, take, sum.quantity);
  const costUsd = allocate(sum.costUsd, take, sum.quantity);
  const earliest = fifoOrder(book.lots)[0];
  const remainingTry = costTry.remaining;
  const remainingUsd = costUsd.remaining;
  if (remainingUsd.lte(0)) {
    fail("Tarihsel USD maliyet pozitif olmalidir.");
  }
  return {
    book: {
      assetId: book.assetId,
      lots: [
        {
          lotId: earliest.lotId,
          tradeDate: earliest.tradeDate,
          quantity: formatScale(sum.quantity.minus(take), QUANTITY_SCALE),
          costTry: formatScale(remainingTry, MONEY_SCALE),
          costUsdHistorical: formatScale(remainingUsd, MONEY_SCALE),
          fxAtTradeDate: formatScale(remainingTry.div(remainingUsd), FX_SCALE),
        },
      ],
    },
    released: {
      quantity: formatScale(take, QUANTITY_SCALE),
      costTry: formatScale(costTry.released, MONEY_SCALE),
      costUsdHistorical: formatScale(costUsd.released, MONEY_SCALE),
    },
  };
}

function sellFifo(book: PositionBook, take: Decimal): SellResult {
  let left = take;
  let releasedTry = new Decimal(0);
  let releasedUsd = new Decimal(0);
  const kept: CostLot[] = [];
  for (const lot of fifoOrder(book.lots)) {
    const lotQty = new Decimal(lot.quantity);
    if (left.isZero()) {
      kept.push(lot);
      continue;
    }
    if (lotQty.lte(left)) {
      releasedTry = releasedTry.plus(lot.costTry);
      releasedUsd = releasedUsd.plus(lot.costUsdHistorical);
      left = left.minus(lotQty);
      continue;
    }
    const costTry = allocate(new Decimal(lot.costTry), left, lotQty);
    const costUsd = allocate(new Decimal(lot.costUsdHistorical), left, lotQty);
    releasedTry = releasedTry.plus(costTry.released);
    releasedUsd = releasedUsd.plus(costUsd.released);
    kept.push({
      ...lot,
      quantity: formatScale(lotQty.minus(left), QUANTITY_SCALE),
      costTry: formatScale(costTry.remaining, MONEY_SCALE),
      costUsdHistorical: formatScale(costUsd.remaining, MONEY_SCALE),
    });
    left = new Decimal(0);
  }
  if (!left.isZero()) {
    fail("Satis adedi acik pozisyonu asamaz.");
  }
  return {
    book: { assetId: book.assetId, lots: kept },
    released: {
      quantity: formatScale(take, QUANTITY_SCALE),
      costTry: formatScale(releasedTry, MONEY_SCALE),
      costUsdHistorical: formatScale(releasedUsd, MONEY_SCALE),
    },
  };
}

/** Parcali satista ortalama veya FIFO ile maliyet dusurur. Satis fiyati maliyeti degistirmez. */
export function recordSell(book: PositionBook, quantity: unknown, method: CostMethod): SellResult {
  assertMethod(method);
  const loaded = loadBook(book);
  const take = new Decimal(formatScale(readPositive(quantity, "Adet"), QUANTITY_SCALE));
  const sum = totals(loaded.lots);
  if (take.gt(sum.quantity)) {
    fail("Satis adedi acik pozisyonu asamaz.");
  }
  return method === "average" ? sellAverage(loaded, take, sum) : sellFifo(loaded, take);
}

export function summarizePosition(book: PositionBook): PortfolioPosition {
  const loaded = loadBook(book);
  const sum = totals(loaded.lots);
  const averageTry = sum.quantity.isZero() ? new Decimal(0) : sum.costTry.div(sum.quantity);
  const averageUsd = sum.quantity.isZero() ? new Decimal(0) : sum.costUsd.div(sum.quantity);
  return {
    assetId: loaded.assetId,
    quantity: formatScale(sum.quantity, QUANTITY_SCALE),
    costTry: formatScale(sum.costTry, MONEY_SCALE),
    costUsdHistorical: formatScale(sum.costUsd, MONEY_SCALE),
    averageCostTry: formatScale(averageTry, MONEY_SCALE),
    averageCostUsdHistorical: formatScale(averageUsd, MONEY_SCALE),
    lots: loaded.lots,
  };
}

/** Guncel TL fiyati ve guncel USD/TRY ile deger, kar/zarar ve yuzde getiri. */
export function markToMarket(book: PositionBook, quote: MarketQuote): Valuation {
  const position = summarizePosition(book);
  const price = new Decimal(formatScale(readPositive(quote.unitPriceTry, "Guncel TL fiyat"), MONEY_SCALE));
  const fx = new Decimal(formatScale(readPositive(quote.fxUsdTry, "Guncel USD/TRY kuru"), FX_SCALE));
  const marketValueTry = formatScale(new Decimal(position.quantity).mul(price), MONEY_SCALE);
  const marketValueUsd = formatScale(new Decimal(marketValueTry).div(fx), MONEY_SCALE);
  const pnlTry = formatScale(new Decimal(marketValueTry).minus(position.costTry), MONEY_SCALE);
  const pnlUsd = formatScale(new Decimal(marketValueUsd).minus(position.costUsdHistorical), MONEY_SCALE);
  return {
    quantity: position.quantity,
    costTry: position.costTry,
    costUsdHistorical: position.costUsdHistorical,
    marketValueTry,
    marketValueUsd,
    pnlTry,
    pnlUsd,
    returnPctTry: percent(new Decimal(pnlTry), new Decimal(position.costTry)),
    returnPctUsd: percent(new Decimal(pnlUsd), new Decimal(position.costUsdHistorical)),
  };
}

export function postTrade(book: PositionBook, trade: Trade, method: CostMethod = "fifo"): TradeResult {
  const loaded = loadBook(book);
  assertToken(trade.id, "Islem kimligi");
  assertToken(trade.assetId, "Varlik kimligi");
  if (trade.assetId !== loaded.assetId) {
    fail("Islem varligi pozisyon ile eslesmiyor.");
  }
  assertTradeDate(trade.tradeDate);
  readPositive(trade.unitPrice, "Birim fiyat");
  readNonNegative(trade.feeAmount, "Komisyon");
  readPositive(trade.fxAtTradeDate, "USD/TRY kuru");
  if (trade.side === "buy") {
    const bought = recordBuy(loaded, {
      lotId: trade.id,
      tradeDate: trade.tradeDate,
      quantity: trade.quantity,
      unitPrice: trade.unitPrice,
      feeAmount: trade.feeAmount,
      currency: trade.currency,
      fxAtTradeDate: trade.fxAtTradeDate,
    });
    return { book: bought.book, sealed: bought.sealed, released: null };
  }
  if (trade.side === "sell") {
    const sold = recordSell(loaded, trade.quantity, method);
    return { book: sold.book, sealed: null, released: sold.released };
  }
  fail("Islem yonu buy veya sell olmalidir.");
}
