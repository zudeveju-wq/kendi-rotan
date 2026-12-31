import Decimal from "decimal.js";
import {
  RECURRING_ENTRY_ID_PREFIX,
  toDecimal,
  type BesNetWorthBreakdown,
  type CurrencyCode,
  type FinancialXRayResult,
} from "@/core/finance";
import { EXPLANATION_COPY } from "./explanationCopy";
import type { ExplanationPayload, ExplanationRow } from "./explanationTypes";

function round2(value: string): Decimal {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function hasRoundingDiscrepancy(
  parts: ReadonlyArray<{ amount: string; sign: 1 | -1 }>,
  expectedTotal: string,
): boolean {
  const sumRounded = parts.reduce(
    (acc, item) => acc.plus(round2(item.amount).mul(item.sign)),
    toDecimal("0"),
  );
  return !sumRounded.eq(round2(expectedTotal));
}

export function formatTrPercentMax4(rawRatioOrPct: string, isRatio: boolean): string {
  const pct = isRatio ? toDecimal(rawRatioOrPct).mul(100) : toDecimal(rawRatioOrPct);
  const fixed = pct.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
  return `%${fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "").replace(".", ",")}`;
}

export function formatTrPercentPlain(rawRatioOrPct: string, isRatio: boolean): string {
  return formatTrPercentMax4(rawRatioOrPct, isRatio);
}

function parsePositiveDecimal(raw: string): Decimal | null {
  try {
    const dec = toDecimal(raw);
    return dec.isFinite() && dec.gt(0) ? dec : null;
  } catch {
    return null;
  }
}

export function formatTrRateMax4(rawRate: string): string {
  const fixed = toDecimal(rawRate).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
  return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "").replace(".", ",");
}

export interface NetWorthExplanationInput {
  xray: FinancialXRayResult;
  besBreakdown?: BesNetWorthBreakdown | null;
  displayCurrency: CurrencyCode;
  usdTryRate: string;
}

export function buildNetWorthExplanation({
  xray,
  besBreakdown,
  displayCurrency,
  usdTryRate,
}: NetWorthExplanationInput): ExplanationPayload {
  const grossWorthTry = xray.grossWorthTry ?? xray.netWorthTry;
  const termDepositTotalTry = xray.termDepositTotalTry ?? "0.00";
  const deductedDebtTry = xray.deductedDebtTry ?? "0.00";
  const debtTotalRemainingTry = xray.debtTotalRemainingTry ?? "0.00";

  const assetsTry = Decimal.max(
    0,
    toDecimal(grossWorthTry).minus(toDecimal(termDepositTotalTry)),
  ).toFixed(2);
  const tdTotal = toDecimal(termDepositTotalTry);
  const deductedDebt = toDecimal(deductedDebtTry);

  const rows: ExplanationRow[] = [
    { kind: "money", label: "Varlıklar", amount: assetsTry, currency: "TRY" },
  ];
  const roundingParts: Array<{ amount: string; sign: 1 | -1 }> = [
    { amount: assetsTry, sign: 1 },
  ];

  if (tdTotal.gt(0)) {
    rows.push({
      kind: "money",
      label: "Vadeli mevduat",
      amount: termDepositTotalTry,
      currency: "TRY",
      operator: "+",
    });
    roundingParts.push({ amount: termDepositTotalTry, sign: 1 });
  }

  if (deductedDebt.gt(0)) {
    rows.push({
      kind: "money",
      label: "Düşülen borç",
      amount: deductedDebtTry,
      currency: "TRY",
      operator: "−",
    });
    roundingParts.push({ amount: deductedDebtTry, sign: -1 });
  }

  rows.push({
    kind: "money",
    label: "Net varlık",
    amount: xray.netWorthTry,
    currency: "TRY",
    operator: "=",
    emphasize: true,
  });

  const scopeNotes: string[] = [];
  if (displayCurrency === "USD") {
    const rateDec = parsePositiveDecimal(usdTryRate);
    if (rateDec) {
      const netUsd = toDecimal(xray.netWorthTry)
        .div(rateDec)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2);
      const rateLabel = formatTrRateMax4(usdTryRate);
      rows.push({
        kind: "money",
        label: `USD karşılığı (kur: ${rateLabel} TL)`,
        amount: netUsd,
        currency: "USD",
      });
    } else {
      scopeNotes.push(EXPLANATION_COPY.netWorth.missingUsdRateNote);
    }
  }

  const missingFx = Array.from(
    new Set([
      ...(xray.termDepositMissingFxCurrencies ?? []),
      ...(xray.debtMissingFxCurrencies ?? []),
    ]),
  );
  if (missingFx.length > 0) {
    scopeNotes.push(EXPLANATION_COPY.netWorth.approxFxNote(missingFx.join(", ")));
  }

  if (besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0)) {
    scopeNotes.push(EXPLANATION_COPY.netWorth.unvestedBesNote);
  }
  if ((xray.debtActiveCount ?? 0) > 0 && deductedDebt.lt(toDecimal(debtTotalRemainingTry))) {
    scopeNotes.push(EXPLANATION_COPY.netWorth.partialDebtNote);
  }
  if (hasRoundingDiscrepancy(roundingParts, xray.netWorthTry)) {
    scopeNotes.push(EXPLANATION_COPY.roundingNote);
  }

  return {
    id: "netWorth",
    buttonAriaLabel: EXPLANATION_COPY.netWorth.ariaLabel,
    title: EXPLANATION_COPY.netWorth.ariaLabel,
    meaning: EXPLANATION_COPY.netWorth.meaning,
    rows,
    scopeNotes,
  };
}

