import Decimal from "decimal.js";
import { isValidIsoDate } from "./cashflowEngine";
import type { DecimalInput } from "./index";
import { getDaysInMonth, isValidYearMonth, shiftYearMonth } from "./recurringCashflowEngine";
import { diffIsoDays } from "./termDepositDates";
import type { CurrencyCode, NumericString } from "./types";
import type {
  DebtFinishingItem,
  DebtFxRates,
  DebtMonthProjection,
  DebtRecord,
  DebtSixMonthProjection,
} from "./debtTypes";

const ZERO = new Decimal(0);
const ONE = new Decimal(1);

function money2(value: Decimal): NumericString {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function tryPositiveRate(raw: DecimalInput | undefined): Decimal | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  try {
    const dec = new Decimal(raw);
    return dec.isFinite() && dec.gt(ZERO) ? dec : null;
  } catch {
    return null;
  }
}

export function resolveDebtFxRate(
  currency: CurrencyCode,
  fxRates: DebtFxRates | undefined,
  fallbackUsdTryRate?: DecimalInput,
): { rate: Decimal; missing: boolean } {
  if (currency === "TRY") return { rate: ONE, missing: false };
  const direct = tryPositiveRate(currency === "USD" ? fxRates?.USD : fxRates?.EUR);
  if (direct) return { rate: direct, missing: false };
  const usdFallback = tryPositiveRate(fallbackUsdTryRate ?? fxRates?.USD);
  if (usdFallback) return { rate: usdFallback, missing: currency === "EUR" };
  return { rate: ZERO, missing: true };
}

/**
 * Verilen ay icin odeme gununu ayin son gunune (28/29/30/31) kelepceler.
 */
export function clampDueDay(yearMonth: string, dueDay: number): number {
  if (!isValidYearMonth(yearMonth)) {
    throw new Error(`Geçersiz ay biçimi: ${yearMonth}`);
  }
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    throw new Error("Ödeme günü 1 ile 31 arasında tam sayı olmalıdır.");
  }
  return Math.min(dueDay, getDaysInMonth(yearMonth));
}

export function resolveDueDateInMonth(yearMonth: string, dueDay: number): string {
  const clamped = clampDueDay(yearMonth, dueDay);
  return `${yearMonth}-${String(clamped).padStart(2, "0")}`;
}

/**
 * Bugunden (asOfIsoDate) sonraki odeme gunune kalan gun sayisini dondurur.
 * Bugun kelepcelenmis odeme gunuyse 0 doner.
 */
export function daysUntilNextDueDay(dueDay: number, asOfIsoDate: string): number {
  if (!isValidIsoDate(asOfIsoDate)) {
    throw new Error(`Geçersiz tarih biçimi: ${asOfIsoDate}`);
  }
  const currentYm = asOfIsoDate.slice(0, 7);
  const currentDueDate = resolveDueDateInMonth(currentYm, dueDay);
  const diffCurrent = diffIsoDays(asOfIsoDate, currentDueDate);
  if (diffCurrent >= 0) {
    return diffCurrent;
  }
  const nextYm = shiftYearMonth(currentYm, 1);
  const nextDueDate = resolveDueDateInMonth(nextYm, dueDay);
  return diffIsoDays(asOfIsoDate, nextDueDate);
}

/**
 * Borç kaydı için bir sonraki ödeme tarihini (ISO YYYY-MM-DD) belirler.
 * firstDueDate tanımlı, henüz işlenmemiş ve bugünden geride değilse doğrudan onu döner.
 */
export function resolveNextDueDateIso(
  record: Pick<DebtRecord, "dueDay" | "firstDueDate" | "processedMonths">,
  asOfIsoDate: string,
): string | null {
  if (!isValidIsoDate(asOfIsoDate)) return null;
  const processed = Array.isArray(record.processedMonths) ? record.processedMonths : [];
  if (
    record.firstDueDate &&
    isValidIsoDate(record.firstDueDate) &&
    record.firstDueDate >= asOfIsoDate &&
    processed.length === 0
  ) {
    return record.firstDueDate;
  }
  if (!record.dueDay) return null;
  const currentYm = asOfIsoDate.slice(0, 7);
  const currentDue = resolveDueDateInMonth(currentYm, record.dueDay);
  if (currentDue >= asOfIsoDate && !processed.includes(currentYm)) {
    return currentDue;
  }
  return resolveDueDateInMonth(shiftYearMonth(currentYm, 1), record.dueDay);
}

