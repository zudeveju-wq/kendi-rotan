import Decimal from "decimal.js";
import { isValidIsoDate } from "./cashflowEngine";
import type { DecimalInput } from "./index";
import { addIsoDays, diffIsoDays } from "./termDepositDates";
export { addIsoDays, diffIsoDays };
import type { CurrencyCode, NumericString } from "./types";
import {
  TERM_DEPOSIT_BANK_MAX_LEN,
  TERM_DEPOSIT_MAX_RECORDS,
  TERM_DEPOSIT_NOTE_MAX_LEN,
  type TermDepositCalculation,
  type TermDepositFxRates,
  type TermDepositInput,
  type TermDepositRecord,
  type TermDepositRenewalOptions,
  type TermDepositSummary,
  type TermDepositSummaryItem,
} from "./termDepositTypes";

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const DAYS_IN_YEAR = new Decimal(365);
const VALID_CURRENCIES = new Set<CurrencyCode>(["TRY", "USD", "EUR"]);
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T/;

function money2(value: Decimal): NumericString {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function rate4(value: Decimal): NumericString {
  const fixed = value.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
  return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function parseStrictDecimal(value: DecimalInput, label: string): Decimal {
  if (typeof value === "string" && value.trim() === "") {
    throw new Error(`${label} boş olamaz.`);
  }
  const normalized = typeof value === "string" ? value.trim() : value;
  const parsed = new Decimal(normalized);
  if (!parsed.isFinite()) {
    throw new Error(`${label} geçerli bir sayı olmalıdır.`);
  }
  return parsed;
}

/**
 * Bilgi amaçlı varsayılan TR stopaj önerisi (yatırım/vergi tavsiyesi değildir).
 * Kullanıcı formda kendi bankasının oranını serbestçe düzenleyebilir.
 */
export function suggestDefaultWithholdingTaxRate(
  currency: CurrencyCode,
  termDays: number,
): NumericString {
  if (currency !== "TRY") return "25";
  if (termDays <= 182) return "17.5";
  if (termDays <= 365) return "15";
  return "10";
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function sanitizeOptionalIsoTimestamp(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!ISO_TS_RE.test(trimmed)) return undefined;
  return Number.isNaN(Date.parse(trimmed)) ? undefined : trimmed;
}

/**
 * Vadeli mevduat kaydını doğrular ve normalize eder.
 * Geçersiz tutar, negatif oran veya startDate >= maturityDate durumunda hata fırlatır.
 */
export function createTermDepositRecord(input: TermDepositInput): TermDepositRecord {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id || id.length > 100) {
    throw new Error("Mevduat kimliği (id) geçersiz.");
  }
  if (!VALID_CURRENCIES.has(input.currency)) {
    throw new Error("Para birimi TRY, USD veya EUR olmalıdır.");
  }

  const principal = parseStrictDecimal(input.principal, "Anapara");
  if (principal.lte(ZERO)) {
    throw new Error("Anapara sıfırdan büyük olmalıdır.");
  }

  const annualGrossRate = parseStrictDecimal(input.annualGrossRate, "Yıllık brüt faiz oranı");
  if (annualGrossRate.isNegative() || annualGrossRate.gt(1000)) {
    throw new Error("Yıllık brüt faiz oranı %0 ile %1000 arasında olmalıdır.");
  }

  const withholdingTaxRate = parseStrictDecimal(input.withholdingTaxRate, "Stopaj oranı");
  if (withholdingTaxRate.isNegative() || withholdingTaxRate.gt(100)) {
    throw new Error("Stopaj oranı %0 ile %100 arasında olmalıdır.");
  }

  const termDays = diffIsoDays(input.startDate, input.maturityDate);
  if (termDays < 1) {
    throw new Error("Vade sonu tarihi, başlangıç tarihinden en az 1 gün sonra olmalıdır.");
  }

  const status = input.status === "closed" ? "closed" : "active";
  const bankName = sanitizeOptionalText(input.bankName, TERM_DEPOSIT_BANK_MAX_LEN);
  const note = sanitizeOptionalText(input.note, TERM_DEPOSIT_NOTE_MAX_LEN);
  const closedAt = sanitizeOptionalIsoTimestamp(input.closedAt) ?? (
    typeof input.closedAt === "string" && isValidIsoDate(input.closedAt) ? input.closedAt : undefined
  );
  const updatedAt =
    sanitizeOptionalIsoTimestamp(input.updatedAt) ??
    (isValidIsoDate(input.startDate) ? `${input.startDate}T00:00:00.000Z` : "1970-01-01T00:00:00.000Z");
  const deletedAt = sanitizeOptionalIsoTimestamp(input.deletedAt);

  return {
    id,
    ...(bankName ? { bankName } : {}),
    currency: input.currency,
    principal: money2(principal),
    annualGrossRate: rate4(annualGrossRate),
    withholdingTaxRate: rate4(withholdingTaxRate),
    startDate: input.startDate,
    maturityDate: input.maturityDate,
    status,
    ...(closedAt ? { closedAt } : {}),
    ...(note ? { note } : {}),
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
  };
}

/**
 * 365 gün esaslı basit vadeli mevduat hesabını tamamen decimal.js ile gerçekleştirir.
 */
export function calculateTermDeposit(
  record: Pick<
    TermDepositRecord,
    "principal" | "annualGrossRate" | "withholdingTaxRate" | "startDate" | "maturityDate" | "status"
  >,
  asOfDate: string,
): TermDepositCalculation {
  const principal = parseStrictDecimal(record.principal, "Anapara");
  if (principal.lte(ZERO)) {
    throw new Error("Anapara sıfırdan büyük olmalıdır.");
  }
  const annualGrossRate = parseStrictDecimal(record.annualGrossRate, "Yıllık brüt faiz oranı");
  const withholdingTaxRate = parseStrictDecimal(record.withholdingTaxRate, "Stopaj oranı");
  if (annualGrossRate.isNegative() || withholdingTaxRate.isNegative() || withholdingTaxRate.gt(100)) {
    throw new Error("Faiz veya stopaj oranı geçersiz.");
  }

  const termDays = diffIsoDays(record.startDate, record.maturityDate);
  if (termDays < 1) {
    throw new Error("Vade süresi en az 1 gün olmalıdır.");
  }

  const termDaysDec = new Decimal(termDays);
  const grossInterestDec = principal
    .mul(annualGrossRate.div(HUNDRED))
    .mul(termDaysDec.div(DAYS_IN_YEAR));
  const withholdingTaxDec = grossInterestDec.mul(withholdingTaxRate.div(HUNDRED));
  const netInterestDec = grossInterestDec.minus(withholdingTaxDec);
  const maturityTotalDec = principal.plus(netInterestDec);

  const rawElapsed = diffIsoDays(record.startDate, asOfDate);
  const elapsedDays = Math.max(0, Math.min(termDays, rawElapsed));
  const remainingDays = termDays - elapsedDays;

  const accruedNetInterestDec =
    elapsedDays === termDays
      ? netInterestDec
      : netInterestDec.mul(new Decimal(elapsedDays).div(termDaysDec));
  const currentEstimatedValueDec = principal.plus(accruedNetInterestDec);

  const isMatured = remainingDays === 0 && record.status === "active";
  const isExpiringSoon = record.status === "active" && remainingDays > 0 && remainingDays <= 7;

  return {
    termDays,
    elapsedDays,
    remainingDays,
    grossInterest: money2(grossInterestDec),
    withholdingTax: money2(withholdingTaxDec),
    netInterest: money2(netInterestDec),
    maturityTotal: money2(maturityTotalDec),
    accruedNetInterest: money2(accruedNetInterestDec),
    currentEstimatedValue: money2(currentEstimatedValueDec),
    isMatured,
    isExpiringSoon,
  };
}

/**
 * Temdit (Vade Yenileme): mevcut mevduatı kapatıp aynı gün sayısında yeni aktif kayıt üretir.
 */
export function buildTermDepositRenewal(
  current: TermDepositRecord,
  options: TermDepositRenewalOptions,
): { closedRecord: TermDepositRecord; renewedRecord: TermDepositRecord } {
  const calc = calculateTermDeposit(current, current.maturityDate);
  const newPrincipal =
    options.mode === "principal_plus_net" ? calc.maturityTotal : current.principal;
  const newStartDate = options.newStartDate ?? current.maturityDate;
  const termDays = options.newTermDays ?? calc.termDays;
  if (!Number.isInteger(termDays) || termDays < 1) {
    throw new Error("Yeni vade süresi en az 1 gün olmalıdır.");
  }
  const newMaturityDate = addIsoDays(newStartDate, termDays);
  const closedRecord: TermDepositRecord = {
    ...current,
    status: "closed",
    closedAt: options.updatedAt,
    updatedAt: options.updatedAt,
  };
  const renewedRecord = createTermDepositRecord({
    id: options.newId,
    bankName: options.bankName ?? current.bankName,
    currency: current.currency,
    principal: newPrincipal,
    annualGrossRate: options.newAnnualGrossRate ?? current.annualGrossRate,
    withholdingTaxRate: options.newWithholdingTaxRate ?? current.withholdingTaxRate,
    startDate: newStartDate,
    maturityDate: newMaturityDate,
    status: "active",
    note: options.note ?? current.note,
    updatedAt: options.updatedAt,
  });
  return { closedRecord, renewedRecord };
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

export function resolveTermDepositFxRate(
  currency: CurrencyCode,
  fxRates: TermDepositFxRates | undefined,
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
 * Aktif (status === 'active' && !deletedAt) mevduatların güncel tahminî TL değerini toplar.
 */
export function summarizeActiveTermDeposits(
  deposits: ReadonlyArray<TermDepositRecord> | undefined,
  asOfDate: string,
  fxRates?: TermDepositFxRates,
  fallbackUsdTryRate?: DecimalInput,
): TermDepositSummary {
  let totalValueTry = ZERO;
  let totalPrincipalTry = ZERO;
  let totalAccruedNetInterestTry = ZERO;
  let totalMaturityNetInterestTry = ZERO;
  let activeCount = 0;
  let maturedCount = 0;
  let expiringSoonCount = 0;
  const missingSet = new Set<CurrencyCode>();
  const items: TermDepositSummaryItem[] = [];

  for (const record of deposits ?? []) {
    if (record.status !== "active" || record.deletedAt) continue;
    let calculation: TermDepositCalculation;
    try {
      calculation = calculateTermDeposit(record, asOfDate);
    } catch {
      continue;
    }
    const { rate, missing } = resolveTermDepositFxRate(record.currency, fxRates, fallbackUsdTryRate);
    if (missing) missingSet.add(record.currency);

    const currentValueTryDec = new Decimal(calculation.currentEstimatedValue).mul(rate);
    const principalTryDec = new Decimal(record.principal).mul(rate);
    const accruedTryDec = new Decimal(calculation.accruedNetInterest).mul(rate);
    const maturityNetTryDec = new Decimal(calculation.netInterest).mul(rate);

    totalValueTry = totalValueTry.plus(currentValueTryDec);
    totalPrincipalTry = totalPrincipalTry.plus(principalTryDec);
    totalAccruedNetInterestTry = totalAccruedNetInterestTry.plus(accruedTryDec);
    totalMaturityNetInterestTry = totalMaturityNetInterestTry.plus(maturityNetTryDec);
    activeCount += 1;
    if (calculation.isMatured) maturedCount += 1;
    if (calculation.isExpiringSoon) expiringSoonCount += 1;

    items.push({
      record,
      calculation,
      fxRateUsed: rate.toFixed(6),
      currentValueTry: money2(currentValueTryDec),
      principalTry: money2(principalTryDec),
      maturityNetInterestTry: money2(maturityNetTryDec),
    });
  }

  return {
    totalValueTry: money2(totalValueTry),
    totalPrincipalTry: money2(totalPrincipalTry),
    totalAccruedNetInterestTry: money2(totalAccruedNetInterestTry),
    totalMaturityNetInterestTry: money2(totalMaturityNetInterestTry),
    activeCount,
    maturedCount,
    expiringSoonCount,
    missingFxCurrencies: Array.from(missingSet),
    items,
  };
}

/**
 * Dış kaynaktan (yerel depo, JSON yedek, Drive) gelen mevduat listesini sıkı doğrular.
 * Geçersiz veya sınırı aşan kayıtlar sessizce elenir.
 */
export function sanitizeTermDeposits(raw: unknown): TermDepositRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: TermDepositRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= TERM_DEPOSIT_MAX_RECORDS) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (!Object.hasOwn(obj, "id") || !Object.hasOwn(obj, "currency")) continue;
    if (typeof obj.principal !== "string" || typeof obj.annualGrossRate !== "string") continue;
    if (typeof obj.withholdingTaxRate !== "string") continue;
    if (typeof obj.startDate !== "string" || typeof obj.maturityDate !== "string") continue;
    try {
      const valid = createTermDepositRecord({
        id: String(obj.id),
        bankName: typeof obj.bankName === "string" ? obj.bankName : undefined,
        currency: obj.currency as CurrencyCode,
        principal: obj.principal,
        annualGrossRate: obj.annualGrossRate,
        withholdingTaxRate: obj.withholdingTaxRate,
        startDate: obj.startDate,
        maturityDate: obj.maturityDate,
        status: obj.status === "closed" ? "closed" : "active",
        closedAt: typeof obj.closedAt === "string" ? obj.closedAt : undefined,
        note: typeof obj.note === "string" ? obj.note : undefined,
        updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
        deletedAt: typeof obj.deletedAt === "string" ? obj.deletedAt : undefined,
      });
      if (seen.has(valid.id)) continue;
      seen.add(valid.id);
      out.push(valid);
    } catch {
      // Bozuk kayit sessizce elenir
    }
  }
  return out;
}