export interface SavingsRateExplanationInput {
  totalIncome: string;
  totalExpense: string;
  netCashflow: string;
  savingsRatePct: string;
  manualCount?: number;
  recurringCount?: number;
  hasNonTryEntries?: boolean;
  monthLabel?: string;
  isCurrentMonth?: boolean;
}

export function buildSavingsRateExplanation({
  totalIncome,
  totalExpense,
  netCashflow,
  savingsRatePct,
  manualCount = 0,
  recurringCount = 0,
  hasNonTryEntries = false,
  monthLabel,
  isCurrentMonth = true,
}: SavingsRateExplanationInput): ExplanationPayload {
  const incomeDec = toDecimal(totalIncome);
  const expenseDec = toDecimal(totalExpense);
  const rows: ExplanationRow[] = [
    { kind: "money", label: "Gelir", amount: totalIncome, currency: "TRY" },
  ];

  if (expenseDec.gt(0) || incomeDec.gt(0)) {
    rows.push({
      kind: "money",
      label: "Gider",
      amount: totalExpense,
      currency: "TRY",
      operator: "−",
    });
  }

  rows.push({
    kind: "money",
    label: "Net nakit akışı",
    amount: netCashflow,
    currency: "TRY",
    operator: "=",
    emphasize: incomeDec.lte(0),
  });

  if (incomeDec.gt(0)) {
    rows.push({
      kind: "percent",
      label: "Tasarruf oranı (Net ÷ Gelir)",
      value: savingsRatePct,
      maskWhenPrivate: false,
      operator: "=",
      emphasize: true,
    });
  }

  const scopeNotes: string[] = [];
  if (incomeDec.lte(0)) {
    scopeNotes.push(
      isCurrentMonth || !monthLabel
        ? EXPLANATION_COPY.savingsRate.zeroIncomeThisMonth
        : EXPLANATION_COPY.savingsRate.zeroIncomeForMonth(monthLabel),
    );
  }
  if (manualCount + recurringCount > 0) {
    scopeNotes.push(EXPLANATION_COPY.savingsRate.recordCountsNote(manualCount, recurringCount));
  }
  if (hasNonTryEntries) {
    scopeNotes.push(EXPLANATION_COPY.savingsRate.nonTryExcludedNote);
  }

  return {
    id: "savingsRate",
    buttonAriaLabel: EXPLANATION_COPY.savingsRate.ariaLabel,
    title: EXPLANATION_COPY.savingsRate.ariaLabel,
    meaning: EXPLANATION_COPY.savingsRate.meaning,
    rows,
    scopeNotes,
  };
}

