import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import {
  buildDashboardInsights,
  buildLiveDashboardInsights,
  summarizeActiveMonthCashflow,
} from "@/components/dashboard/dashboardInsights";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { tr } from "@/content/tr";
import {
  calculateBesNetWorthBreakdown,
  calculateContractVesting,
  createAssetHolding,
  createBesContract,
  createCashflowEntry,
  createRecurringTemplate,
  mergeManualAndRecurringCashflows,
  summarizeCashflows,
  type BesContract,
} from "@/core/finance";

const ACTIVE_MONTH = "2026-12";
const AS_OF = "2026-12-06";

function money(value: Decimal): string {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function besContract(id: string, startDate: string): BesContract {
  return createBesContract({
    id,
    provider: "AgeSA",
    label: id,
    startDate,
    funds: [{ symbol: "AEY", weightPercent: "100" }],
    recurringPlan: {
      enabled: false,
      amountTry: "0",
      dayOfMonth: 1,
      paymentMethod: "BANK_ACCOUNT",
    },
  });
}

function stateFund(id: string, symbol: string, value: string, besContractId?: string) {
  return {
    ...createAssetHolding({
      id,
      symbol,
      name: `${symbol} Devlet Katkisi EYF`,
      assetClass: "FUND",
      subType: "EMEKLILIK",
      currency: "TRY",
      quantity: "1",
      marketValueTry: value,
      costTry: value,
    }),
    isBesStateContribution: true as const,
    ...(besContractId ? { besContractId } : {}),
  };
}

describe("Özet ve FIRE aktif ay nakit akışı", () => {
  it("tekil kayıtlar ve aktif şablonlar aynı net akış ile tasarruf oranını üretir", () => {
    const manualIncome = createCashflowEntry({
      id: "cf-maas",
      flowType: "INCOME",
      category: "SALARY",
      amount: "10000.55",
      currency: "TRY",
      flowDate: "2026-12-05",
    });
    const manualExpense = createCashflowEntry({
      id: "cf-kira",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "4321.09",
      currency: "TRY",
      flowDate: "2026-12-18",
    });
    const otherMonth = createCashflowEntry({
      id: "cf-eski",
      flowType: "INCOME",
      category: "FREELANCE",
      amount: "8000.00",
      currency: "TRY",
      flowDate: "2026-11-02",
    });
    const activeSalary = createRecurringTemplate({
      id: "tpl-maas",
      title: "Maas",
      flowType: "INCOME",
      category: "SALARY",
      amount: "25000.10",
      currency: "TRY",
      dayOfMonth: 1,
      startMonth: "2026-01",
      active: true,
    });
    const inactiveRent = createRecurringTemplate({
      id: "tpl-pasif",
      title: "Eski kira",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "777.77",
      currency: "TRY",
      dayOfMonth: 5,
      startMonth: "2026-01",
      active: false,
    });
    const cashflows = [manualIncome, manualExpense, otherMonth];
    const templates = [activeSalary, inactiveRent];

    const overview = summarizeActiveMonthCashflow(cashflows, templates, ACTIVE_MONTH);
    const fireEntries = mergeManualAndRecurringCashflows(cashflows, templates, [ACTIVE_MONTH]).filter(
      (entry) => entry.flowDate.startsWith(ACTIVE_MONTH),
    );
    const fire = summarizeCashflows(fireEntries, { currency: "TRY" });
    const income = new Decimal("10000.55").plus("25000.10");
    const net = income.minus("4321.09");
    const rate = net.div(income).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    expect(overview.netCashflow).toBe(fire.netCashflow);
    expect(overview.savingsRatePct).toBe(fire.savingsRatePct);
    expect(overview.netCashflow).toBe(money(net));
    expect(overview.savingsRatePct).toBe(rate.toFixed(2));

    const live = buildLiveDashboardInsights({
      annualExpense: "120000",
      holdings: [],
      cashflows,
      recurringTemplates: templates,
      activeMonth: ACTIVE_MONTH,
    });
    expect(live.activeMonthCashflow.netCashflow).toBe(fire.netCashflow);
    expect(live.activeMonthCashflow.savingsRatePct).toBe(fire.savingsRatePct);
    expect(live.activeMonthCashflow.monthlySavingsTry).toBe(money(net));
  });
});

describe("Sözleşme bazlı BES hak ediş", () => {
  it("7 ay %0 ve 38 ay %15 katkıları ayrı oranla, eşleşmeyeni yearsInSystem ile hesaplar", () => {
    const shortStart = "2026-05-06";
    const midStart = "2023-10-06";
    expect(calculateContractVesting({ startDate: shortStart, asOfDate: AS_OF }).tenureMonths).toBe(7);
    expect(calculateContractVesting({ startDate: shortStart, asOfDate: AS_OF }).vestingRate).toBe("0.00");
    expect(calculateContractVesting({ startDate: midStart, asOfDate: AS_OF }).tenureMonths).toBe(38);
    expect(calculateContractVesting({ startDate: midStart, asOfDate: AS_OF }).vestingRate).toBe("0.15");

    const shortValue = new Decimal("1234.56");
    const midValue = new Decimal("9876.54");
    const legacyValue = new Decimal("100.00");
    const midVested = midValue.mul("0.15");
    const legacyVested = legacyValue.mul("0.60");
    const vested = midVested.plus(legacyVested);
    const unvested = shortValue.plus(midValue.minus(midVested)).plus(legacyValue.minus(legacyVested));

    const result = calculateBesNetWorthBreakdown(
      [
        stateFund("h-short", "GHK", shortValue.toFixed(2), "c-short"),
        stateFund("h-mid", "GEK", midValue.toFixed(2), "c-mid"),
        stateFund("h-legacy", "AEK", legacyValue.toFixed(2), "yok"),
      ],
      {
        tenureYears: "10",
        isRetired: false,
        besContracts: [besContract("c-short", shortStart), besContract("c-mid", midStart)],
        asOfDate: AS_OF,
      },
    );

    expect(result.stateContributionHoldings.find((item) => item.id === "h-short")?.vestedValueTry).toBe("0.00");
    expect(result.stateContributionHoldings.find((item) => item.id === "h-short")?.unvestedValueTry).toBe(
      money(shortValue),
    );
    expect(result.stateContributionHoldings.find((item) => item.id === "h-mid")?.vestedValueTry).toBe(
      money(midVested),
    );
    expect(result.stateContributionHoldings.find((item) => item.id === "h-legacy")?.vestedValueTry).toBe("60.00");
    expect(result.vestedStateContributionTry).toBe(money(vested));
    expect(result.unvestedStateContributionTry).toBe(money(unvested));
  });
});

describe("TR özeti sözleşme notu", () => {
  it("sözleşme varken eski yıl girişini gizler, boşken gösterir", () => {
    const insights = buildDashboardInsights("120000");
    const markup = (besContracts: ReadonlyArray<{ id: string }>) =>
      renderToStaticMarkup(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(TrMarketSummaryCard, {
            dividendSummary: insights.dividendSummary,
            besSummary: insights.besSummary,
            realReturn: insights.realReturn,
            ipoScenario: insights.ipoScenario,
            besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "240030" },
            onUpdateBesSettings: () => {},
            besContracts,
          }),
        ),
      );

    const withContracts = markup([{ id: "c1" }]);
    expect(withContracts).not.toContain("bes-tenure-years-input");
    expect(withContracts).not.toContain("bes-retired-checkbox");
    expect(withContracts).toContain(tr.settings.besContractVestingNote);

    const withoutContracts = markup([]);
    expect(withoutContracts).toContain("bes-tenure-years-input");
    expect(withoutContracts).toContain("bes-retired-checkbox");
    expect(withoutContracts).not.toContain("bes-contract-vesting-note");
  });
});
