import type { DecimalInput } from "./index";
import type { CurrencyCode, NumericString } from "./types";

export type TermDepositStatus = "active" | "closed";
export type TermDepositRenewalMode = "principal_only" | "principal_plus_net";

export const TERM_DEPOSIT_MAX_RECORDS = 500;
export const TERM_DEPOSIT_BANK_MAX_LEN = 60;
export const TERM_DEPOSIT_NOTE_MAX_LEN = 160;
export const TERM_DEPOSIT_QUICK_DAYS = [32, 92, 181, 365] as const;

export interface TermDepositRecord {
  id: string;
  bankName?: string;
  currency: CurrencyCode;
  principal: NumericString;
  annualGrossRate: NumericString;
  withholdingTaxRate: NumericString;
  startDate: string;
  maturityDate: string;
  status: TermDepositStatus;
  closedAt?: string;
  note?: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface TermDepositInput {
  id: string;
  bankName?: string;
  currency: CurrencyCode;
  principal: DecimalInput;
  annualGrossRate: DecimalInput;
  withholdingTaxRate: DecimalInput;
  startDate: string;
  maturityDate: string;
  status?: TermDepositStatus;
  closedAt?: string;
  note?: string;
  updatedAt?: string;
  deletedAt?: string;
}

export interface TermDepositCalculation {
  termDays: number;
  elapsedDays: number;
  remainingDays: number;
  grossInterest: NumericString;
  withholdingTax: NumericString;
  netInterest: NumericString;
  maturityTotal: NumericString;
  accruedNetInterest: NumericString;
  currentEstimatedValue: NumericString;
  isMatured: boolean;
  isExpiringSoon: boolean;
}

export interface TermDepositRenewalOptions {
  newId: string;
  mode: TermDepositRenewalMode;
  newStartDate?: string;
  newTermDays?: number;
  newAnnualGrossRate?: DecimalInput;
  newWithholdingTaxRate?: DecimalInput;
  updatedAt: string;
  bankName?: string;
  note?: string;
}

export interface TermDepositFxRates {
  TRY?: DecimalInput;
  USD?: DecimalInput;
  EUR?: DecimalInput;
}

export interface TermDepositSummaryItem {
  record: TermDepositRecord;
  calculation: TermDepositCalculation;
  fxRateUsed: NumericString;
  currentValueTry: NumericString;
  principalTry: NumericString;
  maturityNetInterestTry: NumericString;
}

export interface TermDepositSummary {
  totalValueTry: NumericString;
  totalPrincipalTry: NumericString;
  totalAccruedNetInterestTry: NumericString;
  totalMaturityNetInterestTry: NumericString;
  activeCount: number;
  maturedCount: number;
  expiringSoonCount: number;
  missingFxCurrencies: CurrencyCode[];
  items: TermDepositSummaryItem[];
}
