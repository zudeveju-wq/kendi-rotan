import {
  formatBenchmarkPriceRange,
  PRIVACY_MASK,
  type BenchmarkComparisonResult,
  type CurrencyCode,
  type OhlcPoint,
  type TermDepositCalculation,
  type TermDepositRecord,
} from "@/core/finance";
import { formatTrPercentMax4, hasRoundingDiscrepancy } from "./buildOverviewExplanations";
import { EXPLANATION_COPY } from "./explanationCopy";
import type { ExplanationPayload, ExplanationRow } from "./explanationTypes";

export function resolveBenchmarkSeries(
  overridden: ReadonlyArray<OhlcPoint> | undefined,
  fetched: { key: string; points: OhlcPoint[] } | null,
  requestKey: string,
  loading: boolean,
): { points: ReadonlyArray<OhlcPoint>; ready: boolean } {
  if (overridden !== undefined) {
    return { points: overridden, ready: !loading };
  }
  const matched = fetched?.key === requestKey;
  return { points: matched ? fetched.points : [], ready: matched && !loading };
}

export interface BenchmarkExplanationInput {
  comparison: BenchmarkComparisonResult;
  displayCurrency: CurrencyCode;
  benchmarkCurrency: "TRY" | "USD";
  ready?: boolean;
}

export function buildBenchmarkExplanation({
  comparison,
  displayCurrency,
  benchmarkCurrency,
  ready = true,
}: BenchmarkExplanationInput): ExplanationPayload | null {
  if (
    !ready ||
    !comparison.hasEnoughData ||
    comparison.portfolioReturnPct === null ||
    comparison.benchmarkReturnPct === null ||
    comparison.alphaPct === null
  ) {
    return null;
  }

  const priceRangeText = formatBenchmarkPriceRange(comparison, false, PRIVACY_MASK) ?? "—";
  const maskedPriceRangeText = formatBenchmarkPriceRange(comparison, true, PRIVACY_MASK) ?? "—";

  const dateRangeText =
    comparison.startIsoDate && comparison.endIsoDate
      ? `${comparison.startIsoDate} → ${comparison.endIsoDate}`
      : "—";

  const rows: ExplanationRow[] = [
    {
      kind: "percent",
      label: "Portföy değişimi",
      value: comparison.portfolioReturnPct,
      maskWhenPrivate: false,
    },
    {
      kind: "percent",
      label: `${comparison.benchmarkLabel} değişimi`,
      value: comparison.benchmarkReturnPct,
      maskWhenPrivate: false,
      operator: "−",
    },
    {
      kind: "percent",
      label: "Fark",
      value: comparison.alphaPct,
      maskWhenPrivate: false,
      operator: "=",
      emphasize: true,
    },
    {
      kind: "text",
      label: "Gösterge ilk ve son fiyatı",
      textValue: priceRangeText,
      maskedTextValue: maskedPriceRangeText,
    },
    {
      kind: "text",
      label: "Tarih aralığı",
      textValue: dateRangeText,
    },
  ];

  const scopeNotes: string[] = [EXPLANATION_COPY.benchmark.cashflowNote];
  if (displayCurrency !== benchmarkCurrency) {
    scopeNotes.push(
      benchmarkCurrency === "USD"
        ? EXPLANATION_COPY.benchmark.usdBenchTryPortfolioNote
        : EXPLANATION_COPY.benchmark.tryBenchUsdPortfolioNote,
    );
  }

  return {
    id: "benchmark",
    buttonAriaLabel: EXPLANATION_COPY.benchmark.ariaLabel,
    title: EXPLANATION_COPY.benchmark.ariaLabel,
    meaning: EXPLANATION_COPY.benchmark.meaning,
    rows,
    scopeNotes,
  };
}

export interface TermDepositExplanationInput {
  record: TermDepositRecord;
  calculation: TermDepositCalculation;
}

export function buildTermDepositExplanation({
  record,
  calculation,
}: TermDepositExplanationInput): ExplanationPayload {
  const rateLabel = formatTrPercentMax4(record.annualGrossRate, false);
  const taxLabel = formatTrPercentMax4(record.withholdingTaxRate, false);
  const currency = record.currency;

  const rows: ExplanationRow[] = [
    {
      kind: "money",
      label: "Anapara",
      amount: record.principal,
      currency,
    },
    {
      kind: "money",
      label: `Brüt faiz (${rateLabel} × ${calculation.termDays} gün ÷ 365)`,
      amount: calculation.grossInterest,
      currency,
    },
    {
      kind: "money",
      label: `Stopaj (${taxLabel})`,
      amount: calculation.withholdingTax,
      currency,
      operator: "−",
    },
    {
      kind: "money",
      label: "Vade sonu net faiz",
      amount: calculation.netInterest,
      currency,
      operator: "=",
    },
    {
      kind: "money",
      label: "Bugünkü değer",
      amount: calculation.currentEstimatedValue,
      currency,
      emphasize: true,
      secondaryLabel: `Bugüne işleyen net faiz (${calculation.elapsedDays}/${calculation.termDays} gün)`,
      secondaryAmount: calculation.accruedNetInterest,
      secondaryCurrency: currency,
    },
  ];

  const scopeNotes: string[] = [
    EXPLANATION_COPY.termDeposit.userRateNote,
    EXPLANATION_COPY.termDeposit.bankDiffNote,
  ];
  if (
    hasRoundingDiscrepancy(
      [
        { amount: calculation.grossInterest, sign: 1 },
        { amount: calculation.withholdingTax, sign: -1 },
      ],
      calculation.netInterest,
    )
  ) {
    scopeNotes.push(EXPLANATION_COPY.roundingNote);
  }

  return {
    id: "termDeposit",
    buttonAriaLabel: EXPLANATION_COPY.termDeposit.ariaLabel,
    title: EXPLANATION_COPY.termDeposit.ariaLabel,
    meaning: EXPLANATION_COPY.termDeposit.meaning,
    rows,
    scopeNotes,
  };
}