export interface FireGoalExplanationInput {
  annualExpense: string;
  withdrawalRate: string;
  currentPortfolio: string;
  fireTarget: string;
  fireProgressPct: string;
  monthlyContribution: string;
  expectedRealReturn: string;
  fireRunwayLabel: string;
}

export function buildFireGoalExplanation({
  annualExpense,
  withdrawalRate,
  currentPortfolio,
  fireTarget,
  fireProgressPct,
  monthlyContribution,
  expectedRealReturn,
  fireRunwayLabel,
}: FireGoalExplanationInput): ExplanationPayload {
  const withdrawalPct = formatTrPercentMax4(withdrawalRate, true);
  const realReturnPct = formatTrPercentMax4(expectedRealReturn, true);

  const rows: ExplanationRow[] = [
    {
      kind: "money",
      label: `Yıllık harcama (çekim ${withdrawalPct})`,
      amount: annualExpense,
      currency: "TRY",
    },
    {
      kind: "money",
      label: "Hedef (Harcama ÷ çekim oranı)",
      amount: fireTarget,
      currency: "TRY",
      operator: "=",
    },
    {
      kind: "money",
      label: "Hesaba giren birikim",
      amount: currentPortfolio,
      currency: "TRY",
    },
    {
      kind: "percent",
      label: "İlerleme (Birikim ÷ hedef)",
      value: fireProgressPct,
      maskWhenPrivate: true,
      operator: "=",
    },
    {
      kind: "runway",
      label: `Tahmini süre (reel getiri ${realReturnPct})`,
      runwayLabel: fireRunwayLabel,
      secondaryLabel: "Aylık katkı",
      secondaryAmount: monthlyContribution,
      secondaryCurrency: "TRY",
      emphasize: true,
    },
  ];

  return {
    id: "fireGoal",
    buttonAriaLabel: EXPLANATION_COPY.fireGoal.ariaLabel,
    title: EXPLANATION_COPY.fireGoal.ariaLabel,
    meaning: EXPLANATION_COPY.fireGoal.meaning,
    rows,
    scopeNotes: [
      EXPLANATION_COPY.fireGoal.scopeNoteExclusions,
      EXPLANATION_COPY.fireGoal.scopeNoteAssumption,
    ],
  };
}

export function buildXRaySavingsExplanation(summary?: {
  totalIncome: string;
  totalExpense?: string;
  netCashflow: string;
  savingsRatePct: string;
  manualEntryCount?: number;
  recurringTemplateCount?: number;
  hasNonTryEntries?: boolean;
}): ExplanationPayload | null {
  if (!summary) return null;
  const resolvedExpense =
    summary.totalExpense ??
    toDecimal(summary.totalIncome).minus(toDecimal(summary.netCashflow)).toFixed(2);
  return buildSavingsRateExplanation({
    totalIncome: summary.totalIncome,
    totalExpense: resolvedExpense,
    netCashflow: summary.netCashflow,
    savingsRatePct: summary.savingsRatePct,
    manualCount: summary.manualEntryCount,
    recurringCount: summary.recurringTemplateCount,
    hasNonTryEntries: summary.hasNonTryEntries,
    isCurrentMonth: true,
  });
}

export function buildBudgetSavingsExplanation(
  summary: { totalIncome: string; totalExpense: string; netCashflow: string; savingsRatePct: string },
  entries: ReadonlyArray<{ id: string; currency?: CurrencyCode }>,
  monthLabel: string,
  isCurrentMonth: boolean,
): ExplanationPayload {
  const tryEntries = entries.filter((item) => !item.currency || item.currency === "TRY");
  const recurringCount = tryEntries.filter((item) => item.id.startsWith(RECURRING_ENTRY_ID_PREFIX)).length;
  return buildSavingsRateExplanation({
    totalIncome: summary.totalIncome,
    totalExpense: summary.totalExpense,
    netCashflow: summary.netCashflow,
    savingsRatePct: summary.savingsRatePct,
    manualCount: tryEntries.length - recurringCount,
    recurringCount,
    hasNonTryEntries: entries.length > tryEntries.length,
    monthLabel,
    isCurrentMonth,
  });
}
