import type Decimal from "decimal.js";

/**
 * Parasal sozlesme:
 * - Sinirda NumericString (Postgres NUMERIC metni, nokta ondalik).
 * - Hesapta decimal.js Decimal (MoneyDecimal).
 * - JS number ile para, adet, kur veya yuzde tasinmaz.
 * costTry = cost_try, costUsdHistorical = cost_usd_historical.
 */
export type NumericString = string;
export type MoneyDecimal = Decimal;

export type AssetMarket = "BIST" | "US" | "TEFAS" | "BEFAS" | "CRYPTO" | "CASH";
export type CurrencyCode = "TRY" | "USD" | "EUR";
export type TradeSide = "buy" | "sell";
export type CostMethod = "average" | "fifo";

export interface Asset {
  id: string;
  symbol: string;
  name: string;
  market: AssetMarket;
  currency: CurrencyCode;
}

/** Islem tarihi USD/TRY (veya EUR/TRY) kuru. rate NUMERIC stringdir. */
export interface FxRate {
  baseCurrency: "USD" | "EUR";
  quoteCurrency: "TRY";
  rateDate: string;
  rate: NumericString;
}

export interface Trade {
  id: string;
  assetId: string;
  side: TradeSide;
  quantity: NumericString;
  unitPrice: NumericString;
  feeAmount: NumericString;
  currency: CurrencyCode;
  fxAtTradeDate: NumericString;
  tradeDate: string;
}

export interface BuySealInput {
  lotId: string;
  tradeDate: string;
  quantity: NumericString;
  unitPrice: NumericString;
  feeAmount?: NumericString;
  currency: CurrencyCode;
  fxAtTradeDate: NumericString;
}

/** Alim aninda muhurlenen lot. Maliyetler sonradan guncel kurla yeniden yazilmaz. */
export interface CostLot {
  lotId: string;
  tradeDate: string;
  quantity: NumericString;
  costTry: NumericString;
  costUsdHistorical: NumericString;
  fxAtTradeDate: NumericString;
}

export interface PositionBook {
  assetId: string;
  lots: CostLot[];
}

export interface PortfolioPosition {
  assetId: string;
  quantity: NumericString;
  costTry: NumericString;
  costUsdHistorical: NumericString;
  averageCostTry: NumericString;
  averageCostUsdHistorical: NumericString;
  lots: CostLot[];
}

export interface ReleasedCost {
  quantity: NumericString;
  costTry: NumericString;
  costUsdHistorical: NumericString;
}

export interface MarketQuote {
  unitPriceTry: NumericString;
  fxUsdTry: NumericString;
}

export interface Valuation {
  quantity: NumericString;
  costTry: NumericString;
  costUsdHistorical: NumericString;
  marketValueTry: NumericString;
  marketValueUsd: NumericString;
  pnlTry: NumericString;
  pnlUsd: NumericString;
  returnPctTry: NumericString;
  returnPctUsd: NumericString;
}

export interface BuyResult {
  book: PositionBook;
  sealed: CostLot;
}

export interface SellResult {
  book: PositionBook;
  released: ReleasedCost;
}

export interface TradeResult {
  book: PositionBook;
  sealed: CostLot | null;
  released: ReleasedCost | null;
}

/** Kisisel alan yok: e-posta, ad, telefon veya sifre tasinmaz. */
export interface AnonymousDeviceSession {
  deviceId: string;
  recoveryCode: string;
  recoveryCodeHash: string;
}
