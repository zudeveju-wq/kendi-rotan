import Decimal from "decimal.js";
import type { AssetClass, AssetSubType, QuoteSourceType } from "./assetClasses";
import type { CurrencyCode, NumericString } from "./types";

export type LookupMarketName =
  | "BIST"
  | "US"
  | "TEFAS"
  | "BEFAS"
  | "CRYPTO"
  | "COMMODITY"
  | "EUROBOND"
  | "BYF"
  | "FX";

export interface MarketPriceQuote {
  symbol: string;
  market: string;
  currency: CurrencyCode;
  lastPrice: Decimal.Value;
  priceSource?: QuoteSourceType;
  isDelayed?: boolean;
  delayMinutes?: number;
  priceAsOf?: string | null;
  staleSince?: string | null;
}

export interface ValuationHoldingLike {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
  quantity: Decimal.Value;
  marketValueTry: NumericString;
  priceSource?: QuoteSourceType;
  priceAsOf?: string | null;
  staleSince?: string | null;
  lastError?: string | null;
}

export interface UnmatchedLookupTarget {
  symbol: string;
  market: LookupMarketName;
}

export interface ApplyMarketPricesResult<T extends ValuationHoldingLike> {
  holdings: T[];
  updatedCount: number;
  unmatchedLookups: UnmatchedLookupTarget[];
  matchedQuotesById: Map<string, MarketPriceQuote>;
}

/**
 * Tekil varligin guncel adetini ham piyasa fiyati ve ayni yanitin kuruyla
 * yalnizca Decimal uzerinden degerler; yuvarlama yalniz en sonda ROUND_HALF_UP ile yapilir.
 */
export function computeHoldingMarketValueTry(
  quantity: Decimal.Value,
  quote: Pick<MarketPriceQuote, "currency" | "lastPrice">,
  usdTryRate: Decimal.Value | null | undefined,
  eurTryRate?: Decimal.Value | null | undefined,
): NumericString | null {
  const priceDec = parsePositiveDecimal(quote.lastPrice);
  const qtyDec = parsePositiveDecimal(quantity);
  if (!priceDec || !qtyDec) {
    return null;
  }

  let nextValueDec: Decimal | null = null;
  if (quote.currency === "TRY") {
    nextValueDec = qtyDec.mul(priceDec);
  } else if (quote.currency === "USD") {
    const usdTryDec = parsePositiveDecimal(usdTryRate);
    if (usdTryDec) {
      nextValueDec = qtyDec.mul(priceDec).mul(usdTryDec);
    }
  } else if (quote.currency === "EUR") {
    const eurTryDec = parsePositiveDecimal(eurTryRate);
    if (eurTryDec) {
      nextValueDec = qtyDec.mul(priceDec).mul(eurTryDec);
    }
  }

  if (!nextValueDec || !nextValueDec.isFinite() || nextValueDec.lte(0)) {
    return null;
  }
  return nextValueDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function parsePositiveDecimal(raw: Decimal.Value | null | undefined): Decimal | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const text = String(raw).trim().replace(",", ".");
  if (!text) {
    return null;
  }
  try {
    const dec = new Decimal(text);
    return dec.isFinite() && dec.gt(0) ? dec : null;
  } catch {
    return null;
  }
}

/**
 * Portfoy varlik sinifini ve alt turunu sunucu lookup piyasa adina esler.
 * TL_CASH icin null doner (piyasa fiyati cekilmez).
 */
export function mapAssetClassToLookupMarket(
  assetClass: AssetClass,
  subType?: AssetSubType,
): LookupMarketName | null {
  switch (assetClass) {
    case "BIST":
      return "BIST";
    case "US_EQUITY":
      return "US";
    case "CRYPTO":
      return "CRYPTO";
    case "COMMODITY":
      return "COMMODITY";
    case "EUROBOND":
      return "EUROBOND";
    case "FX":
      return "FX";
    case "FUND":
      if (subType === "EMEKLILIK") {
        return "BEFAS";
      }
      if (subType === "BYF") {
        return "BYF";
      }
      return "TEFAS";
    case "TL_CASH":
      return null;
  }
}

function foldTurkishAscii(value: string): string {
  return value
    .replace(/[çÇ]/g, "C")
    .replace(/[ğĞ]/g, "G")
    .replace(/[ıİ]/g, "I")
    .replace(/[öÖ]/g, "O")
    .replace(/[şŞ]/g, "S")
    .replace(/[üÜ]/g, "U")
    .toUpperCase();
}

