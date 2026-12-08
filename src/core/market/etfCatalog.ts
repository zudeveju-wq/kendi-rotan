import type { SymbolSearchItem } from "./symbolDirectory";

/** Populer ABD ETF'leri ve BIST BYF katalogu. */
export const US_ETF_CATALOG: readonly SymbolSearchItem[] = [
  { symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "QQQ", name: "Invesco QQQ Trust (Nasdaq-100)", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "SCHD", name: "Schwab U.S. Dividend Equity ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF Trust", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "TLT", name: "iShares 20+ Year Treasury Bond ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "GLD", name: "SPDR Gold Shares ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
  { symbol: "SGOV", name: "iShares 0-3 Month Treasury Bond ETF", assetClass: "US_EQUITY", market: "US", currency: "USD" },
];

export const BIST_ETF_CATALOG: readonly SymbolSearchItem[] = [
  {
    symbol: "GLDTR.IS",
    name: "QNB Altın BYF",
    assetClass: "FUND",
    subType: "BYF",
    market: "BYF",
    currency: "TRY",
  },
  {
    symbol: "GMSTR.IS",
    name: "QNB Gümüş BYF",
    assetClass: "FUND",
    subType: "BYF",
    market: "BYF",
    currency: "TRY",
  },
  {
    symbol: "ZPX30.IS",
    name: "Ziraat Portföy BIST 30 BYF",
    assetClass: "FUND",
    subType: "BYF",
    market: "BYF",
    currency: "TRY",
  },
];
