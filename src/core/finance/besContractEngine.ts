import Decimal from "decimal.js";
import { BES_MONEY_SCALE, summarizeBesWeights } from "./besAllocationBasket";
import { getBesStateMatchRateForYear, resolveBesAnnualGrossMinWage } from "./besYearRules";
import {
  calculateBesSettlementDate,
  calculateContractContributionPlan as buildContributionPlan,
  calculateContractRebalancePlan as buildRebalancePlan,
  createExtraBesContribution,
  generateDueBesContributions,
  requireBesPaymentMethod,
  requireBesSettlementDays,
  settlePendingBesContribution,
} from "./besContractSchedule";
import type {
  BesContract,
  BesContractContributionPlan,
  BesContractExistingPosition,
  BesContractFund,
  BesContractFundInput,
  BesContractInput,
  BesContractRebalancePlan,
  BesContractReturnSummary,
  BesContractVesting,
  BesPersonAnnualCapInput,
  BesPersonAnnualCapSummary,
  BesRecurringPlan,
  BesRecurringPlanInput,
  BesStateContributionMode,
} from "./besContractTypes";
import { parseFiniteDecimal } from "./fireEngine";
import type { DecimalInput } from "./index";
import { isValidYearMonth } from "./recurringCashflowEngine";
import {
  formatScale,
  requireIsoDate,
  requireNonNegativeDecimal,
  requirePositiveDecimal,
  requireSymbolOrId,
} from "./trValidation";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export * from "./besContractTypes";
export {
  calculateBesSettlementDate,
  createExtraBesContribution,
  generateDueBesContributions,
  settlePendingBesContribution,
};

function requireText(raw: string, label: string, maxLen = 80): string {
  if (typeof raw !== "string") {
    throw new Error(`${label} metin olmalıdır.`);
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) {
    throw new Error(`${label} 1-${maxLen} karakter aralığında olmalıdır.`);
  }
  return trimmed;
}

function normalizeFundSymbol(raw: string, label: string): string {
  return requireSymbolOrId(raw, label).toUpperCase();
}

export function validateBesContractFunds(
  funds: ReadonlyArray<BesContractFundInput>,
): BesContractFund[] {
  if (!Array.isArray(funds) || funds.length === 0) {
    throw new Error("En az bir BES fonu girilmelidir.");
  }
  const seen = new Set<string>();
  const normalized: BesContractFund[] = [];
  for (let i = 0; i < funds.length; i += 1) {
    const item = funds[i];
    const symbol = normalizeFundSymbol(item.symbol, `Fon ${i + 1} sembolü`);
    if (seen.has(symbol)) {
      throw new Error(`BES fonu tekrar edemez: ${symbol}.`);
    }
    seen.add(symbol);
    const weight = parseFiniteDecimal(item.weightPercent, `${symbol} yüzdesi`);
    if (weight.lte(ZERO) || weight.gt(HUNDRED)) {
      throw new Error(`${symbol} yüzdesi (0, 100] aralığında olmalıdır.`);
    }
    normalized.push({ symbol, weightPercent: formatScale(weight, BES_MONEY_SCALE) });
  }
  const summary = summarizeBesWeights(normalized.map((item) => item.weightPercent));
  if (!summary.isHundred) {
    throw new Error(`BES fon dağılımı toplamı %100 olmalıdır (şu an %${summary.totalPercent}).`);
  }
  return normalized;
}

function normalizeRecurringPlan(input: BesRecurringPlanInput): BesRecurringPlan {
  const paymentMethod = requireBesPaymentMethod(input.paymentMethod);
  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 28) {
    throw new Error("Düzenli ödeme günü 1 ile 28 arasında tamsayı olmalıdır.");
  }
  const amount = input.enabled
    ? requirePositiveDecimal(input.amountTry, "Düzenli ödeme tutarı")
    : requireNonNegativeDecimal(input.amountTry, "Düzenli ödeme tutarı");
  const settlementDays = requireBesSettlementDays(input.settlementDays, paymentMethod);
  const processedSet = new Set<string>();
  for (const month of input.processedMonths ?? []) {
    if (!isValidYearMonth(month)) {
      throw new Error(`Geçersiz işlenmiş ay anahtarı: ${month}.`);
    }
    processedSet.add(month);
  }
  return {
    enabled: Boolean(input.enabled),
    paused: Boolean(input.paused),
    amountTry: formatScale(amount, BES_MONEY_SCALE),
    dayOfMonth: input.dayOfMonth,
    paymentMethod,
    settlementDays,
    processedMonths: Array.from(processedSet).sort(),
  };
}

function optionalPositiveMoney(
  raw: DecimalInput | null | undefined,
  label: string,
): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const text = String(raw).trim();
  if (text.length === 0) {
    return undefined;
  }
  const dec = requireNonNegativeDecimal(raw, label);
  return dec.gt(ZERO) ? formatScale(dec, BES_MONEY_SCALE) : undefined;
}

