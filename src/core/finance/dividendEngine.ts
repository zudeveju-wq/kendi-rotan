import Decimal from "decimal.js";
import type { DecimalInput } from "./index";
import {
  formatScale,
  requireCurrency,
  requireIsoDate,
  requireNonNegativeDecimal,
  requirePositiveDecimal,
  requireSymbolOrId,
} from "./trValidation";
import type { CurrencyCode, NumericString } from "./types";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export interface DividendRecordInput {
  id: string;
  symbol: string;
  payDate: string;
  grossAmount: DecimalInput;
  withholdingTax?: DecimalInput;
  currency: CurrencyCode;
  fxRateTry?: DecimalInput;
  notes?: string;
}

export interface DividendRecord {
  id: string;
  symbol: string;
  payDate: string;
  grossAmount: NumericString;
  withholdingTax: NumericString;
  netAmount: NumericString;
  currency: CurrencyCode;
  fxRateTry: NumericString;
  grossAmountTry: NumericString;
  withholdingTaxTry: NumericString;
  netAmountTry: NumericString;
  notes: string;
}

export interface DividendSymbolBreakdown {
  symbol: string;
  paymentCount: number;
  totalGrossTry: NumericString;
  totalWithholdingTaxTry: NumericString;
  totalNetTry: NumericString;
  sharePct: NumericString;
}

export interface DividendMonthBreakdown {
  month: string;
  paymentCount: number;
  totalNetTry: NumericString;
}

export interface DividendSummaryOptions {
  monthsInPeriod?: number;
  portfolioCostTry?: DecimalInput;
  portfolioMarketValueTry?: DecimalInput;
  annualExpenseTargetTry?: DecimalInput;
}

export interface DividendSummary {
  recordCount: number;
  totalGrossTry: NumericString;
  totalWithholdingTaxTry: NumericString;
  totalNetTry: NumericString;
  monthlyAverageNetTry: NumericString;
  yieldOnCostPct: NumericString | null;
  yieldOnMarketPct: NumericString | null;
  fireExpenseCoveragePct: NumericString | null;
  bySymbol: DividendSymbolBreakdown[];
  byMonth: DividendMonthBreakdown[];
}

/**
 * Temettu kaydini Poka-Yoke kurallariyla dogrular ve TL karsiliklarini hesaplar.
 */
export function createDividendRecord(input: DividendRecordInput): DividendRecord {
  const id = requireSymbolOrId(input.id, "Temettu kimligi");
  const symbol = requireSymbolOrId(input.symbol, "Varlik sembolu").toUpperCase();
  const payDate = requireIsoDate(input.payDate, "Temettu odeme tarihi");
  const currency = requireCurrency(input.currency, "Temettu para birimi");

  const gross = requirePositiveDecimal(input.grossAmount, "Brut temettu tutari");
  const tax =
    input.withholdingTax === undefined
      ? ZERO
      : requireNonNegativeDecimal(input.withholdingTax, "Stopaj vergisi");

  if (tax.gt(gross)) {
    throw new Error("Stopaj vergisi brut temettu tutarindan buyuk olamaz.");
  }

  const fx =
    currency === "TRY" && input.fxRateTry === undefined
      ? new Decimal(1)
      : requirePositiveDecimal(input.fxRateTry ?? "", "Odeme tarihi TL kuru");

  const net = gross.minus(tax);
  const grossTry = gross.mul(fx);
  const taxTry = tax.mul(fx);
  const netTry = net.mul(fx);

  return {
    id,
    symbol,
    payDate,
    grossAmount: formatScale(gross, 2),
    withholdingTax: formatScale(tax, 2),
    netAmount: formatScale(net, 2),
    currency,
    fxRateTry: formatScale(fx, 6),
    grossAmountTry: formatScale(grossTry, 2),
    withholdingTaxTry: formatScale(taxTry, 2),
    netAmountTry: formatScale(netTry, 2),
    notes: (input.notes ?? "").trim(),
  };
}

/**
 * Yillik temettu verimini (%) hesaplar: (yillikTemettu / bazDeger) * 100.
 */
