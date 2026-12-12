import { KNOWN_US_ETF_SYMBOLS } from "@/core/finance/usEtfSymbols";
import type { SymbolSearchItem } from "./symbolDirectory";

const US_ETF_NAMES: Record<string, string> = {
  VOO: "Vanguard S&P 500 ETF",
  SPY: "SPDR S&P 500 ETF Trust",
  QQQ: "Invesco QQQ Trust (Nasdaq-100)",
  QQQM: "Invesco NASDAQ 100 ETF",
  VTI: "Vanguard Total Stock Market ETF",
  VT: "Vanguard Total World Stock ETF",
  SCHD: "Schwab U.S. Dividend Equity ETF",
  VXUS: "Vanguard Total International Stock ETF",
  VUG: "Vanguard Growth ETF",
  VTV: "Vanguard Value ETF",
  IBIT: "iShares Bitcoin Trust ETF",
  FBTC: "Fidelity Wise Origin Bitcoin Fund",
  GLD: "SPDR Gold Shares ETF",
  SLV: "iShares Silver Trust",
  TLT: "iShares 20+ Year Treasury Bond ETF",
  SGOV: "iShares 0-3 Month Treasury Bond ETF",
  SMH: "VanEck Semiconductor ETF",
  SOXX: "iShares Semiconductor ETF",
  ARKK: "ARK Innovation ETF",
  JEPI: "JPMorgan Equity Premium Income ETF",
  JEPQ: "JPMorgan Nasdaq Equity Premium Income ETF",
  BND: "Vanguard Total Bond Market ETF",
  IVV: "iShares Core S&P 500 ETF",
  VEA: "Vanguard FTSE Developed Markets ETF",
  VWO: "Vanguard FTSE Emerging Markets ETF",
};

/** Popüler ABD ETF'leri. Hepsi ABD Borsası / US_EQUITY sınıfındadır. */
export const US_ETF_CATALOG: readonly SymbolSearchItem[] = KNOWN_US_ETF_SYMBOLS.map((symbol) => ({
  symbol,
  name: US_ETF_NAMES[symbol] ?? `${symbol} ETF`,
  assetClass: "US_EQUITY",
  market: "US",
  currency: "USD",
}));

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
