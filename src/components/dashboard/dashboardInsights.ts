import {
  calculateIpoCeilingScenarios,
  calculateRealPortfolioReturn,
  createBesContributionRecord,
  createDividendRecord,
  summarizeBesPortfolio,
  summarizeDividends,
} from "@/core/finance";

export function buildDashboardInsights(annualExpense: string) {
  return {
    dividendSummary: summarizeDividends(
      [
        createDividendRecord({
          id: "div-1",
          symbol: "THYAO.IS",
          payDate: "2026-04-15",
          grossAmount: "15000",
          withholdingTax: "1500",
          currency: "TRY",
        }),
      ],
      { portfolioCostTry: "250000", annualExpenseTargetTry: annualExpense },
    ),
    besSummary: summarizeBesPortfolio(
      [
        createBesContributionRecord({
          id: "bes-1",
          contributionDate: "2026-01-10",
          amount: "50000",
        }),
      ],
      { defaultAnnualGrossMinimumWage: "240030", tenureYears: "4" },
    ),
    realReturn: calculateRealPortfolioReturn({
      initialValueTry: "1000000",
      endingNominalValueTry: "1550000",
      inflationPct: "44.00",
    }),
    ipoScenario: calculateIpoCeilingScenarios({
      symbol: "KENDI",
      lotCount: "10",
      ipoPrice: "50.00",
      ceilingDays: 5,
    }),
  };
}
