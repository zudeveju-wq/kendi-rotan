import Decimal from "decimal.js";
import { calculateRealReturnRate } from "./cpiRealReturnEngine";
import type { PortfolioDailyPerformanceSummary } from "./dailyPerformanceEngine";
import type { DecimalInput } from "./index";
import { summarizeActiveDebts } from "./debtEngine";
import type { DebtRecord } from "./debtTypes";
import { summarizeActiveTermDeposits } from "./termDepositEngine";
import type { TermDepositFxRates, TermDepositRecord } from "./termDepositTypes";
import type { CurrencyCode, NumericString } from "./types";

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);

export interface FinancialXRayInput {
  totalPortfolioTry: DecimalInput;
  totalCostTry: DecimalInput;
  totalCostUsdHistorical?: DecimalInput;
  usdTryRate: DecimalInput;
  annualInflationPct: DecimalInput;
  fireTargetTry: DecimalInput;
  fireProgressPct: NumericString;
  fireYearsPart: number | null;
  fireMonthsPart: number | null;
  dailyPerformance?: PortfolioDailyPerformanceSummary | null;
  termDeposits?: ReadonlyArray<TermDepositRecord>;
  debts?: ReadonlyArray<DebtRecord>;
  includeDebtsInNetWorth?: boolean;
  asOfDate?: string;
  fxRates?: TermDepositFxRates;
}

export interface FinancialXRayResult {
  netWorthTry: NumericString;
  netWorthUsd: NumericString;
  ownContributionTry: NumericString;
  marketGrowthTry: NumericString;
  ownContributionSharePct: NumericString;
  marketGrowthSharePct: NumericString;
  nominalReturnPct: NumericString;
  cpiRealReturnPct: NumericString;
  usdRealReturnPct: NumericString;
  annualInflationPct: NumericString;
  purchasingPowerTry: NumericString;
  purchasingPowerErosionTry: NumericString;
  inflationBreakevenTry: NumericString;
  inflationGapTry: NumericString;
  beatInflation: boolean;
  fireRunwayLabel: string;
  fireProgressPct: NumericString;
  calmStatusMessage: string;
  dailyPerformance: PortfolioDailyPerformanceSummary | null;
  termDepositTotalTry: NumericString;
  termDepositActiveCount: number;
  termDepositMaturityNetInterestTry: NumericString;
  termDepositMissingFxCurrencies: CurrencyCode[];
  grossWorthTry: NumericString;
  deductedDebtTry: NumericString;
  debtTotalRemainingTry: NumericString;
  debtActiveCount: number;
  debtMissingFxCurrencies: CurrencyCode[];
}

/**
 * Calm Fintech "Finansal Rontgen" metriklerini Decimal hassasiyetiyle hesaplar:
 * Net Varlik, TUFE & USD Reel Getiri, Kendi Katkin vs. Piyasa Buyumesi ve FIRE Pisti.
 */
