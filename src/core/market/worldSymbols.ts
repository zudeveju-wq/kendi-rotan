import type { CurrencyCode } from "@/core/db";

export interface WorldListing {
  symbol: string;
  name: string;
  assetClass: "US_EQUITY" | "COMMODITY";
  market: "US" | "COMMODITY";
  currency: CurrencyCode;
}

const EUR_SUFFIXES = new Set(["DE", "F", "PA", "AS", "BR", "MC", "MI", "VI", "AT", "HE"]);
const LISTED_SUFFIXES = new Set([
  ...EUR_SUFFIXES,
  "L",
  "IL",
  "SW",
  "ST",
  "CO",
  "OL",
  "LS",
  "T",
  "HK",
  "SS",
  "SZ",
  "KS",
  "KQ",
  "AX",
  "TO",
  "TW",
]);

const KNOWN: Readonly<Record<string, WorldListing>> = {
  VOO: { symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  QQQ: { symbol: "QQQ", name: "Invesco QQQ Trust", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  SCHD: { symbol: "SCHD", name: "Schwab U.S. Dividend Equity ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  SPY: { symbol: "SPY", name: "SPDR S&P 500 ETF Trust", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  TLT: { symbol: "TLT", name: "iShares 20+ Year Treasury Bond ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  GLD: { symbol: "GLD", name: "SPDR Gold Shares ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  SGOV: { symbol: "SGOV", name: "iShares 0-3 Month Treasury Bond ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  AAPL: { symbol: "AAPL", name: "Apple Inc.", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  MSFT: { symbol: "MSFT", name: "Microsoft Corp.", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  NVDA: { symbol: "NVDA", name: "NVIDIA Corp.", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  "VWCE.DE": {
    symbol: "VWCE.DE",
    name: "Vanguard FTSE All-World UCITS ETF",
    assetClass: "US_EQUITY",
    market: "US",
    currency: "EUR",
  },
  "^GSPC": { symbol: "^GSPC", name: "S&P 500", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  "^IXIC": { symbol: "^IXIC", name: "Nasdaq Composite", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  "^N225": { symbol: "^N225", name: "Nikkei 225", assetClass: "US_EQUITY", market: "US", currency: "JPY" },
  "^FTSE": { symbol: "^FTSE", name: "FTSE 100", assetClass: "US_EQUITY", market: "US", currency: "GBP" },
  "GC=F": { symbol: "GC=F", name: "Altın Ons Vadeli", assetClass: "COMMODITY", market: "COMMODITY", currency: "USD" },
};

function suffixCurrency(suffix: string): CurrencyCode {
  if (EUR_SUFFIXES.has(suffix)) return "EUR";
  if (suffix === "L" || suffix === "IL") return "GBP";
  if (suffix === "T") return "JPY";
  if (suffix === "SW") return "CHF";
  return "USD";
}

/** Noktali borsa ekleri, endeksler ve yalin ABD sembollerini arama/fiyat hattina cevirir. */
export function resolveWorldListing(raw: string): WorldListing | null {
  const symbol = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!symbol || symbol.length > 20 || symbol.endsWith(".IS")) return null;
  if (!/^[A-Z0-9^=.-]+$/.test(symbol)) return null;
  const known = KNOWN[symbol];
  if (known) return known;

  if (symbol.startsWith("^")) {
    if (!/^\^[A-Z][A-Z0-9.]{0,14}$/.test(symbol)) return null;
    return { symbol, name: symbol, assetClass: "US_EQUITY", market: "US", currency: "USD" };
  }

  const dot = symbol.lastIndexOf(".");
  if (dot > 0) {
    const suffix = symbol.slice(dot + 1);
    if (!LISTED_SUFFIXES.has(suffix) || symbol.slice(0, dot).length < 1) return null;
    return {
      symbol,
      name: symbol,
      assetClass: "US_EQUITY",
      market: "US",
      currency: suffixCurrency(suffix),
    };
  }

  if (symbol.endsWith("=F") && /^[A-Z]{1,6}=F$/.test(symbol)) {
    return { symbol, name: symbol, assetClass: "COMMODITY", market: "COMMODITY", currency: "USD" };
  }

  if (!/^[A-Z][A-Z0-9.-]{1,9}$/.test(symbol)) return null;
  return { symbol, name: symbol, assetClass: "US_EQUITY", market: "US", currency: "USD" };
}
