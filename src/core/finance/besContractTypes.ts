import type { DecimalInput } from "./index";
import type { NumericString } from "./types";

export const BES_PROVIDER_PRESETS = [
  "AgeSA",
  "Garanti BBVA Emeklilik",
  "Anadolu Hayat",
  "Allianz",
  "Türkiye Hayat Emeklilik",
  "Katılım Emeklilik",
  "Diğer",
] as const;

export const DEFAULT_BANK_SETTLEMENT_DAYS = 2;
export const DEFAULT_CARD_SETTLEMENT_DAYS = 35;

export type BesPaymentMethod = "BANK_ACCOUNT" | "CREDIT_CARD";
export type BesStateContributionMode = "AMOUNT_ONLY" | "FUND_UNIT";
export type BesAllocationChangeMode = "FUTURE_ONLY" | "REBALANCE_CONTRACT";
export type BesContributionKind = "RECURRING" | "EXTRA";
export type BesPendingStatus = "PENDING" | "SETTLED" | "CANCELLED";
export type BesSliceValuationMode = "UNIT_PRICE" | "AMOUNT_FALLBACK";

export interface BesContractFundInput {
  symbol: string;
  weightPercent: DecimalInput;
}

export interface BesContractFund {
  symbol: string;
  weightPercent: NumericString;
}

export interface BesRecurringPlanInput {
  enabled: boolean;
  paused?: boolean;
  amountTry: DecimalInput;
  dayOfMonth: number;
  paymentMethod: BesPaymentMethod;
  settlementDays?: number;
  processedMonths?: ReadonlyArray<string>;
}

export interface BesRecurringPlan {
  enabled: boolean;
  paused: boolean;
  amountTry: NumericString;
  dayOfMonth: number;
  paymentMethod: BesPaymentMethod;
  settlementDays: number;
  processedMonths: string[];
}

export interface BesContractInput {
  id: string;
  provider: string;
  label: string;
  startDate: string;
  funds: ReadonlyArray<BesContractFundInput>;
  stateContributionMode?: BesStateContributionMode;
  stateSymbol?: string | null;
  recurringPlan: BesRecurringPlanInput;
  retirementEligible?: boolean;
  participantPrincipalTry?: DecimalInput | null;
  statePrincipalTry?: DecimalInput | null;
  pendingContributionTry?: DecimalInput | null;
  portfolioId?: string;
}

export interface BesContract {
  id: string;
  provider: string;
  label: string;
  startDate: string;
  funds: BesContractFund[];
  stateContributionMode: BesStateContributionMode;
  stateSymbol?: string;
  recurringPlan: BesRecurringPlan;
  retirementEligible?: boolean;
  participantPrincipalTry?: NumericString;
  statePrincipalTry?: NumericString;
  pendingContributionTry?: NumericString;
  portfolioId?: string;
}

export interface BesContractReturnSummary {
  currentTry: NumericString;
  principalTry: NumericString;
  returnTry: NumericString;
  returnPct: NumericString;
}

export interface BesContractVesting {
  tenureMonths: number;
  vestingRate: NumericString;
  vestingRatePct: NumericString;
  nextTierMonths: number | null;
  monthsToNextTier: number;
  nextTierRatePct: NumericString | null;
  retirementEligible: boolean;
}

export interface BesAnnualContributionEntry {
  contractId: string;
  amountTry: DecimalInput;
  contributionDate?: string;
  year?: number;
}

export interface BesContractAnnualContributionSummary {
  contractId: string;
  provider: string;
  label: string;
  totalContributionTry: NumericString;
}

export interface BesPersonAnnualCapInput {
  contracts: ReadonlyArray<Pick<BesContract, "id" | "provider" | "label">>;
  contributionsInYear: ReadonlyArray<BesAnnualContributionEntry>;
  annualGrossMinimumWage?: DecimalInput;
  year?: number;
}

export interface BesPersonAnnualCapSummary {
  year: number | null;
  stateMatchRate: NumericString;
  resolvedWageYear: number;
  isWageFallback: boolean;
  annualGrossMinimumWage: NumericString;
  annualContributionLimitTry: NumericString;
  annualStateMatchCapTry: NumericString;
  totalContributionTry: NumericString;
  rawStateMatchTry: NumericString;
  eligibleStateMatchTry: NumericString;
  cappedOutStateMatchTry: NumericString;
  remainingStateMatchCapTry: NumericString;
  remainingContributionHeadroomTry: NumericString;
  capUtilizationPct: NumericString;
  byContract: BesContractAnnualContributionSummary[];
}

export interface BesPendingContribution {
  id: string;
  contractId: string;
  kind: BesContributionKind;
  monthKey?: string;
  idempotencyKey: string;
  amountTry: NumericString;
  paymentDate: string;
  expectedSettlementDate: string;
  paymentMethod: BesPaymentMethod;
  settlementDays: number;
  status: BesPendingStatus;
  settledDate?: string | null;
  note?: string;
}

export interface BesContractSlice {
  contractId: string;
  symbol: string;
  name: string;
  weightPercent: NumericString;
  amountTry: NumericString;
  unitPrice: NumericString;
  shareQuantity: NumericString;
  isStateContribution: boolean;
  valuationMode: BesSliceValuationMode;
}

export interface BesContractContributionPlan {
  contractId: string;
  contributionDate: string;
  amountTry: NumericString;
  stateMatchRate: NumericString;
  stateMatchTry: NumericString;
  participantTotalTry: NumericString;
  lines: BesContractSlice[];
  stateContributionLine: BesContractSlice | null;
}

export interface BesContractExistingPosition {
  id: string;
  contractId?: string;
  symbol: string;
  name?: string;
  quantity: DecimalInput;
  isBesStateContribution?: boolean;
}

export interface BesContractRebalanceCloseLeg {
  id: string;
  contractId: string;
  symbol: string;
  name: string;
  previousQuantity: NumericString;
}

export interface BesContractRebalanceUpdateLeg extends BesContractSlice {
  id: string;
  previousQuantity: NumericString;
}

export interface BesContractRebalancePlan {
  contractId: string;
  tradeDate: string;
  totalBalanceTry: NumericString;
  targets: BesContractSlice[];
  closes: BesContractRebalanceCloseLeg[];
  updates: BesContractRebalanceUpdateLeg[];
  opens: BesContractSlice[];
  allocatedTotalTry: NumericString;
}
