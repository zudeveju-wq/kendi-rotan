import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { canonicalLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import type { AssetClass, CurrencyCode } from "@/core/finance";
import { calculateShareQuantityFromTryAmount } from "@/core/finance/besAllocationBasket";

export function getTodayIso(): string {
  return getTodayIsoDate();
}

export function defaultCurrencyForClass(assetClass: AssetClass): CurrencyCode {
  return assetClass === "US_EQUITY" || assetClass === "EUROBOND" || assetClass === "CRYPTO"
    ? "USD"
    : "TRY";
}

export function resolveTradeQuantity(
  mode: "quantity" | "amount",
  quantityRaw: string,
  amountRaw: string,
  priceRaw: string,
): string {
  if (mode === "quantity") return quantityRaw;
  try {
    const amountValue = canonicalLocaleDecimal(amountRaw);
    const priceValue = canonicalLocaleDecimal(priceRaw);
    if (!amountValue.trim() || !priceValue.trim()) return "";
    return calculateShareQuantityFromTryAmount(amountValue, priceValue);
  } catch {
    return "";
  }
}
