import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import {
  formatScale,
  requireIsoDate,
  requireNonNegativeDecimal,
  requirePositiveDecimal,
  requireSymbolOrId,
} from "./trValidation";
import type { NumericString } from "./types";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);
/** 2026 Turkiye mevzuati: brut asgari ucret 33.030,00 TL/ay (396.360,00 TL/yil), devlet katkisi %20, tavan 79.272,00 TL/yil. */
export const BES_2026_MONTHLY_GROSS_MIN_WAGE = "33030.00";
export const BES_2026_ANNUAL_GROSS_MIN_WAGE = "396360.00";
export const BES_STATE_MATCH_RATE = "0.20";
export const BES_2026_ANNUAL_STATE_MATCH_CAP = "79272.00";
const MATCH_RATE = new Decimal(BES_STATE_MATCH_RATE);

export interface BesContributionInput {
  contributionAmount: DecimalInput;
  annualGrossMinimumWage?: DecimalInput;
  priorYearContributions?: DecimalInput;
}

export interface BesContributionCalculation {
  contributionAmount: NumericString;
  stateMatchRatePct: NumericString;
  rawStateMatch: NumericString;
  eligibleStateMatch: NumericString;
  cappedOutStateMatch: NumericString;
  annualStateMatchCap: NumericString;
  remainingStateMatchCap: NumericString;
  capUtilizationPct: NumericString;
}

export interface BesContributionRecordInput {
  id: string;
  contributionDate: string;
  amount: DecimalInput;
}

export interface BesContributionRecord {
  id: string;
  contributionDate: string;
  year: number;
  amount: NumericString;
}

export interface BesYearSummary {
  year: number;
  annualGrossMinimumWage: NumericString;
  annualStateMatchCap: NumericString;
  totalContribution: NumericString;
  eligibleStateMatch: NumericString;
  cappedOutStateMatch: NumericString;
  capUtilizationPct: NumericString;
}

export interface BesPortfolioSummaryOptions {
  annualGrossMinimumWageByYear?: Record<number, DecimalInput>;
  defaultAnnualGrossMinimumWage?: DecimalInput;
  tenureYears?: DecimalInput;
  isRetired?: boolean;
  currentPortfolioValueTry?: DecimalInput;
}

export interface BesPortfolioSummary {
  contributionCount: number;
  totalContribution: NumericString;
  totalEligibleStateMatch: NumericString;
  totalCappedOutStateMatch: NumericString;
  vestingRatePct: NumericString;
  vestedStateMatch: NumericString;
  unvestedStateMatch: NumericString;
  totalWithVestedMatch: NumericString;
  currentPortfolioValueTry: NumericString | null;
  yearlyBreakdown: BesYearSummary[];
}

/**
 * Turkiye BES mevzuatina gore hak edis (vesting) oranini dondurur (0..1 arasi).
 * <3 yil: %0, 3-6 yil: %15, 6-10 yil: %35, >=10 yil: %60, emeklilik: %100.
 */
export function getBesVestingRate(
  tenureYears: DecimalInput,
  isRetired = false,
): NumericString {
  const years = requireNonNegativeDecimal(tenureYears, "BES sistemde kalis suresi");
  if (isRetired) {
    return "1.00";
  }
  if (years.gte(10)) {
    return "0.60";
  }
  if (years.gte(6)) {
    return "0.35";
  }
  if (years.gte(3)) {
    return "0.15";
  }
  return "0.00";
}

/**
 * BES katki payi kaydini dogrular.
 */
export function createBesContributionRecord(
  input: BesContributionRecordInput,
): BesContributionRecord {
  const id = requireSymbolOrId(input.id, "BES katki kimligi");
  const contributionDate = requireIsoDate(input.contributionDate, "BES katki tarihi");
  const amount = requirePositiveDecimal(input.amount, "BES katki tutari");
  const year = Number(contributionDate.slice(0, 4));

  return {
    id,
    contributionDate,
    year,
    amount: formatScale(amount, 2),
  };
}

/**
 * Tekil BES katki payi icin %20 devlet katkisi ve yillik tavan hesabini yapar.
 */