export function calculateFinancialXRay(input: FinancialXRayInput): FinancialXRayResult {
  const usdRateDec = new Decimal(input.usdTryRate);
  const tdSummary =
    input.termDeposits && input.termDeposits.length > 0 && input.asOfDate
      ? summarizeActiveTermDeposits(
          input.termDeposits,
          input.asOfDate,
          input.fxRates,
          input.usdTryRate,
        )
      : null;
  const tdValueDec = tdSummary ? new Decimal(tdSummary.totalValueTry) : ZERO;
  const tdPrincipalDec = tdSummary ? new Decimal(tdSummary.totalPrincipalTry) : ZERO;
  const grossWorthDec = Decimal.max(ZERO, new Decimal(input.totalPortfolioTry)).plus(tdValueDec);
  const debtSummary =
    input.debts && input.debts.length > 0
      ? summarizeActiveDebts(input.debts, input.fxRates, input.usdTryRate)
      : null;
  const deductedDebtDec =
    debtSummary && input.includeDebtsInNetWorth !== false
      ? new Decimal(debtSummary.deductedRemainingTry)
      : ZERO;
  const netWorthDec = grossWorthDec.minus(deductedDebtDec);
  const costDec = Decimal.max(ZERO, new Decimal(input.totalCostTry)).plus(tdPrincipalDec);
  const netWorthUsdDec = usdRateDec.gt(0) ? netWorthDec.div(usdRateDec) : ZERO;

  const marketGrowthDec = grossWorthDec.minus(costDec);

  let ownShareDec = ZERO;
  let marketShareDec = ZERO;
  if (grossWorthDec.gt(0)) {
    ownShareDec = Decimal.min(HUNDRED, costDec.div(grossWorthDec).mul(HUNDRED));
    marketShareDec = HUNDRED.minus(ownShareDec);
  }

  let nominalReturnDec = ZERO;
  if (costDec.gt(0)) {
    nominalReturnDec = marketGrowthDec.div(costDec).mul(HUNDRED);
  }

  const inflationDec = new Decimal(input.annualInflationPct);
  const inflationFactor = ONE.plus(inflationDec.div(HUNDRED));
  const safeInflationFactor = inflationFactor.gt(ZERO) ? inflationFactor : ONE;

  // Mevcut net varlığın 1 yıl önceki alım gücü karşılığı ve enflasyon kaynaklı erime
  const purchasingPowerDec = netWorthDec.div(safeInflationFactor);
  const purchasingPowerErosionDec = Decimal.max(ZERO, netWorthDec.minus(purchasingPowerDec));

  // Yatırılan anaparanın enflasyonu yakalaması için gereken tutar ve gerçek (reel) tutar farkı
  const inflationBreakevenDec = costDec.mul(safeInflationFactor);
  const inflationGapDec = costDec.gt(ZERO) ? netWorthDec.minus(inflationBreakevenDec) : ZERO;

  const cpiRealReturnPct = calculateRealReturnRate(
    nominalReturnDec.lt("-99.99") ? "-99.99" : nominalReturnDec,
    inflationDec,
  );

  // Gercek tarihsel USD maliyet verildiyse dogrudan kullan; yoksa yaklasik 0.88 fallback'ini koru
  let usdCostBase = ZERO;
  if (
    input.totalCostUsdHistorical !== undefined &&
    input.totalCostUsdHistorical !== null &&
    String(input.totalCostUsdHistorical).trim() !== ""
  ) {
    const histDec = new Decimal(input.totalCostUsdHistorical);
    if (histDec.isFinite() && histDec.gt(0)) {
      usdCostBase = histDec;
    }
  }
  if (usdCostBase.lte(0) && usdRateDec.gt(0)) {
    usdCostBase = costDec.div(usdRateDec.mul("0.88"));
  }
  const usdRealReturnDec =
    usdCostBase.gt(0) && netWorthUsdDec.gt(0)
      ? netWorthUsdDec.minus(usdCostBase).div(usdCostBase).mul(HUNDRED)
      : ZERO;

  const beatInflation = new Decimal(cpiRealReturnPct).gt(0);

  let fireRunwayLabel = "Hesaplanamıyor";
  if (new Decimal(input.fireProgressPct).gte(100)) {
    fireRunwayLabel = "FIRE Hedefine Ulaşıldı";
  } else if (input.fireYearsPart !== null) {
    fireRunwayLabel = `${input.fireYearsPart} Yıl ${input.fireMonthsPart ?? 0} Ay`;
  }

  const calmStatusMessage = beatInflation
    ? "Portföyünüz enflasyonun üzerinde reel büyüme üretiyor."
    : "Tasarruf disiplininiz sürüyor; uzun vadeli dağılımınız korunuyor.";

  return {
    netWorthTry: netWorthDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    netWorthUsd: netWorthUsdDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    ownContributionTry: costDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    marketGrowthTry: marketGrowthDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    ownContributionSharePct: ownShareDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    marketGrowthSharePct: marketShareDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    nominalReturnPct: nominalReturnDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    cpiRealReturnPct: new Decimal(cpiRealReturnPct).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    usdRealReturnPct: usdRealReturnDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    annualInflationPct: inflationDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    purchasingPowerTry: purchasingPowerDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    purchasingPowerErosionTry: purchasingPowerErosionDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    inflationBreakevenTry: inflationBreakevenDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    inflationGapTry: inflationGapDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    beatInflation,
    fireRunwayLabel,
    fireProgressPct: input.fireProgressPct,
    calmStatusMessage,
    dailyPerformance: input.dailyPerformance ?? null,
    termDepositTotalTry: tdSummary ? tdSummary.totalValueTry : "0.00",
    termDepositActiveCount: tdSummary ? tdSummary.activeCount : 0,
    termDepositMaturityNetInterestTry: tdSummary ? tdSummary.totalMaturityNetInterestTry : "0.00",
    termDepositMissingFxCurrencies: tdSummary ? tdSummary.missingFxCurrencies : [],
    grossWorthTry: grossWorthDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    deductedDebtTry: deductedDebtDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    debtTotalRemainingTry: debtSummary ? debtSummary.totalRemainingTry : "0.00",
    debtActiveCount: debtSummary ? debtSummary.activeCount : 0,
    debtMissingFxCurrencies: debtSummary ? debtSummary.missingFxCurrencies : [],
  };
}
