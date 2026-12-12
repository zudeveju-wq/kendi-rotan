/** Bilinen ABD ETF sembolleri. BIST veya Diğer sınıfına düşmemeleri için tek kaynaktır. */
export const KNOWN_US_ETF_SYMBOLS = [
  "VOO",
  "SPY",
  "QQQ",
  "QQQM",
  "VTI",
  "VT",
  "SCHD",
  "VXUS",
  "VUG",
  "VTV",
  "IBIT",
  "FBTC",
  "GLD",
  "SLV",
  "TLT",
  "SGOV",
  "SMH",
  "SOXX",
  "ARKK",
  "JEPI",
  "JEPQ",
  "BND",
  "IVV",
  "VEA",
  "VWO",
] as const;

const KNOWN_US_ETF_SET = new Set<string>(KNOWN_US_ETF_SYMBOLS);

export function isKnownUsEtfSymbol(symbol: string): boolean {
  return KNOWN_US_ETF_SET.has(symbol.trim().toUpperCase());
}

/** Katalogdaki ABD ETF sembolünü ABD Borsası sınıfına bağlar. */
export function classifyKnownUsEtf(symbol: string): "US_EQUITY" | null {
  return isKnownUsEtfSymbol(symbol) ? "US_EQUITY" : null;
}
