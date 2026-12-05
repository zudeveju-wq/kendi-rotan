import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import {
  calculateFireProjection,
  parseFiniteDecimal,
  type FireProjectionInput,
} from "./fireEngine";
import type { NumericString } from "./types";

const HUNDRED = new Decimal(100);
const TWELVE = new Decimal(12);
const ZERO = new Decimal(0);

export const FIRE_EXTRA_SAVINGS_STEP = "1000";
export const FIRE_EXTRA_SAVINGS_MAX_STEPS = 50;
export const FIRE_RETURN_MIN_PCT = "2";
export const FIRE_RETURN_STEP_PCT = "0.5";
export const FIRE_RETURN_MAX_STEPS = 26;

const MILESTONES = [
  { pct: "25", ratio: "0.25" },
  { pct: "50", ratio: "0.50" },
  { pct: "75", ratio: "0.75" },
  { pct: "100", ratio: "1" },
] as const;

export type FireMilestonePct = (typeof MILESTONES)[number]["pct"];

export interface FireMilestone {
  pct: FireMilestonePct;
  targetAmount: NumericString;
  completionPct: NumericString;
  isCompleted: boolean;
  reachable: boolean;
  monthsRemaining: number | null;
  yearsPart: number | null;
  monthsPart: number | null;
  estimatedYear: number | null;
  horizonLabel: string;
}

export interface FireMilestonePlan {
  milestones: FireMilestone[];
  fireTarget: NumericString;
  monthsToFire: number | null;
  horizonLabel: string;
  estimatedYear: number | null;
}

export interface FireWhatIfComparison {
  baselineMonths: number | null;
  simulatedMonths: number | null;
  savedMonths: number | null;
  savedLabel: string;
  simulatedHorizonLabel: string;
  simulatedEstimatedYear: number | null;
  plan: FireMilestonePlan;
  simulatedPlan: FireMilestonePlan;
}

function splitMonths(total: Decimal): { years: Decimal; months: Decimal } {
  const years = total.div(TWELVE).floor();
  return { years, months: total.minus(years.mul(TWELVE)) };
}

function joinYearMonth(years: Decimal, months: Decimal): string {
  const parts: string[] = [];
  if (years.gt(ZERO)) {
    parts.push(`${years.toFixed(0)} Yıl`);
  }
  if (months.gt(ZERO)) {
    parts.push(`${months.toFixed(0)} Ay`);
  }
  return parts.join(" ");
}

/**
 * Kalan ay sayisini "2 Yıl 4 Ay" biciminde yazar.
 */
export function formatFireHorizon(months: number | null): string {
  if (months === null) {
    return "Ulaşılamaz";
  }
  if (months === 0) {
    return "Ulaşıldı";
  }
  const split = splitMonths(new Decimal(months));
  return joinYearMonth(split.years, split.months);
}

/**
 * Iki FIRE suresi arasindaki farki "2 Yıl 4 Ay daha erken" biciminde yazar.
 */
export function formatFireTimeSaved(
  baselineMonths: number | null,
  simulatedMonths: number | null,
): string {
  if (baselineMonths === null && simulatedMonths === null) {
    return "Ulaşılamaz";
  }
  if (baselineMonths === null) {
    return "Mevcut planla ulaşılamaz";
  }
  if (simulatedMonths === null) {
    return "Bu varsayımla ulaşılamaz";
  }

  const saved = new Decimal(baselineMonths).minus(simulatedMonths);
  if (saved.isZero()) {
    return "Aynı süre";
  }

  const split = splitMonths(saved.abs());
  const span = joinYearMonth(split.years, split.months);
  return `${span} ${saved.gt(ZERO) ? "daha erken" : "daha geç"}`;
}

function arrivalYear(asOfIsoDate: string, months: number): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOfIsoDate);
  if (!match) {
    throw new Error("Tarih YYYY-MM-DD biciminde olmalidir.");
  }
  const year = new Decimal(match[1]);
  const month = new Decimal(match[2]);
  if (month.lt(1) || month.gt(12)) {
    throw new Error("Tarih gecersiz.");
  }
  const index = year.mul(TWELVE).plus(month.minus(1)).plus(months);
  return index.div(TWELVE).floor().toNumber();
}

function projectionAtRatio(input: FireProjectionInput, ratio: Decimal) {
  if (input.annualExpense !== undefined) {
    const annual = parseFiniteDecimal(input.annualExpense, "Yillik gider").mul(ratio);
    return calculateFireProjection({
      ...input,
      annualExpense: annual.toFixed(8),
      monthlyExpense: undefined,
    });
  }
  const monthly = parseFiniteDecimal(input.monthlyExpense ?? "0", "Aylik gider").mul(ratio);
  return calculateFireProjection({
    ...input,
    monthlyExpense: monthly.toFixed(8),
    annualExpense: undefined,
  });
}

function toMilestone(
  pct: FireMilestonePct,
  ratio: string,
  input: FireProjectionInput,
  asOfIsoDate: string,
): FireMilestone {
  const projection = projectionAtRatio(input, new Decimal(ratio));
  const completion = Decimal.min(new Decimal(projection.progressPct), HUNDRED).toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP,
  );
  const months = projection.monthsToFire;
  return {
    pct,
    targetAmount: projection.fireTarget,
    completionPct: completion.toFixed(2),
    isCompleted: projection.isReached,
    reachable: projection.reachable,
    monthsRemaining: months,
    yearsPart: projection.yearsPart,
    monthsPart: projection.monthsPart,
    estimatedYear: months === null ? null : arrivalYear(asOfIsoDate, months),
    horizonLabel: formatFireHorizon(months),
  };
}

