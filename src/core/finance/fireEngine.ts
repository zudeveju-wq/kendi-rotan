import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import type { NumericString } from "./types";

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const TWELVE = new Decimal(12);
const HUNDRED = new Decimal(100);
const DEFAULT_WITHDRAWAL_RATE = new Decimal("0.04");
const DEFAULT_MAX_MONTHS = 1200; // 100 yil
export const FIRE_TIMELINE_MAX_YEARS = 50;

/**
 * Hedef sure (ay) bilgisinden projeksiyon grafiginin uzatilacagi gercek yil sayisini hesaplar.
 * Ornegin 14 Yil 5 Ay (173 ay) -> 15 yil; guvenli ust sinir 50 yil.
 */
export function resolveFireTimelineYears(
  monthsToFire: number | null,
  yearsHorizon?: number,
): number {
  const targetYears =
    yearsHorizon ??
    (monthsToFire !== null ? Math.max(1, Math.ceil(monthsToFire / 12)) : 10);
  return Math.min(Math.max(1, Math.floor(targetYears)), FIRE_TIMELINE_MAX_YEARS);
}

export interface FireProjectionInput {
  annualExpense?: DecimalInput;
  monthlyExpense?: DecimalInput;
  currentPortfolio: DecimalInput;
  monthlyContribution: DecimalInput;
  monthlyIncome?: DecimalInput;
  withdrawalRate?: DecimalInput;
  /** Yillik nominal getiri orani (orn. "0.10" = %10). */
  expectedAnnualReturn?: DecimalInput;
  /** Yillik beklenen enflasyon orani (orn. "0.04" = %4). */
  expectedAnnualInflation?: DecimalInput;
  /** Dogrudan reel yillik getiri orani; verilirse nominal/enflasyon yerine kullanilir. */
  expectedRealReturn?: DecimalInput;
  maxProjectionMonths?: number;
}

export interface FireTimelinePoint {
  monthIndex: number;
  yearLabel: string;
  portfolioValue: NumericString;
  fireTarget: NumericString;
  totalContributed: NumericString;
}

export interface FireProjectionResult {
  fireTarget: NumericString;
  annualExpense: NumericString;
  monthlyExpense: NumericString;
  currentPortfolio: NumericString;
  remainingAmount: NumericString;
  progressPct: NumericString;
  savingsRatePct: NumericString;
  effectiveRealAnnualReturn: NumericString;
  isReached: boolean;
  reachable: boolean;
  monthsToFire: number | null;
  yearsToFire: NumericString | null;
  yearsPart: number | null;
  monthsPart: number | null;
  projectedFinalPortfolio: NumericString;
}

/**
 * Verilen girdiyi sonlu bir Decimal degerine cevirir; gecersizse hata firlatir.
 */
export function parseFiniteDecimal(value: DecimalInput, fieldName: string): Decimal {
  if (typeof value === "string" && value.trim() === "") {
    throw new Error(`${fieldName} bos olamaz.`);
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error(`${fieldName} gecerli bir sayi olmalidir.`);
  }
  let parsed: Decimal;
  try {
    parsed = new Decimal(value);
  } catch {
    throw new Error(`${fieldName} gecerli bir sayi olmalidir.`);
  }
  if (!parsed.isFinite()) {
    throw new Error(`${fieldName} sonlu bir sayi olmalidir.`);
  }
  return parsed;
}

function resolveAnnualAndMonthlyExpense(input: FireProjectionInput): {
  annual: Decimal;
  monthly: Decimal;
} {
  const hasAnnual = input.annualExpense !== undefined;
  const hasMonthly = input.monthlyExpense !== undefined;

  if (!hasAnnual && !hasMonthly) {
    throw new Error("Yillik veya aylik gider belirtilmelidir.");
  }

  if (hasAnnual) {
    const annual = parseFiniteDecimal(input.annualExpense!, "Yillik gider");
    if (annual.lte(ZERO)) {
      throw new Error("Yillik gider sifirdan buyuk olmalidir.");
    }
    const monthly = annual.div(TWELVE);
    return { annual, monthly };
  }

  const monthly = parseFiniteDecimal(input.monthlyExpense!, "Aylik gider");
  if (monthly.lte(ZERO)) {
    throw new Error("Aylik gider sifirdan buyuk olmalidir.");
  }
  return { annual: monthly.mul(TWELVE), monthly };
}

