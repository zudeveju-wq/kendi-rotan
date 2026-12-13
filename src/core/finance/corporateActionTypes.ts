import type { PortfolioTradeRecord } from "./portfolioTradeEngine";
import type { CurrencyCode, NumericString } from "./types";

export type CorporateActionKind = "bonus" | "split" | "rights";

export const CORPORATE_ACTION_MAX_PER_HOLDING = 100;
export const CORPORATE_ACTION_NOTE_MAX_LEN = 120;

export const CORPORATE_ACTION_ELIGIBLE_CLASSES = new Set<string>([
  "BIST",
  "US_EQUITY",
  "US",
  "ETF",
  "TR_ETF",
]);

/**
 * Kurumsal işlem (bedelsiz / bölünme / bedelli) uygulanabilir varlık sınıflarını kontrol eder.
 * Gerçek kod tabanı değerleri (`BIST`, `US_EQUITY`, `FUND`+`BYF`) ve kısa takma adlar (`US`, `ETF`, `TR_ETF`) desteklenir.
 */
export function isCorporateActionEligibleAssetClass(
  assetClass: string | undefined,
  subType?: string,
): boolean {
  if (!assetClass) return false;
  if (CORPORATE_ACTION_ELIGIBLE_CLASSES.has(assetClass)) return true;
  if (assetClass === "FUND" && subType === "BYF") return true;
  return false;
}

export interface CorporateActionRecord {
  id: string;
  kind: CorporateActionKind;
  effectiveDate: string;
  ratioNumerator: NumericString;
  ratioDenominator: NumericString;
  ratePct?: NumericString;
  subscriptionPrice?: NumericString;
  commission?: NumericString;
  usdTryRate?: NumericString;
  preQuantity: NumericString;
  postQuantity: NumericString;
  note?: string;
  appliedAt: string;
}

export interface CorporateActionInput {
  kind: CorporateActionKind;
  effectiveDate: string;
  ratioNumerator?: NumericString;
  ratioDenominator?: NumericString;
  ratePct?: NumericString;
  subscriptionPrice?: NumericString;
  commission?: NumericString;
  usdTryRate?: NumericString;
  note?: string;
}

export interface CorporateActionHoldingLike {
  id: string;
  symbol: string;
  assetClass: string;
  subType?: string;
  currency: CurrencyCode;
  quantity: NumericString;
  costTry: NumericString;
  marketValueTry: NumericString;
  unitPrice?: NumericString;
  fxAtTradeDate?: NumericString;
  costUsdHistorical?: NumericString;
  averageCostTry?: NumericString;
  averageCostUsdHistorical?: NumericString;
  realizedPnlTry?: NumericString;
  realizedPnlUsd?: NumericString;
  tradeDate?: string;
  trades?: PortfolioTradeRecord[];
  corporateActions?: CorporateActionRecord[];
  updatedAt?: string;
}

export interface CorporateActionPreview {
  kind: CorporateActionKind;
  effectiveDate: string;
  preQuantity: NumericString;
  postQuantity: NumericString;
  preAverageCost: NumericString;
  postAverageCost: NumericString;
  addedShares: NumericString;
  addedCostNative: NumericString;
  addedCostTry: NumericString;
  effectiveMultiplier: NumericString;
  ratioNumerator: NumericString;
  ratioDenominator: NumericString;
  eligibleQuantity: NumericString;
  isDuplicateWarning: boolean;
}

export interface CorporateActionApplyResult<T extends CorporateActionHoldingLike> {
  holding: T;
  action: CorporateActionRecord;
  preview: CorporateActionPreview;
}
