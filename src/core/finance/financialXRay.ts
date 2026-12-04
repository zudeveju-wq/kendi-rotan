import Decimal from "decimal.js";
import { calculateRealReturnRate } from "./cpiRealReturnEngine";
import type { DecimalInput } from "./index";
import type { NumericString } from "./types";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export interface FinancialXRayInput {
  totalPortfolioTry: DecimalInput;
  totalCostTry: DecimalInput;
  usdTryRate: DecimalInput;
  annualInflationPct: DecimalInput;
  fireTargetTry: DecimalInput;
  fireProgressPct: NumericString;
  fireYearsPart: number | null;
  fireMonthsPart: number | null;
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
  beatInflation: boolean;
  fireRunwayLabel: string;
  fireProgressPct: NumericString;
  calmStatusMessage: string;
}

/**
 * Calm Fintech "Finansal Rontgen" metriklerini Decimal hassasiyetiyle hesaplar:
 * Net Varlik, TUFE & USD Reel Getiri, Kendi Katkin vs. Piyasa Buyumesi ve FIRE Pisti.
 */
export function calculateFinancialXRay(input: FinancialXRayInput): FinancialXRayResult {
  const netWorthDec = Decimal.max(ZERO, new Decimal(input.totalPortfolioTry));
  const costDec = Decimal.max(ZERO, new Decimal(input.totalCostTry));
  const usdRateDec = new Decimal(input.usdTryRate);
  const netWorthUsdDec = usdRateDec.gt(0) ? netWorthDec.div(usdRateDec) : ZERO;

  const marketGrowthDec = netWorthDec.minus(costDec);

  let ownShareDec = ZERO;
  let marketShareDec = ZERO;
  if (netWorthDec.gt(0)) {
    ownShareDec = Decimal.min(HUNDRED, costDec.div(netWorthDec).mul(HUNDRED));
    marketShareDec = HUNDRED.minus(ownShareDec);
  }

  let nominalReturnDec = ZERO;
  if (costDec.gt(0)) {
    nominalReturnDec = marketGrowthDec.div(costDec).mul(HUNDRED);
  }

  const cpiRealReturnPct = calculateRealReturnRate(
    nominalReturnDec.lt("-99.99") ? "-99.99" : nominalReturnDec,
    input.annualInflationPct,
  );

  // USD bazli reel getiri (yaklasik TL/USD kur degisimi arindirmasi yerine baz maliyet karsilastirmasi)
  const usdCostApprox = usdRateDec.gt(0) ? costDec.div(usdRateDec.mul("0.88")) : ZERO;
  const usdRealReturnDec =
    usdCostApprox.gt(0) && netWorthUsdDec.gt(0)
      ? netWorthUsdDec.minus(usdCostApprox).div(usdCostApprox).mul(HUNDRED)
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
    beatInflation,
    fireRunwayLabel,
    fireProgressPct: input.fireProgressPct,
    calmStatusMessage,
  };
}