export function calculateBesContractReturn(
  currentTry: DecimalInput,
  principalTry: DecimalInput | null | undefined,
): BesContractReturnSummary | null {
  if (principalTry === undefined || principalTry === null) {
    return null;
  }
  const text = String(principalTry).trim();
  if (text.length === 0) {
    return null;
  }
  const principal = requireNonNegativeDecimal(principalTry, "Anapara");
  if (principal.lte(ZERO)) {
    return null;
  }
  const current = requireNonNegativeDecimal(currentTry, "Güncel bakiye");
  const diff = current.minus(principal);
  const pct = diff.div(principal).mul(HUNDRED);
  return {
    currentTry: formatScale(current, BES_MONEY_SCALE),
    principalTry: formatScale(principal, BES_MONEY_SCALE),
    returnTry: formatScale(diff, BES_MONEY_SCALE),
    returnPct: formatScale(pct, BES_MONEY_SCALE),
  };
}

export function createBesContract(input: BesContractInput): BesContract {
  const id = requireSymbolOrId(input.id, "BES sözleşme kimliği");
  const provider = requireText(input.provider, "BES şirketi", 64);
  const label = requireText(input.label, "BES sözleşme adı", 80);
  const startDate = requireIsoDate(input.startDate, "BES başlangıç tarihi");
  const funds = validateBesContractFunds(input.funds);
  const rawStateSymbol = input.stateSymbol?.trim()
    ? normalizeFundSymbol(input.stateSymbol, "Devlet katkısı sembolü")
    : undefined;
  if (rawStateSymbol && funds.some((item) => item.symbol === rawStateSymbol)) {
    throw new Error("Devlet katkısı sembolü sözleşme fonlarında tekrar edemez.");
  }
  const stateContributionMode: BesStateContributionMode =
    input.stateContributionMode ?? (rawStateSymbol ? "FUND_UNIT" : "AMOUNT_ONLY");
  if (stateContributionMode !== "AMOUNT_ONLY" && stateContributionMode !== "FUND_UNIT") {
    throw new Error("Devlet katkısı modu AMOUNT_ONLY veya FUND_UNIT olmalıdır.");
  }
  const participantPrincipalTry = optionalPositiveMoney(
    input.participantPrincipalTry,
    "Ödenen katılımcı anaparası",
  );
  const statePrincipalTry = optionalPositiveMoney(
    input.statePrincipalTry,
    "Yatırılan devlet katkısı",
  );
  const pendingContributionTry = optionalPositiveMoney(
    input.pendingContributionTry,
    "Valörde bekleyen ödeme",
  );
  const portfolioId =
    typeof input.portfolioId === "string" && input.portfolioId.trim().length > 0
      ? input.portfolioId.trim()
      : undefined;
  return {
    id,
    provider,
    label,
    startDate,
    funds,
    stateContributionMode,
    ...(rawStateSymbol ? { stateSymbol: rawStateSymbol } : {}),
    recurringPlan: normalizeRecurringPlan(input.recurringPlan),
    ...(input.retirementEligible ? { retirementEligible: true } : {}),
    ...(participantPrincipalTry ? { participantPrincipalTry } : {}),
    ...(statePrincipalTry ? { statePrincipalTry } : {}),
    ...(pendingContributionTry ? { pendingContributionTry } : {}),
    ...(portfolioId ? { portfolioId } : {}),
  };
}

export function calculateContractTenureMonths(startDate: string, asOfDate: string): number {
  const start = requireIsoDate(startDate, "BES başlangıç tarihi");
  const asOf = requireIsoDate(asOfDate, "Değerleme tarihi");
  if (asOf < start) {
    return 0;
  }
  const sy = Number(start.slice(0, 4));
  const sm = Number(start.slice(5, 7));
  const sd = Number(start.slice(8, 10));
  const ay = Number(asOf.slice(0, 4));
  const am = Number(asOf.slice(5, 7));
  const ad = Number(asOf.slice(8, 10));
  let months = (ay - sy) * 12 + (am - sm);
  if (ad < sd) {
    months -= 1;
  }
  return Math.max(0, months);
}

export function calculateContractVesting(input: {
  startDate: string;
  asOfDate: string;
  retirementEligible?: boolean;
}): BesContractVesting {
  const tenureMonths = calculateContractTenureMonths(input.startDate, input.asOfDate);
  if (input.retirementEligible) {
    return {
      tenureMonths,
      vestingRate: "1.00",
      vestingRatePct: "100.00",
      nextTierMonths: null,
      monthsToNextTier: 0,
      nextTierRatePct: null,
      retirementEligible: true,
    };
  }
  if (tenureMonths >= 120) {
    return {
      tenureMonths,
      vestingRate: "0.60",
      vestingRatePct: "60.00",
      nextTierMonths: null,
      monthsToNextTier: 0,
      nextTierRatePct: "100.00",
      retirementEligible: false,
    };
  }
  if (tenureMonths >= 72) {
    return {
      tenureMonths,
      vestingRate: "0.35",
      vestingRatePct: "35.00",
      nextTierMonths: 120,
      monthsToNextTier: 120 - tenureMonths,
      nextTierRatePct: "60.00",
      retirementEligible: false,
    };
  }
  if (tenureMonths >= 36) {
    return {
      tenureMonths,
      vestingRate: "0.15",
      vestingRatePct: "15.00",
      nextTierMonths: 72,
      monthsToNextTier: 72 - tenureMonths,
      nextTierRatePct: "35.00",
      retirementEligible: false,
    };
  }
  return {
    tenureMonths,
    vestingRate: "0.00",
    vestingRatePct: "0.00",
    nextTierMonths: 36,
    monthsToNextTier: 36 - tenureMonths,
    nextTierRatePct: "15.00",
    retirementEligible: false,
  };
}