/**
 * Borç kaydı için bir sonraki ödeme gününe kalan gün sayısını döndürür.
 * firstDueDate tanımlı, bugünden >= ve processedMonths boşsa doğrudan farkı hesaplar.
 */
export function daysUntilDebtDue(
  record: Pick<DebtRecord, "dueDay" | "firstDueDate" | "processedMonths">,
  asOfIsoDate: string,
): number | null {
  if (!isValidIsoDate(asOfIsoDate)) {
    throw new Error(`Geçersiz tarih biçimi: ${asOfIsoDate}`);
  }
  const processed = Array.isArray(record.processedMonths) ? record.processedMonths : [];
  if (
    record.firstDueDate &&
    isValidIsoDate(record.firstDueDate) &&
    record.firstDueDate >= asOfIsoDate &&
    processed.length === 0
  ) {
    return diffIsoDays(asOfIsoDate, record.firstDueDate);
  }
  if (!record.dueDay) return null;
  return daysUntilNextDueDay(record.dueDay, asOfIsoDate);
}

/**
 * Bir sonraki odenmemiş taksit ayını belirler.
 * Cari ay processedMonths içindeyse bir sonraki aydan başlar;
 * firstDueDate tanımlıysa ve ayı bu alt sınırdan büyükse firstDueDate ayından başlar.
 */
export function resolveStartUnpaidMonth(
  record: Pick<DebtRecord, "processedMonths" | "firstDueDate">,
  asOfIsoDate: string,
): string {
  const currentYm = asOfIsoDate.slice(0, 7);
  const minYm =
    Array.isArray(record.processedMonths) && record.processedMonths.includes(currentYm)
      ? shiftYearMonth(currentYm, 1)
      : currentYm;
  if (record.firstDueDate && isValidIsoDate(record.firstDueDate)) {
    const firstYm = record.firstDueDate.slice(0, 7);
    if (firstYm > minYm) return firstYm;
  }
  return minYm;
}

/**
 * Aktif borcun tahmini kalan ay sayisini hesaplar (decimal.js).
 */
export function estimateRemainingMonths(
  record: Pick<DebtRecord, "remainingAmount" | "monthlyPayment" | "remainingInstallments" | "status">,
): number | null {
  if (record.status !== "active") return 0;
  if (typeof record.remainingInstallments === "number" && Number.isInteger(record.remainingInstallments)) {
    return Math.max(0, record.remainingInstallments);
  }
  if (!record.monthlyPayment) return null;
  try {
    const rem = new Decimal(record.remainingAmount);
    const monthly = new Decimal(record.monthlyPayment);
    if (!rem.isFinite() || !monthly.isFinite() || rem.lte(ZERO) || monthly.lte(ZERO)) {
      return null;
    }
    return rem.div(monthly).ceil().toNumber();
  } catch {
    return null;
  }
}

export function estimatePayoffYearMonth(
  record: Pick<
    DebtRecord,
    "remainingAmount" | "monthlyPayment" | "remainingInstallments" | "processedMonths" | "firstDueDate" | "status"
  >,
  asOfIsoDate: string,
): string | null {
  if (!isValidIsoDate(asOfIsoDate)) return null;
  const remaining = estimateRemainingMonths(record);
  if (remaining === null || remaining <= 0) return null;
  const startYm = resolveStartUnpaidMonth(record, asOfIsoDate);
  return shiftYearMonth(startYm, remaining - 1);
}

/**
 * Önümüzdeki 6 ay (M0..M5) için sabit borç yükünü ve her ay biten borçların
 * serbest bırakacağı tutarı (freedMonthlyTry) decimal.js ile projekte eder.
 */