const COMMODITY_ALIASES: Record<string, string> = {
  ALTIN: "GRAM-ALTIN",
  GAU: "GRAM-ALTIN",
  XAU: "GRAM-ALTIN",
  GRAMALTIN: "GRAM-ALTIN",
  "GRAM ALTIN": "GRAM-ALTIN",
  "GRAM-ALTIN": "GRAM-ALTIN",
  CEYREK: "CEYREK-ALTIN",
  CEYREKALTIN: "CEYREK-ALTIN",
  "CEYREK ALTIN": "CEYREK-ALTIN",
  "CEYREK-ALTIN": "CEYREK-ALTIN",
  YARIM: "YARIM-ALTIN",
  YARIMALTIN: "YARIM-ALTIN",
  "YARIM ALTIN": "YARIM-ALTIN",
  "YARIM-ALTIN": "YARIM-ALTIN",
  TAM: "TAM-ALTIN",
  TAMALTIN: "TAM-ALTIN",
  "TAM ALTIN": "TAM-ALTIN",
  "TAM-ALTIN": "TAM-ALTIN",
  CUMHURIYET: "CUMHURIYET-ALTIN",
  CUMHURIYETALTIN: "CUMHURIYET-ALTIN",
  "CUMHURIYET ALTIN": "CUMHURIYET-ALTIN",
  "CUMHURIYET ALTINI": "CUMHURIYET-ALTIN",
  "CUMHURIYET-ALTIN": "CUMHURIYET-ALTIN",
  ATA: "CUMHURIYET-ALTIN",
  ATAALTIN: "CUMHURIYET-ALTIN",
  "ATA ALTIN": "CUMHURIYET-ALTIN",
  "ATA ALTINI": "CUMHURIYET-ALTIN",
  "ATA-ALTIN": "CUMHURIYET-ALTIN",
  "22 AYAR": "ALTIN-22-AYAR",
  "22AYAR": "ALTIN-22-AYAR",
  "22-AYAR": "ALTIN-22-AYAR",
  "22 AYAR ALTIN": "ALTIN-22-AYAR",
  "22 AYAR BILEZIK": "ALTIN-22-AYAR",
  BILEZIK: "ALTIN-22-AYAR",
  "ALTIN-22-AYAR": "ALTIN-22-AYAR",
  GUMUS: "GRAM-GUMUS",
  XAG: "GRAM-GUMUS",
  GRAMGUMUS: "GRAM-GUMUS",
  "GRAM GUMUS": "GRAM-GUMUS",
  "GRAM-GUMUS": "GRAM-GUMUS",
};

const CRYPTO_NAME_ALIASES: Record<string, string> = {
  BITCOIN: "BTCUSDT",
  ETHEREUM: "ETHUSDT",
  SOLANA: "SOLUSDT",
  RIPPLE: "XRPUSDT",
  CARDANO: "ADAUSDT",
  DOGECOIN: "DOGEUSDT",
  AVALANCHE: "AVAXUSDT",
  POLKADOT: "DOTUSDT",
  CHAINLINK: "LINKUSDT",
};

const FX_ALIASES: Record<string, string> = {
  DOLAR: "USD",
  USDTRY: "USD",
  "USD/TRY": "USD",
  USD: "USD",
  EURO: "EUR",
  EURTRY: "EUR",
  "EUR/TRY": "EUR",
  EUR: "EUR",
};

/**
 * Varlik sembolunu piyasa eslestirme standardina cevirir
 * (orn. BIST: MOGAN -> MOGAN.IS, CRYPTO: BTC -> BTCUSDT, EMTIA: ALTIN -> GRAM-ALTIN).
 */
export function normalizeMatchSymbol(
  symbol: string,
  assetClass: AssetClass,
  subType?: AssetSubType,
): string {
  const clean = symbol.trim().toUpperCase();
  if (!clean) {
    return "";
  }
  if (assetClass === "BIST" || (assetClass === "FUND" && subType === "BYF")) {
    return clean.endsWith(".IS") ? clean : `${clean}.IS`;
  }
  if (assetClass === "CRYPTO") {
    const compact = foldTurkishAscii(clean).replace(/[-/\s]/g, "");
    if (CRYPTO_NAME_ALIASES[compact]) {
      return CRYPTO_NAME_ALIASES[compact];
    }
    if (compact.endsWith("USDT") || compact.endsWith("TRY") || compact.endsWith("EUR")) {
      return compact;
    }
    if (compact.endsWith("USD") && compact.length > 3) {
      return `${compact.slice(0, -3)}USDT`;
    }
    return `${compact}USDT`;
  }
  if (assetClass === "COMMODITY") {
    const folded = foldTurkishAscii(symbol.trim().replace(/\s+/g, " "));
    return COMMODITY_ALIASES[folded] ?? clean;
  }
  if (assetClass === "FX") {
    const folded = foldTurkishAscii(symbol.trim().replace(/\s+/g, " "));
    return FX_ALIASES[folded] ?? clean;
  }
  return clean;
}

