import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import {
  formatScale,
  requireNonNegativeDecimal,
  requirePositiveDecimal,
  requireUnitRate,
} from "./trValidation";
import type { NumericString } from "./types";

const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const MAX_COMMISSION_RATE = new Decimal("0.10");
const MAX_CEILING_DAYS = 30;

export interface IpoCeilingInput {
  symbol?: string;
  lotCount: DecimalInput;
  ipoPrice: DecimalInput;
  ceilingDays: number;
  dailyCeilingRate?: DecimalInput;
  commissionRate?: DecimalInput;
}

export interface IpoCeilingScenarioRow {
  day: number;
  label: string;
  ceilingPrice: NumericString;
  positionValueTry: NumericString;
  dailyGainTry: NumericString;
  grossProfitTry: NumericString;
  commissionTry: NumericString;
  netProfitTry: NumericString;
  cumulativeReturnPct: NumericString;
  netReturnPct: NumericString;
}

export interface IpoCeilingResult {
  symbol: string | null;
  lotCount: NumericString;
  ipoPrice: NumericString;
  dailyCeilingRatePct: NumericString;
  initialCostTry: NumericString;
  breakEvenDay: number | null;
  finalCeilingPrice: NumericString;
  finalPositionValueTry: NumericString;
  finalNetProfitTry: NumericString;
  scenarios: IpoCeilingScenarioRow[];
}

/**
 * Halka arz lot sayisi, arz fiyati ve tavan gun sayisina gore T+1..T+N senaryo tablosu uretir.
 * BIST gunluk %10 tavan zincirleme yuvarlamasini (2 ondalik) varsayilan olarak uygular.
 */
export function calculateIpoCeilingScenarios(
  input: IpoCeilingInput,
): IpoCeilingResult {
  const lotCount = requirePositiveDecimal(input.lotCount, "Lot adedi");
  const ipoPrice = requirePositiveDecimal(input.ipoPrice, "Halka arz fiyati");

  if (
    !Number.isInteger(input.ceilingDays) ||
    input.ceilingDays < 1 ||
    input.ceilingDays > MAX_CEILING_DAYS
  ) {
    throw new Error(`Tavan gun sayisi 1-${MAX_CEILING_DAYS} arasinda tam sayi olmalidir.`);
  }

  const dailyRate =
    input.dailyCeilingRate === undefined
      ? new Decimal("0.10")
      : requireUnitRate(input.dailyCeilingRate, "Gunluk tavan orani");

  const commissionRate =
    input.commissionRate === undefined
      ? new Decimal(0)
      : requireNonNegativeDecimal(input.commissionRate, "Komisyon orani");

  if (commissionRate.gt(MAX_COMMISSION_RATE)) {
    throw new Error("Komisyon orani %10'dan buyuk olamaz.");
  }

  const initialCost = lotCount.mul(ipoPrice);
  const buyCommission = initialCost.mul(commissionRate);
  const rateMultiplier = ONE.plus(dailyRate);

  const scenarios: IpoCeilingScenarioRow[] = [];
  let prevPrice = ipoPrice;
  let prevValue = initialCost;
  let breakEvenDay: number | null = null;

  for (let day = 1; day <= input.ceilingDays; day += 1) {
    const ceilingPrice = prevPrice
      .mul(rateMultiplier)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const positionValue = lotCount.mul(ceilingPrice);
    const dailyGain = positionValue.minus(prevValue);
    const grossProfit = positionValue.minus(initialCost);
    const sellCommission = positionValue.mul(commissionRate);
    const totalCommission = buyCommission.plus(sellCommission);
    const netProfit = grossProfit.minus(totalCommission);
    const cumulativeReturnPct = positionValue.div(initialCost).minus(ONE).mul(HUNDRED);
    const netReturnPct = netProfit.div(initialCost).mul(HUNDRED);

    if (breakEvenDay === null && netProfit.gt(0)) {
      breakEvenDay = day;
    }

    scenarios.push({
      day,
      label: `T+${day}`,
      ceilingPrice: formatScale(ceilingPrice, 2),
      positionValueTry: formatScale(positionValue, 2),
      dailyGainTry: formatScale(dailyGain, 2),
      grossProfitTry: formatScale(grossProfit, 2),
      commissionTry: formatScale(totalCommission, 2),
      netProfitTry: formatScale(netProfit, 2),
      cumulativeReturnPct: formatScale(cumulativeReturnPct, 2),
      netReturnPct: formatScale(netReturnPct, 2),
    });

    prevPrice = ceilingPrice;
    prevValue = positionValue;
  }

  const last = scenarios[scenarios.length - 1];

  return {
    symbol: input.symbol?.trim() ? input.symbol.trim().toUpperCase() : null,
    lotCount: formatScale(lotCount, 4),
    ipoPrice: formatScale(ipoPrice, 2),
    dailyCeilingRatePct: formatScale(dailyRate.mul(HUNDRED), 2),
    initialCostTry: formatScale(initialCost, 2),
    breakEvenDay,
    finalCeilingPrice: last.ceilingPrice,
    finalPositionValueTry: last.positionValueTry,
    finalNetProfitTry: last.netProfitTry,
    scenarios,
  };
}