export function projectDebtLoadSixMonths(
  debts: ReadonlyArray<DebtRecord> | undefined,
  asOfIsoDate: string,
  fxRates?: DebtFxRates,
  fallbackUsdTryRate?: DecimalInput,
): DebtSixMonthProjection {
  const baseYm = isValidIsoDate(asOfIsoDate) ? asOfIsoDate.slice(0, 7) : "1970-01";
  const monthKeys = Array.from({ length: 6 }, (_, idx) => shiftYearMonth(baseYm, idx));

  const totals = monthKeys.map(() => ZERO);
  const activeCounts = monthKeys.map(() => 0);
  const finishing: DebtFinishingItem[][] = monthKeys.map(() => []);
  const freed = monthKeys.map(() => ZERO);

  for (const debt of debts ?? []) {
    if (debt.status !== "active" || debt.deletedAt || !debt.monthlyPayment) continue;

    let remainingDec: Decimal;
    let monthlyDec: Decimal;
    try {
      remainingDec = new Decimal(debt.remainingAmount);
      monthlyDec = new Decimal(debt.monthlyPayment);
    } catch {
      continue;
    }
    if (!remainingDec.isFinite() || !monthlyDec.isFinite() || remainingDec.lte(ZERO) || monthlyDec.lte(ZERO)) {
      continue;
    }

    const { rate } = resolveDebtFxRate(debt.currency, fxRates, fallbackUsdTryRate);
    if (rate.lte(ZERO)) continue;

    const startYm = resolveStartUnpaidMonth(debt, asOfIsoDate);
    const hasInstallmentCount =
      typeof debt.remainingInstallments === "number" &&
      Number.isInteger(debt.remainingInstallments) &&
      debt.remainingInstallments > 0;

    let simRemaining = remainingDec;
    let simInstallments = hasInstallmentCount ? debt.remainingInstallments! : null;

    for (let idx = 0; idx < monthKeys.length; idx += 1) {
      const ym = monthKeys[idx]!;
      if (ym < startYm) continue;
      if (simRemaining.lte(ZERO)) break;
      if (simInstallments !== null && simInstallments <= 0) break;

      const isFinalInstallment = simInstallments === 1;
      const effectivePayment =
        isFinalInstallment || monthlyDec.gte(simRemaining) ? simRemaining : monthlyDec;
      const paymentTry = effectivePayment.mul(rate);

      totals[idx] = totals[idx]!.plus(paymentTry);
      activeCounts[idx] = activeCounts[idx]! + 1;

      simRemaining = simRemaining.minus(effectivePayment);
      if (simInstallments !== null) {
        simInstallments -= 1;
      }

      if (simRemaining.lte(ZERO) || (simInstallments !== null && simInstallments <= 0)) {
        const regularTry = monthlyDec.mul(rate);
        finishing[idx]!.push({
          id: debt.id,
          title: debt.title,
          monthlyPaymentTry: money2(regularTry),
        });
        freed[idx] = freed[idx]!.plus(regularTry);
        break;
      }
    }
  }

  let totalSixMonthLoadTry = ZERO;
  let totalFreedMonthlyTry = ZERO;
  let hasAnyFinishing = false;

  const months: DebtMonthProjection[] = monthKeys.map((yearMonth, idx) => {
    totalSixMonthLoadTry = totalSixMonthLoadTry.plus(totals[idx]!);
    totalFreedMonthlyTry = totalFreedMonthlyTry.plus(freed[idx]!);
    if (finishing[idx]!.length > 0) hasAnyFinishing = true;
    return {
      yearMonth,
      totalMonthlyLoadTry: money2(totals[idx]!),
      finishingDebts: finishing[idx]!,
      freedMonthlyTry: money2(freed[idx]!),
      activeDebtCount: activeCounts[idx]!,
    };
  });

  return {
    months,
    totalSixMonthLoadTry: money2(totalSixMonthLoadTry),
    totalFreedMonthlyTry: money2(totalFreedMonthlyTry),
    hasAnyFinishing,
  };
}