export function calculateBesContribution(
  input: BesContributionInput,
): BesContributionCalculation {
  const contribution = requirePositiveDecimal(input.contributionAmount, "BES katki tutari");
  const minWage = requirePositiveDecimal(
    input.annualGrossMinimumWage ?? BES_2026_ANNUAL_GROSS_MIN_WAGE,
    "Yillik brut asgari ucret",
  );
  const prior =
    input.priorYearContributions === undefined
      ? ZERO
      : requireNonNegativeDecimal(input.priorYearContributions, "Onceki yil katkilari");

  const annualCap = minWage.mul(MATCH_RATE);
  const priorRawMatch = prior.mul(MATCH_RATE);
  const priorEligible = Decimal.min(priorRawMatch, annualCap);
  const availableCap = Decimal.max(ZERO, annualCap.minus(priorEligible));

  const rawMatch = contribution.mul(MATCH_RATE);
  const eligible = Decimal.min(rawMatch, availableCap);
  const cappedOut = rawMatch.minus(eligible);
  const remainingCap = availableCap.minus(eligible);
  const usedCap = priorEligible.plus(eligible);
  const utilizationPct = annualCap.gt(0) ? usedCap.div(annualCap).mul(HUNDRED) : ZERO;

  return {
    contributionAmount: formatScale(contribution, 2),
    stateMatchRatePct: formatScale(MATCH_RATE.mul(HUNDRED), 2),
    rawStateMatch: formatScale(rawMatch, 2),
    eligibleStateMatch: formatScale(eligible, 2),
    cappedOutStateMatch: formatScale(cappedOut, 2),
    annualStateMatchCap: formatScale(annualCap, 2),
    remainingStateMatchCap: formatScale(remainingCap, 2),
    capUtilizationPct: formatScale(utilizationPct, 2),
  };
}

/**
 * Tum BES katkilarini yil bazinda %20 devlet katkisi tavanina gore ozetler ve hak edisi hesaplar.
 */
export function summarizeBesPortfolio(
  records: ReadonlyArray<BesContributionRecord>,
  options: BesPortfolioSummaryOptions,
): BesPortfolioSummary {
  const defaultMinWage = requirePositiveDecimal(
    options.defaultAnnualGrossMinimumWage ?? BES_2026_ANNUAL_GROSS_MIN_WAGE,
    "Varsayilan yillik brut asgari ucret",
  );
  const vestingRate = new Decimal(
    getBesVestingRate(options.tenureYears ?? "0", options.isRetired ?? false),
  );

  const byYear = new Map<number, Decimal>();
  for (const rec of records) {
    const amount = requirePositiveDecimal(rec.amount, "BES katki tutari");
    byYear.set(rec.year, (byYear.get(rec.year) ?? ZERO).plus(amount));
  }

  let totalContribution = ZERO;
  let totalEligible = ZERO;
  let totalCappedOut = ZERO;

  const yearlyBreakdown: BesYearSummary[] = Array.from(byYear.entries())
    .sort(([a], [b]) => a - b)
    .map(([year, yearTotal]) => {
      const yearMinWageRaw = options.annualGrossMinimumWageByYear?.[year];
      const yearMinWage =
        yearMinWageRaw !== undefined
          ? requirePositiveDecimal(yearMinWageRaw, `${year} yillik brut asgari ucret`)
          : defaultMinWage;

      const calc = calculateBesContribution({
        contributionAmount: yearTotal,
        annualGrossMinimumWage: yearMinWage,
      });

      const eligible = new Decimal(calc.eligibleStateMatch);
      const cappedOut = new Decimal(calc.cappedOutStateMatch);

      totalContribution = totalContribution.plus(yearTotal);
      totalEligible = totalEligible.plus(eligible);
      totalCappedOut = totalCappedOut.plus(cappedOut);

      return {
        year,
        annualGrossMinimumWage: formatScale(yearMinWage, 2),
        annualStateMatchCap: calc.annualStateMatchCap,
        totalContribution: formatScale(yearTotal, 2),
        eligibleStateMatch: calc.eligibleStateMatch,
        cappedOutStateMatch: calc.cappedOutStateMatch,
        capUtilizationPct: calc.capUtilizationPct,
      };
    });

  const vestedMatch = totalEligible.mul(vestingRate);
  const unvestedMatch = totalEligible.minus(vestedMatch);
  const totalWithVestedMatch = totalContribution.plus(vestedMatch);

  const currentPortfolioValueTry =
    options.currentPortfolioValueTry !== undefined
      ? formatScale(
          requireNonNegativeDecimal(options.currentPortfolioValueTry, "Guncel BES portfoy degeri"),
          2,
        )
      : null;

  return {
    contributionCount: records.length,
    totalContribution: formatScale(totalContribution, 2),
    totalEligibleStateMatch: formatScale(totalEligible, 2),
    totalCappedOutStateMatch: formatScale(totalCappedOut, 2),
    vestingRatePct: formatScale(vestingRate.mul(HUNDRED), 2),
    vestedStateMatch: formatScale(vestedMatch, 2),
    unvestedStateMatch: formatScale(unvestedMatch, 2),
    totalWithVestedMatch: formatScale(totalWithVestedMatch, 2),
    currentPortfolioValueTry,
    yearlyBreakdown,
  };
}