export function calculateDividendYield(
  annualDividend: DecimalInput,
  basisValue: DecimalInput,
): NumericString {
  const dividend = requireNonNegativeDecimal(annualDividend, "Yillik temettu");
  const basis = requirePositiveDecimal(basisValue, "Baz portfoy degeri");
  return formatScale(dividend.div(basis).mul(HUNDRED), 4);
}

/**
 * Temettu kayitlarini ozetler; aylik pasif gelir, verim ve FIRE gider karsilama oranini hesaplar.
 */
export function summarizeDividends(
  records: ReadonlyArray<DividendRecord>,
  options: DividendSummaryOptions = {},
): DividendSummary {
  const months = options.monthsInPeriod ?? 12;
  if (!Number.isInteger(months) || months <= 0) {
    throw new Error("Donem ay sayisi pozitif tam sayi olmalidir.");
  }

  let totalGross = ZERO;
  let totalTax = ZERO;
  let totalNet = ZERO;

  const symbolMap = new Map<
    string,
    { count: number; gross: Decimal; tax: Decimal; net: Decimal }
  >();
  const monthMap = new Map<string, { count: number; net: Decimal }>();

  for (const rec of records) {
    const gross = requirePositiveDecimal(rec.grossAmountTry, "Brut temettu TL");
    const tax = requireNonNegativeDecimal(rec.withholdingTaxTry, "Stopaj TL");
    const net = requireNonNegativeDecimal(rec.netAmountTry, "Net temettu TL");

    totalGross = totalGross.plus(gross);
    totalTax = totalTax.plus(tax);
    totalNet = totalNet.plus(net);

    const symBucket = symbolMap.get(rec.symbol) ?? {
      count: 0,
      gross: ZERO,
      tax: ZERO,
      net: ZERO,
    };
    symBucket.count += 1;
    symBucket.gross = symBucket.gross.plus(gross);
    symBucket.tax = symBucket.tax.plus(tax);
    symBucket.net = symBucket.net.plus(net);
    symbolMap.set(rec.symbol, symBucket);

    const monthKey = rec.payDate.slice(0, 7);
    const monthBucket = monthMap.get(monthKey) ?? { count: 0, net: ZERO };
    monthBucket.count += 1;
    monthBucket.net = monthBucket.net.plus(net);
    monthMap.set(monthKey, monthBucket);
  }

  const bySymbol: DividendSymbolBreakdown[] = Array.from(symbolMap.entries())
    .map(([symbol, data]) => ({
      symbol,
      paymentCount: data.count,
      totalGrossTry: formatScale(data.gross, 2),
      totalWithholdingTaxTry: formatScale(data.tax, 2),
      totalNetTry: formatScale(data.net, 2),
      sharePct: totalNet.gt(0) ? formatScale(data.net.div(totalNet).mul(HUNDRED), 2) : "0.00",
    }))
    .sort((a, b) => new Decimal(b.totalNetTry).cmp(new Decimal(a.totalNetTry)));

  const byMonth: DividendMonthBreakdown[] = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, data]) => ({
      month,
      paymentCount: data.count,
      totalNetTry: formatScale(data.net, 2),
    }));

  const monthlyAvg = totalNet.div(months);
  const annualizedNet = monthlyAvg.mul(12);

  const yieldOnCostPct =
    options.portfolioCostTry !== undefined
      ? calculateDividendYield(annualizedNet, options.portfolioCostTry)
      : null;

  const yieldOnMarketPct =
    options.portfolioMarketValueTry !== undefined
      ? calculateDividendYield(annualizedNet, options.portfolioMarketValueTry)
      : null;

  const fireExpenseCoveragePct =
    options.annualExpenseTargetTry !== undefined
      ? formatScale(
          annualizedNet
            .div(requirePositiveDecimal(options.annualExpenseTargetTry, "Yillik gider hedefi"))
            .mul(HUNDRED),
          2,
        )
      : null;

  return {
    recordCount: records.length,
    totalGrossTry: formatScale(totalGross, 2),
    totalWithholdingTaxTry: formatScale(totalTax, 2),
    totalNetTry: formatScale(totalNet, 2),
    monthlyAverageNetTry: formatScale(monthlyAvg, 2),
    yieldOnCostPct,
    yieldOnMarketPct,
    fireExpenseCoveragePct,
    bySymbol,
    byMonth,
  };
}