function resolveRealAnnualReturn(input: FireProjectionInput): Decimal {
  if (input.expectedRealReturn !== undefined) {
    const real = parseFiniteDecimal(input.expectedRealReturn, "Reel getiri orani");
    if (real.lte(-1) || real.gt(5)) {
      throw new Error("Reel getiri orani (-1, 5] araliginda olmalidir.");
    }
    return real;
  }

  const nominal =
    input.expectedAnnualReturn !== undefined
      ? parseFiniteDecimal(input.expectedAnnualReturn, "Nominal getiri orani")
      : ZERO;
  if (nominal.lte(-1) || nominal.gt(5)) {
    throw new Error("Nominal getiri orani (-1, 5] araliginda olmalidir.");
  }

  const inflation =
    input.expectedAnnualInflation !== undefined
      ? parseFiniteDecimal(input.expectedAnnualInflation, "Enflasyon orani")
      : ZERO;
  if (inflation.lte(-1) || inflation.gt(5)) {
    throw new Error("Enflasyon orani (-1, 5] araliginda olmalidir.");
  }

  // Fisher denklemi: (1 + nominal) / (1 + enflasyon) - 1
  return ONE.plus(nominal).div(ONE.plus(inflation)).minus(ONE);
}

function computeMonthlyReturnRate(annualRealReturn: Decimal): Decimal {
  if (annualRealReturn.isZero()) {
    return ZERO;
  }
  // Bilesik aylik getiri: (1 + r)^(1/12) - 1
  return ONE.plus(annualRealReturn).pow(ONE.div(TWELVE)).minus(ONE);
}