export function summarizePersonAnnualBesCap(
  input: BesPersonAnnualCapInput,
): BesPersonAnnualCapSummary {
  const stateMatchRate = getBesStateMatchRateForYear(input.year);
  const matchRate = new Decimal(stateMatchRate);
  const wageResolution = resolveBesAnnualGrossMinWage({
    year: input.year,
    storedAnnualGrossMinimumWage: input.annualGrossMinimumWage,
  });
  const minWage = new Decimal(wageResolution.annualGrossMinimumWage);
  const annualStateMatchCap = minWage
    .mul(matchRate)
    .toDecimalPlaces(BES_MONEY_SCALE, Decimal.ROUND_HALF_UP);
  const totalsByContract = new Map<string, Decimal>();
  for (const contract of input.contracts) {
    totalsByContract.set(contract.id, ZERO);
  }
  let totalContribution = ZERO;
  for (const entry of input.contributionsInYear) {
    if (input.year !== undefined) {
      const entryYear =
        entry.year ??
        (entry.contributionDate ? Number(requireIsoDate(entry.contributionDate).slice(0, 4)) : undefined);
      if (entryYear !== undefined && entryYear !== input.year) {
        continue;
      }
    }
    const amount = requirePositiveDecimal(entry.amountTry, "Yıllık BES katkı tutarı");
    totalContribution = totalContribution.plus(amount);
    totalsByContract.set(
      entry.contractId,
      (totalsByContract.get(entry.contractId) ?? ZERO).plus(amount),
    );
  }
  const rawStateMatch = totalContribution.mul(matchRate);
  const eligibleStateMatch = Decimal.min(rawStateMatch, annualStateMatchCap);
  const cappedOutStateMatch = rawStateMatch.minus(eligibleStateMatch);
  const remainingStateMatchCap = Decimal.max(ZERO, annualStateMatchCap.minus(eligibleStateMatch));
  const remainingContributionHeadroom = Decimal.max(ZERO, minWage.minus(totalContribution));
  const capUtilizationPct = annualStateMatchCap.gt(ZERO)
    ? eligibleStateMatch.div(annualStateMatchCap).mul(HUNDRED)
    : ZERO;

  return {
    year: input.year ?? null,
    stateMatchRate,
    resolvedWageYear: wageResolution.resolvedFromYear,
    isWageFallback: wageResolution.isFallbackToLatest,
    annualGrossMinimumWage: formatScale(minWage, BES_MONEY_SCALE),
    annualContributionLimitTry: formatScale(minWage, BES_MONEY_SCALE),
    annualStateMatchCapTry: formatScale(annualStateMatchCap, BES_MONEY_SCALE),
    totalContributionTry: formatScale(totalContribution, BES_MONEY_SCALE),
    rawStateMatchTry: formatScale(rawStateMatch, BES_MONEY_SCALE),
    eligibleStateMatchTry: formatScale(eligibleStateMatch, BES_MONEY_SCALE),
    cappedOutStateMatchTry: formatScale(cappedOutStateMatch, BES_MONEY_SCALE),
    remainingStateMatchCapTry: formatScale(remainingStateMatchCap, BES_MONEY_SCALE),
    remainingContributionHeadroomTry: formatScale(remainingContributionHeadroom, BES_MONEY_SCALE),
    capUtilizationPct: formatScale(capUtilizationPct, BES_MONEY_SCALE),
    byContract: input.contracts.map((contract) => ({
      contractId: contract.id,
      provider: contract.provider,
      label: contract.label,
      totalContributionTry: formatScale(totalsByContract.get(contract.id) ?? ZERO, BES_MONEY_SCALE),
    })),
  };
}

export function calculateContractContributionPlan(input: {
  contract: BesContract;
  contributionDate: string;
  paymentDate?: string;
  amountTry: DecimalInput;
  unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
  fundNamesBySymbol?: Record<string, string>;
  includeStateContribution?: boolean;
}): BesContractContributionPlan {
  return buildContributionPlan(input, validateBesContractFunds);
}

export function calculateContractRebalancePlan(input: {
  contract: BesContract;
  tradeDate: string;
  totalBalanceTry: DecimalInput;
  nextFunds?: ReadonlyArray<BesContractFundInput>;
  existingPositions: ReadonlyArray<BesContractExistingPosition>;
  unitPricesBySymbol?: Record<string, DecimalInput | null | undefined>;
  fundNamesBySymbol?: Record<string, string>;
}): BesContractRebalancePlan {
  return buildRebalancePlan(input, validateBesContractFunds);
}
