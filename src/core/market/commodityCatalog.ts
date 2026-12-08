import Decimal from "decimal.js";
import type { SymbolSearchItem } from "./symbolDirectory";

export const TROY_OUNCE_GRAMS = new Decimal("31.1034768");

export const PHYSICAL_GOLD_SYMBOLS = [
  "GRAM-ALTIN",
  "CEYREK-ALTIN",
  "YARIM-ALTIN",
  "TAM-ALTIN",
  "CUMHURIYET-ALTIN",
  "ALTIN-22-AYAR",
] as const;

export type PhysicalGoldSymbol = (typeof PHYSICAL_GOLD_SYMBOLS)[number];

/**
 * 1 adet/birim fiziki altinin has altin (24 ayar) gram karsiliklari (saf Decimal).
 * Yarim = 2x Ceyrek, Tam = 4x Ceyrek, Cumhuriyet (Ata) = 6.615 gr, 22 Ayar = 0.916 gr.
 */
export const PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS: Readonly<Record<PhysicalGoldSymbol, Decimal>> = {
  "GRAM-ALTIN": new Decimal("1"),
  "CEYREK-ALTIN": new Decimal("1.6065"),
  "YARIM-ALTIN": new Decimal("3.213"),
  "TAM-ALTIN": new Decimal("6.426"),
  "CUMHURIYET-ALTIN": new Decimal("6.615"),
  "ALTIN-22-AYAR": new Decimal("0.916"),
};

export const QUARTER_GOLD_PURE_GRAMS = PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["CEYREK-ALTIN"];

const PHYSICAL_GOLD_SET = new Set<string>(PHYSICAL_GOLD_SYMBOLS);

export function isPhysicalGoldSymbol(symbol: string): symbol is PhysicalGoldSymbol {
  return PHYSICAL_GOLD_SET.has(symbol.trim().toUpperCase());
}

export function isDerivedTryCommoditySymbol(symbol: string): boolean {
  const clean = symbol.trim().toUpperCase();
  return clean === "GRAM-GUMUS" || PHYSICAL_GOLD_SET.has(clean);
}

export function getPhysicalGoldMultiplier(symbol: string): Decimal | null {
  const clean = symbol.trim().toUpperCase();
  if (!isPhysicalGoldSymbol(clean)) {
    return null;
  }
  return PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS[clean];
}

export const COMMODITY_AND_FX_CATALOG: readonly SymbolSearchItem[] = [
  { symbol: "GRAM-ALTIN", name: "Gram Altın (24 Ayar)", assetClass: "COMMODITY", market: "COMMODITY", currency: "TRY" },
  { symbol: "CEYREK-ALTIN", name: "Çeyrek Altın", assetClass: "COMMODITY", market: "COMMODITY", currency: "TRY" },
  { symbol: "YARIM-ALTIN", name: "Yarım Altın", assetClass: "COMMODITY", market: "COMMODITY", currency: "TRY" },
  { symbol: "TAM-ALTIN", name: "Tam Altın", assetClass: "COMMODITY", market: "COMMODITY", currency: "TRY" },
  { symbol: "CUMHURIYET-ALTIN", name: "Cumhuriyet (Ata) Altını", assetClass: "COMMODITY", market: "COMMODITY", currency: "TRY" },
  { symbol: "ALTIN-22-AYAR", name: "22 Ayar Altın Gram / Bilezik", assetClass: "COMMODITY", market: "COMMODITY", currency: "TRY" },
  { symbol: "GRAM-GUMUS", name: "Gram Gümüş", assetClass: "COMMODITY", market: "COMMODITY", currency: "TRY" },
  { symbol: "USD", name: "Amerikan Doları (USD/TRY)", assetClass: "FX", market: "FX", currency: "TRY" },
  { symbol: "EUR", name: "Euro (EUR/TRY)", assetClass: "FX", market: "FX", currency: "TRY" },
];
