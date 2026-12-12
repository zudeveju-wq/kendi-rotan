import Decimal from "decimal.js";

Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalInput = Decimal.Value;

/** Verilen degeri guvenli Decimal nesnesine donusturur. */
export function toDecimal(value: DecimalInput): Decimal {
  return new Decimal(value);
}

/**
 * %4 kuralina gore FIRE hedefini hesaplar (varsayilan cekim orani: 0.04).
 * Sonuc 2 ondalik basamaga yuvarlanir.
 */
export function calculateFireTarget(
  annualExpense: DecimalInput,
  withdrawalRate: DecimalInput = "0.04",
): Decimal {
  const expense = toDecimal(annualExpense);
  const rate = toDecimal(withdrawalRate);

  if (expense.isNegative()) {
    throw new Error("Yillik gider negatif olamaz.");
  }
  if (rate.lte(0) || rate.gt(1)) {
    throw new Error("Cekim orani (0, 1] araliginda olmalidir.");
  }

  return expense.div(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Aylik tasarruf oranini yuzde (%) olarak hesaplar.
 * Gelir 0 veya negatifse 0 dondurur.
 */
export function calculateSavingsRate(
  income: DecimalInput,
  expense: DecimalInput,
): Decimal {
  const netIncome = toDecimal(income);
  const totalExpense = toDecimal(expense);

  if (totalExpense.isNegative()) {
    throw new Error("Gider negatif olamaz.");
  }
  if (netIncome.lte(0)) {
    return new Decimal(0);
  }

  return netIncome
    .minus(totalExpense)
    .div(netIncome)
    .mul(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Alim tarihindeki USD/TRY kuruyla tarihsel USD maliyetini hesaplar.
 */
export function calculateHistoricalUsdCost(
  tryAmount: DecimalInput,
  usdTryRateAtPurchase: DecimalInput,
): Decimal {
  const amount = toDecimal(tryAmount);
  const rate = toDecimal(usdTryRateAtPurchase);

  if (amount.isNegative()) {
    throw new Error("TL tutari negatif olamaz.");
  }
  if (rate.lte(0)) {
    throw new Error("USD/TRY kuru pozitif olmalidir.");
  }

  return amount.div(rate).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

export type {
  AnonymousDeviceSession,
  Asset,
  AssetMarket,
  BuyResult,
  BuySealInput,
  CostLot,
  CostMethod,
  CurrencyCode,
  FxRate,
  MarketQuote,
  MoneyDecimal,
  NumericString,
  PortfolioPosition,
  PositionBook,
  ReleasedCost,
  SellResult,
  Trade,
  TradeResult,
  TradeSide,
  Valuation,
} from "./types";

export {
  FX_SCALE,
  MONEY_SCALE,
  PERCENT_SCALE,
  QUANTITY_SCALE,
  createPositionBook,
  markToMarket,
  postTrade,
  recordBuy,
  recordSell,
  sealBuyCost,
  summarizePosition,
} from "./usdCostEngine";

export type { EntropySource } from "./anonymousSession";

export {
  createAnonymousSession,
  deriveVaultDeviceId,
  hashRecoveryCode,
  isValidDeviceId,
  isValidRecoveryCode,
  normalizeRecoveryCode,
  verifyRecoveryCode,
} from "./anonymousSession";

export type {
  FireProjectionInput,
  FireProjectionResult,
  FireTimelinePoint,
} from "./fireEngine";

export {
  FIRE_TIMELINE_MAX_YEARS,
  calculateFireProjection,
  generateFireTimeline,
  parseFiniteDecimal,
  resolveFireTimelineYears,
} from "./fireEngine";

export type {
  CashflowCategory,
  CashflowEntry,
  CashflowEntryInput,
  CashflowSummary,
  CashflowSummaryOptions,
  CashflowType,
  CashflowTypeInput,
  ExpenseCategory,
  IncomeCategory,
  MonthlyCashflowSummary,
} from "./cashflowEngine";

export {
  AUTO_FIXED_EXPENSE_CATEGORIES,
  AUTO_FIXED_INCOME_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  createCashflowEntry,
  groupCashflowsByMonth,
  inferAutoFixedCashflowPreset,
  isIncomeFlowType,
  isValidIsoDate,
  normalizeCashflowType,
  resolveCashflowCategory,
  summarizeCashflows,
} from "./cashflowEngine";

export type {
  ChartPoint,
  LockedActiveChartSeries,
  LockedChartSeriesDataPoint,
  PortfolioSnapshotInput,
  PreparedChartSeries,
  RawSeriesPoint,
  SvgCoordinate,
  SvgLineGeometry,
} from "./chartSeries";

export {
  buildCashflowComparisonSeries,
  buildFireProgressSeries,
  buildPortfolioSeries,
  computeSvgLineGeometry,
  lockActiveChartSeries,
  sanitizeSeriesPoints,
} from "./chartSeries";

export {
  PRIVACY_MASK,
  formatApproxTry,
  formatApproxUsd,
  formatAxisQuote,
  formatMoney,
  formatPercentageMetric,
  formatSignedTrPercent,
  formatQuotePrice,
  formatUnitPrice,
  maskSensitiveValue,
  quoteFractionDigits,
  unitPriceFractionDigits,
} from "./privacyMask";

export type {
  AssetAllocationItem,
  AssetClass,
  AssetClassMetadata,
  AssetHolding,
  AssetHoldingInput,
  AssetSubType,
  FundSubType,
  PortfolioAllocationSummary,
  QuoteSourceType,
  SubTypeAllocationItem,
  TlSubType,
} from "./assetClasses";

export {
  ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  FUND_SUB_TYPES,
  FUND_SUB_TYPE_LABELS,
  TL_SUB_TYPES,
  TL_SUB_TYPE_LABELS,
  buildAssetAllocationSeries,
  createAssetHolding,
  getAssetClassMetadata,
  summarizeAssetAllocation,
} from "./assetClasses";

export type {
  DividendMonthBreakdown,
  DividendRecord,
  DividendRecordInput,
  DividendSummary,
  DividendSummaryOptions,
  DividendSymbolBreakdown,
} from "./dividendEngine";

export {
  calculateDividendYield,
  createDividendRecord,
  summarizeDividends,
} from "./dividendEngine";

export type {
  BesContributionCalculation,
  BesContributionInput,
  BesContributionRecord,
  BesContributionRecordInput,
  BesPortfolioSummary,
  BesPortfolioSummaryOptions,
  BesYearSummary,
} from "./besEngine";

export {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  BES_2026_ANNUAL_STATE_MATCH_CAP,
  BES_2026_MONTHLY_GROSS_MIN_WAGE,
  BES_STATE_MATCH_RATE,
  calculateBesContribution,
  createBesContributionRecord,
  getBesVestingRate,
  summarizeBesPortfolio,
} from "./besEngine";

export type {
  CpiSeriesPoint,
  RealPortfolioReturnInput,
  RealPortfolioReturnResult,
} from "./cpiRealReturnEngine";

export {
  calculateInflationFromCpiIndex,
  calculateRealPortfolioReturn,
  calculateRealReturnRate,
  compoundMonthlyInflation,
} from "./cpiRealReturnEngine";

export * from "./importEngine";

export type {
  IpoCeilingInput,
  IpoCeilingResult,
  IpoCeilingScenarioRow,
} from "./ipoCeilingEngine";

export { calculateIpoCeilingScenarios } from "./ipoCeilingEngine";

export type {
  ChartTimeframe,
  ChartViewMode,
  OhlcPoint,
} from "./marketChartData";

export {
  CHART_INTERVAL_LABELS,
  CHART_TIMEFRAMES,
  CHART_VIEW_MODES,
  buildCryptoHistory,
  buildPortfolioValueHistory,
  chartSeriesPriceFormat,
  quotePeriodChangePct,
  updateLatestCandle,
} from "./marketChartData";

export type {
  FinancialXRayInput,
  FinancialXRayResult,
} from "./financialXRay";

export { calculateFinancialXRay } from "./financialXRay";

export * from "./quickEntry";

export type {
  ApplyMarketPricesResult,
  LookupMarketName,
  MarketPriceQuote,
  UnmatchedLookupTarget,
  ValuationHoldingLike,
} from "./marketValuation";

export {
  applyMarketPricesToHoldings,
  displayAssetCode,
  isSyntheticNonMarketSymbol,
  lockedQuoteCurrency,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  stripCryptoUsdtSuffix,
} from "./marketValuation";

export type {
  LegacyHoldingSeedInput,
  PortfolioTradeInput,
  PortfolioTradeRecord,
  PortfolioTradeReplayResult,
} from "./portfolioTradeEngine";

export {
  buildOpeningSeedTrade,
  previewTradeImpact,
  reconcileOpenCost,
  replayHoldingTrades,
} from "./portfolioTradeEngine";

export type {
  CategoryBreakdownItem,
  RecurringAmountRevision,
  RecurringAmountRevisionInput,
  RecurringCashflowTemplate,
  RecurringCashflowTemplateInput,
} from "./recurringCashflowEngine";

export {
  applyRecurringTemplateRevision,
  buildCategoryBreakdown,
  createRecurringTemplate,
  enumerateYearMonths,
  getDaysInMonth,
  isValidYearMonth,
  materializeRecurringForMonth,
  mergeManualAndRecurringCashflows,
  resolveTemplateAmountForMonth,
  shiftYearMonth,
} from "./recurringCashflowEngine";

export type { BesHoldingLike, BesNetWorthBreakdown, BesStateFundBreakdownItem } from "./besStateContribution";
export {
  BEFAS_STATE_CONTRIBUTION_CODES,
  calculateBesNetWorthBreakdown,
  isBefasStateContributionFund,
  isBesHolding,
} from "./besStateContribution";
export type { ConsolidatedHolding, GroupableHoldingLike, PortfolioHoldingGroup, PortfolioSortKey } from "./portfolioGrouping";
export { consolidateHoldingsBySymbol, groupPortfolioHoldings } from "./portfolioGrouping";
export * from "./portfolioHistoryEngine";
export * from "./portfolioCurveMetrics";
export * from "./besContractEngine";
export * from "./dailyPerformanceEngine";
export * from "./customPortfolios";
export * from "./importAssetMeta";
export * from "./csvTradeGrouping";
export * from "./cpiFallbackSeries";
export * from "./cpiPurchasingPower";
export * from "./benchmarkComparisonEngine";
export * from "./benchmarkRanges";
export * from "./termDepositTypes";
export * from "./termDepositEngine";