const USD_QUOTE_MARKETS = new Set<LookupMarketName>(["CRYPTO", "US", "EUROBOND"]);

/**
 * Grafik para birimini piyasaya kilitler.
 * BIST, TEFAS/BEFAS ve TL varliklar TRY; ABD hissesi, eurobond ve kripto USD.
 */
export function lockedQuoteCurrency(market: string): CurrencyCode {
  const clean = market.trim().toUpperCase();
  return USD_QUOTE_MARKETS.has(clean as LookupMarketName) ? "USD" : "TRY";
}

/** Gorunen kripto kodundan sondaki USDT, /USDT ve -USDT ekini siler. */
export function stripCryptoUsdtSuffix(raw: string): string {
  const compact = raw.trim().toUpperCase().replace(/[-/\s]/g, "");
  if (compact.endsWith("USDT") && compact.length > 4) {
    return compact.slice(0, -4);
  }
  return compact;
}

/** Cip ve grafik basligi: kripto yalin kod, diger piyasalarda eslesen sembol. */
export function displayAssetCode(symbol: string, market: string): string {
  const clean = symbol.trim().toUpperCase();
  if (market.trim().toUpperCase() === "CRYPTO") {
    return stripCryptoUsdtSuffix(clean);
  }
  return clean;
}

const SYNTHETIC_NON_MARKET_SYMBOLS = new Set<string>(["BES-DK"]);

/**
 * Gercek bir borsa/fon piyasasinda islem gormeyen sentetik kayitlari
 * (orn. BES-DK devlet katkisi temsili kaydi) deterministik olarak ayirir.
 */
export function isSyntheticNonMarketSymbol(symbol: string | null | undefined): boolean {
  if (!symbol) {
    return false;
  }
  return SYNTHETIC_NON_MARKET_SYMBOLS.has(symbol.trim().toUpperCase());
}

/**
 * Piyasa fiyatlarini portfoy varliklarina yalnizca Decimal hassasiyetiyle uygular.
 * Gecersiz/0 fiyatlarda mevcut marketValueTry korunur (Poka-Yoke).
 */
export function applyMarketPricesToHoldings<T extends ValuationHoldingLike>(
  holdings: ReadonlyArray<T>,
  marketQuotes: ReadonlyArray<MarketPriceQuote>,
  usdTryRate: Decimal.Value,
  eurTryRate?: Decimal.Value,
): ApplyMarketPricesResult<T> {
  const quoteMap = new Map<string, MarketPriceQuote>();
  for (const quote of marketQuotes) {
    const marketKey = quote.market.trim().toUpperCase();
    const symKey = quote.symbol.trim().toUpperCase();
    if (marketKey && symKey) {
      quoteMap.set(`${marketKey}::${symKey}`, quote);
    }
  }

  const unmatchedSeen = new Set<string>();
  const unmatchedLookups: UnmatchedLookupTarget[] = [];
  const matchedQuotesById = new Map<string, MarketPriceQuote>();
  let updatedCount = 0;

  const nextHoldings = holdings.map((holding) => {
    const lookupMarket = mapAssetClassToLookupMarket(holding.assetClass, holding.subType);
    if (!lookupMarket) {
      return holding;
    }

    const matchSymbol = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
    if (!matchSymbol || isSyntheticNonMarketSymbol(matchSymbol)) {
      return holding;
    }

    const quote = quoteMap.get(`${lookupMarket}::${matchSymbol}`);
    if (!quote) {
      const dedupeKey = `${lookupMarket}::${matchSymbol}`;
      if (!unmatchedSeen.has(dedupeKey)) {
        unmatchedSeen.add(dedupeKey);
        unmatchedLookups.push({ symbol: matchSymbol, market: lookupMarket });
      }
      return holding;
    }

    const nextMarketValueTry = computeHoldingMarketValueTry(
      holding.quantity,
      quote,
      usdTryRate,
      eurTryRate,
    );
    if (!nextMarketValueTry) {
      return holding;
    }

    updatedCount += 1;
    matchedQuotesById.set(holding.id, quote);
    return {
      ...holding,
      marketValueTry: nextMarketValueTry,
      priceSource: quote.priceSource ?? holding.priceSource,
      priceAsOf: quote.priceAsOf ?? holding.priceAsOf ?? null,
      staleSince: quote.staleSince ?? null,
    };
  });

  return {
    holdings: nextHoldings,
    updatedCount,
    unmatchedLookups,
    matchedQuotesById,
  };
}
