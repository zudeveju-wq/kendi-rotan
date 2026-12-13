import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import { isValidYearMonth } from "./recurringCashflowEngine";
import { money2, normalizeProcessedMonths, parseStrictDecimal } from "./debtSanitizer";
import { resolveDebtFxRate } from "./debtSchedule";
import type { CurrencyCode, NumericString } from "./types";
import {
  DEBT_MAX_INSTALLMENTS,
  type DebtFxRates,
  type DebtKind,
  type DebtPaymentOptions,
  type DebtPaymentResult,
  type DebtRecord,
  type DebtSummary,
  type DebtSummaryItem,
} from "./debtTypes";

const ZERO = new Decimal(0);

export function defaultCashflowCategoryForDebt(kind: DebtKind): string {
  return kind === "credit_card" ? "CREDIT_CARD" : "LOAN_INSTALLMENT";
}

/**
 * Akilli iki yonlu taksit hesaplayici (decimal.js, ROUND_HALF_UP, 2 ondalik).
 */
export function deriveInstallmentAmounts(params: {
  totalAmount?: DecimalInput;
  monthlyPayment?: DecimalInput;
  installmentCount: number;
}): { totalAmount: NumericString; monthlyPayment: NumericString; finalInstallmentAmount: NumericString } {
  if (
    !Number.isInteger(params.installmentCount) ||
    params.installmentCount < 1 ||
    params.installmentCount > DEBT_MAX_INSTALLMENTS
  ) {
    throw new Error(`Taksit sayısı 1 ile ${DEBT_MAX_INSTALLMENTS} arasında tam sayı olmalıdır.`);
  }
  const countDec = new Decimal(params.installmentCount);
  if (params.totalAmount !== undefined && String(params.totalAmount).trim() !== "") {
    const total = parseStrictDecimal(params.totalAmount, "Toplam tutar");
    if (total.lte(ZERO)) throw new Error("Toplam tutar sıfırdan büyük olmalıdır.");
    const monthlyDec = total.div(countDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const priorSum = monthlyDec.mul(countDec.minus(1));
    const finalDec = total.minus(priorSum);
    return {
      totalAmount: money2(total),
      monthlyPayment: money2(monthlyDec),
      finalInstallmentAmount: money2(finalDec.gt(ZERO) ? finalDec : monthlyDec),
    };
  }
  if (params.monthlyPayment !== undefined && String(params.monthlyPayment).trim() !== "") {
    const monthly = parseStrictDecimal(params.monthlyPayment, "Aylık taksit");
    if (monthly.lte(ZERO)) throw new Error("Aylık taksit sıfırdan büyük olmalıdır.");
    const monthlyRounded = monthly.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    return {
      totalAmount: money2(monthlyRounded.mul(countDec)),
      monthlyPayment: money2(monthlyRounded),
      finalInstallmentAmount: money2(monthlyRounded),
    };
  }
  throw new Error("Toplam tutar veya aylık taksit girilmelidir.");
}

/**
 * Kurus yuvarlama ve son taksit kilidi ile borç ödemesi uygular.
 * Son taksitte (remainingInstallments === 1) veya payment >= remainingAmount olduğunda
 * hayalet 0.01 TL bırakmadan tam "0.00" ve status = "paid" / closedReason = "paid_off" yapar.
 */
export function applyDebtPayment(
  record: DebtRecord,
  paymentAmount: DecimalInput,
  options: DebtPaymentOptions,
): DebtPaymentResult {
  if (record.status !== "active") {
    throw new Error("Yalnızca aktif borçlara ödeme işlenebilir.");
  }
  const remainingDec = parseStrictDecimal(record.remainingAmount, "Kalan tutar");
  const requestedDec = parseStrictDecimal(paymentAmount, "Ödeme tutarı");
  if (requestedDec.lte(ZERO)) {
    throw new Error("Ödeme tutarı sıfırdan büyük olmalıdır.");
  }

  const isFinalInstallment = record.remainingInstallments === 1;
  const shouldClose = Boolean(options.markPaidOff) || isFinalInstallment || requestedDec.gte(remainingDec);
  const effectiveDec = shouldClose ? remainingDec : requestedDec;
  const nextRemainingDec = shouldClose ? ZERO : remainingDec.minus(effectiveDec);

  let nextRemainingInstallments = record.remainingInstallments;
  if (shouldClose && record.remainingInstallments !== undefined) {
    nextRemainingInstallments = 0;
  } else if (record.remainingInstallments !== undefined && record.remainingInstallments > 0) {
    nextRemainingInstallments = Math.max(0, record.remainingInstallments - 1);
  }

  const nextProcessedMonths =
    options.yearMonth && isValidYearMonth(options.yearMonth)
      ? normalizeProcessedMonths([...record.processedMonths, options.yearMonth])
      : record.processedMonths;

  const updated: DebtRecord = {
    ...record,
    remainingAmount: money2(nextRemainingDec),
    ...(nextRemainingInstallments !== undefined ? { remainingInstallments: nextRemainingInstallments } : {}),
    processedMonths: nextProcessedMonths,
    status: shouldClose ? "paid" : "active",
    ...(shouldClose ? { closedReason: "paid_off", paidAt: options.nowIso } : {}),
    updatedAt: options.nowIso,
  };

  return {
    record: updated,
    effectivePayment: money2(effectiveDec),
    paidOff: shouldClose,
  };
}

/**
 * Erken kapatma veya iade durumunda gecmis processedMonths / giderlere dokunmadan borcu kapatir.
 */
export function closeDebtEarly(
  record: DebtRecord,
  reason: "early_closed" | "refunded",
  nowIso: string,
): DebtRecord {
  return {
    ...record,
    remainingAmount: "0.00",
    ...(record.remainingInstallments !== undefined ? { remainingInstallments: 0 } : {}),
    status: "paid",
    closedReason: reason,
    paidAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Aktif borçların (status === "active" && !deletedAt) TL toplamlarını hesaplar.
 */
export function summarizeActiveDebts(
  debts: ReadonlyArray<DebtRecord> | undefined,
  fxRates?: DebtFxRates,
  fallbackUsdTryRate?: DecimalInput,
): DebtSummary {
  let totalRemainingTry = ZERO;
  let deductedRemainingTry = ZERO;
  let totalMonthlyPaymentTry = ZERO;
  let activeCount = 0;
  const missingSet = new Set<CurrencyCode>();
  const items: DebtSummaryItem[] = [];

  for (const record of debts ?? []) {
    if (record.status !== "active" || record.deletedAt) continue;
    let remainingDec: Decimal;
    try {
      remainingDec = new Decimal(record.remainingAmount);
      if (!remainingDec.isFinite() || remainingDec.lte(ZERO)) continue;
    } catch {
      continue;
    }

    const { rate, missing } = resolveDebtFxRate(record.currency, fxRates, fallbackUsdTryRate);
    if (missing) missingSet.add(record.currency);

    const remainingTryDec = remainingDec.mul(rate);
    let monthlyTryDec = ZERO;
    if (record.monthlyPayment) {
      try {
        const monthlyDec = new Decimal(record.monthlyPayment);
        if (monthlyDec.isFinite() && monthlyDec.gt(ZERO)) {
          monthlyTryDec = monthlyDec.mul(rate);
        }
      } catch {
        // gecersiz taksit tutarini atla
      }
    }

    totalRemainingTry = totalRemainingTry.plus(remainingTryDec);
    if (record.includeInNetWorth !== false) {
      deductedRemainingTry = deductedRemainingTry.plus(remainingTryDec);
    }
    totalMonthlyPaymentTry = totalMonthlyPaymentTry.plus(monthlyTryDec);
    activeCount += 1;

    items.push({
      record,
      fxRateUsed: rate.toFixed(6),
      remainingTry: money2(remainingTryDec),
      monthlyPaymentTry: money2(monthlyTryDec),
    });
  }

  return {
    totalRemainingTry: money2(totalRemainingTry),
    deductedRemainingTry: money2(deductedRemainingTry),
    totalMonthlyPaymentTry: money2(totalMonthlyPaymentTry),
    activeCount,
    missingFxCurrencies: Array.from(missingSet),
    items,
  };
}
