import type { AssetClass, AssetSubType } from "./assetClasses";
import { isKnownUsEtfSymbol } from "./usEtfSymbols";
import {
  DEFAULT_PORTFOLIO_NAME,
  normalizePortfolioName,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type CustomPortfolio,
} from "./customPortfolios";
import type { ImportMarket } from "./importEngine";
import type { CurrencyCode } from "./types";

const KNOWN_COMMODITY_TOKENS = new Set([
  "GRAM-ALTIN",
  "GRAM_ALTIN",
  "CEYREK-ALTIN",
  "CEYREK_ALTIN",
  "YARIM-ALTIN",
  "YARIM_ALTIN",
  "TAM-ALTIN",
  "TAM_ALTIN",
  "CUMHURIYET-ALTIN",
  "CUMHURIYET_ALTIN",
  "ATA-ALTIN",
  "ATA_ALTIN",
  "ALTIN",
  "GUMUS",
  "GRAM-GUMUS",
  "GRAM_GUMUS",
  "XAU",
  "XAUUSD",
  "XAG",
  "PAXG",
]);

const KNOWN_US_SYMBOLS = new Set([
  "AAPL",
  "MSFT",
  "NVDA",
  "GOOGL",
  "GOOG",
  "AMZN",
  "META",
  "TSLA",
  "VOO",
  "QQQ",
  "SPY",
  "VTI",
  "SCHD",
  "BRK.B",
  "NFLX",
  "AMD",
  "INTC",
  "JPM",
]);

const KNOWN_CRYPTO_SYMBOLS = new Set([
  "BTC",
  "ETH",
  "SOL",
  "AVAX",
  "BNB",
  "XRP",
  "ADA",
  "DOGE",
  "LINK",
  "USDT",
  "USDC",
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
]);

const KNOWN_TEFAS_FUNDS = new Set([
  "TCD",
  "MAC",
  "AFT",
  "YAS",
  "IPJ",
  "AFA",
  "TI2",
  "NNF",
  "YAY",
  "GMR",
  "IDH",
  "IIH",
  "KPC",
  "TTE",
  "HKH",
  "RPD",
  "PPN",
  "NVB",
]);

const KNOWN_FX_SYMBOLS = new Set(["USD", "EUR", "GBP", "CHF", "USDTRY", "EURTRY"]);

export interface InferredAssetMeta {
  market: ImportMarket;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
}

export function mapMarketToAssetClass(market: ImportMarket): {
  assetClass: AssetClass;
  subType?: AssetSubType;
} {
  switch (market) {
    case "US":
      return { assetClass: "US_EQUITY" };
    case "TEFAS":
      return { assetClass: "FUND", subType: "MENKUL_KIYMET" };
    case "BEFAS":
      return { assetClass: "FUND", subType: "EMEKLILIK" };
    case "BYF":
      return { assetClass: "FUND", subType: "BYF" };
    case "CRYPTO":
      return { assetClass: "CRYPTO" };
    case "CASH":
      return { assetClass: "TL_CASH", subType: "KASA" };
    case "COMMODITY":
      return { assetClass: "COMMODITY" };
    case "FX":
      return { assetClass: "FX" };
    case "EUROBOND":
      return { assetClass: "EUROBOND" };
    case "BIST":
    default:
      return { assetClass: "BIST" };
  }
}

/** Sembol ve opsiyonel piyasa/para birimi ipuçlarından deterministik varlık sınıfı çıkarır. */
export function inferImportAssetMeta(
  symbolRaw: string,
  explicitMarket?: ImportMarket,
  explicitCurrency?: CurrencyCode,
): InferredAssetMeta {
  const symbol = symbolRaw.trim().toUpperCase();
  if (explicitMarket) {
    const mapped = mapMarketToAssetClass(explicitMarket);
    const defaultCurr: CurrencyCode =
      explicitMarket === "US" || explicitMarket === "CRYPTO" || explicitMarket === "EUROBOND"
        ? "USD"
        : "TRY";
    return {
      market: explicitMarket,
      assetClass: mapped.assetClass,
      subType: mapped.subType,
      currency: explicitCurrency ?? defaultCurr,
    };
  }

  if (KNOWN_COMMODITY_TOKENS.has(symbol) || symbol.includes("ALTIN") || symbol.includes("GUMUS")) {
    return { market: "COMMODITY", assetClass: "COMMODITY", currency: explicitCurrency ?? "TRY" };
  }
  if (KNOWN_CRYPTO_SYMBOLS.has(symbol) || symbol.endsWith("USDT")) {
    return { market: "CRYPTO", assetClass: "CRYPTO", currency: explicitCurrency ?? "USD" };
  }
  if (KNOWN_FX_SYMBOLS.has(symbol)) {
    return { market: "FX", assetClass: "FX", currency: explicitCurrency ?? "TRY" };
  }
  if (KNOWN_US_SYMBOLS.has(symbol) || isKnownUsEtfSymbol(symbol) || explicitCurrency === "USD") {
    return { market: "US", assetClass: "US_EQUITY", currency: explicitCurrency ?? "USD" };
  }
  if (KNOWN_TEFAS_FUNDS.has(symbol)) {
    return { market: "TEFAS", assetClass: "FUND", subType: "MENKUL_KIYMET", currency: explicitCurrency ?? "TRY" };
  }
  if (symbol === "TRY" || symbol === "TL" || symbol === "TRY-KASA") {
    return { market: "CASH", assetClass: "TL_CASH", subType: "KASA", currency: "TRY" };
  }
  return { market: "BIST", assetClass: "BIST", currency: explicitCurrency ?? "TRY" };
}

export interface ResolvedImportPortfolio {
  portfolioId: string | null;
  portfolioName: string;
  willCreatePortfolio: boolean;
}

/** Satırdaki portföy adını mevcut kullanıcı portföyleriyle (TR büyük/küçük harf duyarsız) eşler. */
export function resolveImportPortfolio(
  rawPortfolioName: string | undefined,
  portfolios?: readonly CustomPortfolio[],
  defaultPortfolioId?: string,
): ResolvedImportPortfolio {
  const safe = portfolios && portfolios.length > 0 ? sanitizeCustomPortfolios(portfolios) : [];
  const fallbackId =
    defaultPortfolioId && safe.some((item) => item.id === defaultPortfolioId)
      ? defaultPortfolioId
      : safe.length > 0
        ? resolveFallbackPortfolioId(safe)
        : null;
  const fallbackName =
    (fallbackId ? safe.find((item) => item.id === fallbackId)?.name : undefined) ??
    DEFAULT_PORTFOLIO_NAME;

  const trimmed = (rawPortfolioName ?? "").trim();
  if (!trimmed) {
    return {
      portfolioId: fallbackId,
      portfolioName: fallbackName,
      willCreatePortfolio: false,
    };
  }

  const normalized = normalizePortfolioName(trimmed);
  const key = normalized.toLocaleLowerCase("tr");
  const matched = safe.find((item) => item.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr") === key);
  if (matched) {
    return {
      portfolioId: matched.id,
      portfolioName: matched.name,
      willCreatePortfolio: false,
    };
  }

  return {
    portfolioId: null,
    portfolioName: normalized,
    willCreatePortfolio: true,
  };
}
