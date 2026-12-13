import type { DecimalInput } from "./index";
import type { CurrencyCode, NumericString } from "./types";

export type DebtKind = "installment" | "loan" | "credit_card" | "other";
export type DebtStatus = "active" | "paid";
export type DebtClosedReason = "paid_off" | "early_closed" | "refunded";

export const DEBT_MAX_RECORDS = 500;
export const DEBT_TITLE_MAX_LEN = 80;
export const DEBT_INSTITUTION_MAX_LEN = 60;
export const DEBT_NOTE_MAX_LEN = 160;
export const DEBT_MAX_PROCESSED_MONTHS = 120;
export const DEBT_MAX_AUTOPAY_CATCHUP_MONTHS = 24;
export const DEBT_MAX_INSTALLMENTS = 600;

export const DEBT_KIND_LABELS: Record<DebtKind, string> = {
  installment: "Taksit",
  loan: "Kredi",
  credit_card: "Kredi Kartı",
  other: "Diğer",
};

export interface DebtRecord {
  id: string;
  title: string;
  institution?: string;
  kind: DebtKind;
  currency: CurrencyCode;
  categoryId?: string;
  remainingAmount: NumericString;
  monthlyPayment?: NumericString;
  totalInstallments?: number;
  remainingInstallments?: number;
  dueDay?: number;
  firstDueDate?: string;
  includeInNetWorth: boolean;
  autoPayEnabled: boolean;
  autoPostToCashflow: boolean;
  processedMonths: string[];
  status: DebtStatus;
  closedReason?: DebtClosedReason;
  paidAt?: string;
  note?: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface DebtInput {
  id: string;
  title: string;
  institution?: string;
  kind: DebtKind;
  currency: CurrencyCode;
  categoryId?: string;
  remainingAmount: DecimalInput;
  monthlyPayment?: DecimalInput;
  totalInstallments?: number;
  remainingInstallments?: number;
  dueDay?: number;
  firstDueDate?: string;
  includeInNetWorth?: boolean;
  autoPayEnabled?: boolean;
  autoPostToCashflow?: boolean;
  processedMonths?: ReadonlyArray<string>;
  status?: DebtStatus;
  closedReason?: DebtClosedReason;
  paidAt?: string;
  note?: string;
  updatedAt?: string;
  deletedAt?: string;
}

export interface DebtPaymentOptions {
  yearMonth?: string;
  nowIso: string;
  markPaidOff?: boolean;
}

export interface DebtPaymentResult {
  record: DebtRecord;
  effectivePayment: NumericString;
  paidOff: boolean;
}

export interface DebtFxRates {
  TRY?: DecimalInput;
  USD?: DecimalInput;
  EUR?: DecimalInput;
}

export interface DebtSummaryItem {
  record: DebtRecord;
  fxRateUsed: NumericString;
  remainingTry: NumericString;
  monthlyPaymentTry: NumericString;
}

export interface DebtSummary {
  totalRemainingTry: NumericString;
  deductedRemainingTry: NumericString;
  totalMonthlyPaymentTry: NumericString;
  activeCount: number;
  missingFxCurrencies: CurrencyCode[];
  items: DebtSummaryItem[];
}

export interface DebtFinishingItem {
  id: string;
  title: string;
  monthlyPaymentTry: NumericString;
}

export interface DebtMonthProjection {
  yearMonth: string;
  totalMonthlyLoadTry: NumericString;
  finishingDebts: DebtFinishingItem[];
  freedMonthlyTry: NumericString;
  activeDebtCount: number;
}

export interface DebtSixMonthProjection {
  months: DebtMonthProjection[];
  totalSixMonthLoadTry: NumericString;
  totalFreedMonthlyTry: NumericString;
  hasAnyFinishing: boolean;
}