function computeFireSavingsRate(
  input: FireProjectionInput,
  monthlyExpense: Decimal,
  monthlyContribution: Decimal,
): Decimal {
  if (input.monthlyIncome !== undefined) {
    const income = parseFiniteDecimal(input.monthlyIncome, "Aylik gelir");
    if (income.isNegative()) {
      throw new Error("Aylik gelir negatif olamaz.");
    }
    if (income.lte(ZERO)) {
      return ZERO;
    }
    return income
      .minus(monthlyExpense)
      .div(income)
      .mul(HUNDRED)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  const impliedIncome = monthlyContribution.plus(monthlyExpense);
  if (impliedIncome.lte(ZERO)) {
    return ZERO;
  }
  return monthlyContribution
    .div(impliedIncome)
    .mul(HUNDRED)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * FIRE hedefini, tasarruf oranini ve tahmini ulasim suresini decimal.js ile hesaplar.
 */
export function calculateFireProjection(input: FireProjectionInput): FireProjectionResult {
  const { annual: annualExpense, monthly: monthlyExpense } = resolveAnnualAndMonthlyExpense(input);
  const currentPortfolio = parseFiniteDecimal(input.currentPortfolio, "Mevcut portfoy");
  const monthlyContribution = parseFiniteDecimal(input.monthlyContribution, "Aylik katki");

  if (currentPortfolio.isNegative()) {
    throw new Error("Mevcut portfoy negatif olamaz.");
  }
  if (monthlyContribution.isNegative()) {
    throw new Error("Aylik katki negatif olamaz.");
  }

  const withdrawalRate =
    input.withdrawalRate !== undefined
      ? parseFiniteDecimal(input.withdrawalRate, "Cekim orani")
      : DEFAULT_WITHDRAWAL_RATE;
  if (withdrawalRate.lte(ZERO) || withdrawalRate.gt(ONE)) {
    throw new Error("Cekim orani (0, 1] araliginda olmalidir.");
  }

  const maxMonths = input.maxProjectionMonths ?? DEFAULT_MAX_MONTHS;
  if (!Number.isInteger(maxMonths) || maxMonths < 1 || maxMonths > 2400) {
    throw new Error("Maksimum projeksiyon suresi 1-2400 ay araliginda tam sayi olmalidir.");
  }

  const realAnnualReturn = resolveRealAnnualReturn(input);
  const monthlyRate = computeMonthlyReturnRate(realAnnualReturn);
  const fireTarget = annualExpense.div(withdrawalRate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const savingsRatePct = computeFireSavingsRate(input, monthlyExpense, monthlyContribution);

  const remaining = Decimal.max(ZERO, fireTarget.minus(currentPortfolio));
  const progressPct = currentPortfolio
    .div(fireTarget)
    .mul(HUNDRED)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  if (currentPortfolio.gte(fireTarget)) {
    return {
      fireTarget: fireTarget.toFixed(2),
      annualExpense: annualExpense.toFixed(2),
      monthlyExpense: monthlyExpense.toFixed(2),
      currentPortfolio: currentPortfolio.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      remainingAmount: "0.00",
      progressPct: progressPct.toFixed(2),
      savingsRatePct: savingsRatePct.toFixed(2),
      effectiveRealAnnualReturn: realAnnualReturn.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
      isReached: true,
      reachable: true,
      monthsToFire: 0,
      yearsToFire: "0.00",
      yearsPart: 0,
      monthsPart: 0,
      projectedFinalPortfolio: currentPortfolio.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    };
  }

  if (monthlyContribution.isZero() && monthlyRate.lte(ZERO)) {
    return {
      fireTarget: fireTarget.toFixed(2),
      annualExpense: annualExpense.toFixed(2),
      monthlyExpense: monthlyExpense.toFixed(2),
      currentPortfolio: currentPortfolio.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      remainingAmount: remaining.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      progressPct: progressPct.toFixed(2),
      savingsRatePct: savingsRatePct.toFixed(2),
      effectiveRealAnnualReturn: realAnnualReturn.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
      isReached: false,
      reachable: false,
      monthsToFire: null,
      yearsToFire: null,
      yearsPart: null,
      monthsPart: null,
      projectedFinalPortfolio: currentPortfolio.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    };
  }

  let balance = currentPortfolio;
  let reachedMonth: number | null = null;

  for (let month = 1; month <= maxMonths; month += 1) {
    balance = balance.mul(ONE.plus(monthlyRate)).plus(monthlyContribution);
    if (balance.gte(fireTarget)) {
      reachedMonth = month;
      break;
    }
  }

  const reachable = reachedMonth !== null;
  const yearsToFire =
    reachedMonth !== null
      ? new Decimal(reachedMonth).div(TWELVE).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
      : null;

  return {
    fireTarget: fireTarget.toFixed(2),
    annualExpense: annualExpense.toFixed(2),
    monthlyExpense: monthlyExpense.toFixed(2),
    currentPortfolio: currentPortfolio.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    remainingAmount: remaining.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    progressPct: progressPct.toFixed(2),
    savingsRatePct: savingsRatePct.toFixed(2),
    effectiveRealAnnualReturn: realAnnualReturn.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
    isReached: false,
    reachable,
    monthsToFire: reachedMonth,
    yearsToFire,
    yearsPart: reachedMonth !== null ? Math.floor(reachedMonth / 12) : null,
    monthsPart: reachedMonth !== null ? reachedMonth % 12 : null,
    projectedFinalPortfolio: balance.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
  };
}

/**
 * FIRE portfoy buyume zaman serisini yillik adimlarla uretir.
 */
export function generateFireTimeline(
  input: FireProjectionInput,
  yearsHorizon?: number,
): FireTimelinePoint[] {
  const projection = calculateFireProjection(input);
  const { annual: annualExpense } = resolveAnnualAndMonthlyExpense(input);
  const withdrawalRate =
    input.withdrawalRate !== undefined
      ? parseFiniteDecimal(input.withdrawalRate, "Cekim orani")
      : DEFAULT_WITHDRAWAL_RATE;
  const fireTarget = annualExpense.div(withdrawalRate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const realAnnualReturn = resolveRealAnnualReturn(input);
  const monthlyRate = computeMonthlyReturnRate(realAnnualReturn);
  const monthlyContribution = parseFiniteDecimal(input.monthlyContribution, "Aylik katki");
  const initialPortfolio = parseFiniteDecimal(input.currentPortfolio, "Mevcut portfoy");

  const clampedYears = resolveFireTimelineYears(projection.monthsToFire, yearsHorizon);

  const points: FireTimelinePoint[] = [
    {
      monthIndex: 0,
      yearLabel: "Baslangic",
      portfolioValue: initialPortfolio.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      fireTarget: fireTarget.toFixed(2),
      totalContributed: initialPortfolio.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    },
  ];

  let balance = initialPortfolio;
  let contributed = initialPortfolio;

  for (let year = 1; year <= clampedYears; year += 1) {
    for (let m = 0; m < 12; m += 1) {
      balance = balance.mul(ONE.plus(monthlyRate)).plus(monthlyContribution);
      contributed = contributed.plus(monthlyContribution);
    }
    points.push({
      monthIndex: year * 12,
      yearLabel: `${year}. Yil`,
      portfolioValue: balance.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      fireTarget: fireTarget.toFixed(2),
      totalContributed: contributed.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    });
  }

  return points;
}