/**
 * FIRE hedefinin %25, %50, %75 ve %100 ara kilometre taslarini decimal.js ile hesaplar.
 */
export function calculateFireMilestones(
  input: FireProjectionInput,
  asOfIsoDate: string,
): FireMilestonePlan {
  const milestones = MILESTONES.map((item) => toMilestone(item.pct, item.ratio, input, asOfIsoDate));
  const full = milestones[3];
  if (!full) {
    throw new Error("FIRE kilometre taslari hesaplanamadi.");
  }
  return {
    milestones,
    fireTarget: full.targetAmount,
    monthsToFire: full.monthsRemaining,
    horizonLabel: full.horizonLabel,
    estimatedYear: full.estimatedYear,
  };
}

/**
 * Kaydirici adimini (0-50) aylik ek tasarruf tutarina cevirir.
 */
export function extraSavingsFromSteps(steps: number): string {
  if (!Number.isInteger(steps) || steps < 0 || steps > FIRE_EXTRA_SAVINGS_MAX_STEPS) {
    throw new Error("Ek tasarruf adimi 0-50 araliginda tam sayi olmalidir.");
  }
  return new Decimal(steps).mul(FIRE_EXTRA_SAVINGS_STEP).toFixed(2);
}

/**
 * Kaydirici adimini (0-26) yillik reel getiri oranina cevirir (%2 ... %15, %0,5 adim).
 */
export function realReturnFromSteps(steps: number): string {
  if (!Number.isInteger(steps) || steps < 0 || steps > FIRE_RETURN_MAX_STEPS) {
    throw new Error("Reel getiri adimi 0-26 araliginda tam sayi olmalidir.");
  }
  return new Decimal(FIRE_RETURN_MIN_PCT)
    .plus(new Decimal(steps).mul(FIRE_RETURN_STEP_PCT))
    .div(HUNDRED)
    .toFixed(4);
}

/**
 * Mevcut reel getiri oranini kaydirici adimina yuvarlar.
 */
export function returnStepsFromRatio(ratio: DecimalInput): number {
  const pct = parseFiniteDecimal(ratio, "Reel getiri orani").mul(HUNDRED);
  const min = new Decimal(FIRE_RETURN_MIN_PCT);
  const max = min.plus(new Decimal(FIRE_RETURN_MAX_STEPS).mul(FIRE_RETURN_STEP_PCT));
  const clamped = Decimal.min(max, Decimal.max(min, pct));
  return clamped.minus(min).div(FIRE_RETURN_STEP_PCT).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Kaydiricinin gosterdigi yillik reel getiri etiketini uretir.
 */
export function formatSliderReturnLabel(steps: number): string {
  const pct = new Decimal(realReturnFromSteps(steps)).mul(HUNDRED).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  return `%${pct.toFixed(1).replace(".", ",")}`;
}

/**
 * Range girdi degerini guvenli kaydirici adimina cevirir.
 */
export function parseSliderStep(raw: string, maxSteps: number): number {
  const parsed = parseFiniteDecimal(raw, "Adim");
  if (!parsed.isInteger() || parsed.isNegative() || parsed.gt(maxSteps)) {
    throw new Error("Adim aralik disi.");
  }
  return parsed.toNumber();
}

/**
 * Gecici ek tasarruf ve reel getiri varsayimiyla FIRE suresini mevcut planla karsilastirir.
 * Ana kayitlari degistirmez.
 */
export function compareFireWhatIf(
  input: FireProjectionInput,
  extraMonthlySavings: DecimalInput,
  simulatedRealReturn: DecimalInput,
  asOfIsoDate: string,
): FireWhatIfComparison {
  const baseContribution = parseFiniteDecimal(input.monthlyContribution, "Aylik katki");
  const extra = parseFiniteDecimal(extraMonthlySavings, "Ek tasarruf");
  if (extra.isNegative()) {
    throw new Error("Ek tasarruf negatif olamaz.");
  }

  const simulatedInput: FireProjectionInput = {
    ...input,
    monthlyContribution: baseContribution.plus(extra).toFixed(2),
    expectedRealReturn: parseFiniteDecimal(simulatedRealReturn, "Reel getiri orani").toFixed(4),
    expectedAnnualReturn: undefined,
    expectedAnnualInflation: undefined,
  };

  const plan = calculateFireMilestones(input, asOfIsoDate);
  const simulatedPlan = calculateFireMilestones(simulatedInput, asOfIsoDate);
  const baselineMonths = plan.monthsToFire;
  const simulatedMonths = simulatedPlan.monthsToFire;
  const savedMonths =
    baselineMonths !== null && simulatedMonths !== null
      ? new Decimal(baselineMonths).minus(simulatedMonths).toNumber()
      : null;

  return {
    baselineMonths,
    simulatedMonths,
    savedMonths,
    savedLabel: formatFireTimeSaved(baselineMonths, simulatedMonths),
    simulatedHorizonLabel: simulatedPlan.horizonLabel,
    simulatedEstimatedYear: simulatedPlan.estimatedYear,
    plan,
    simulatedPlan,
  };
}
