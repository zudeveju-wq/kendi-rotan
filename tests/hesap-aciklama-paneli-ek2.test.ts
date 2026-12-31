// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { clearBenchmarkHistoryCache, PortfolioBenchmarkCompareCard } from "@/components/charts/PortfolioBenchmarkCompareCard";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/activeMonthCashflowSummary";
import { OverviewMonthCard } from "@/components/dashboard/OverviewMonthCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  buildBenchmarkExplanation, buildBudgetSavingsExplanation, buildFireGoalExplanation,
  buildNetWorthExplanation, buildTermDepositExplanation, buildXRaySavingsExplanation,
} from "@/components/explanation/buildExplanations";
import * as finance from "@/core/finance";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const xray = finance.calculateFinancialXRay({
  totalPortfolioTry: "500000", totalCostTry: "400000", usdTryRate: "43",
  annualInflationPct: "44", fireTargetTry: "10500000", fireProgressPct: "4.76",
  fireYearsPart: 18, fireMonthsPart: 7,
});

it.each(["0", "-1", "bozuk", "NaN", "Infinity"])("F01 kur %s ise yalnız TL", (usdTryRate) => {
  const panel = buildNetWorthExplanation({ xray, displayCurrency: "USD", usdTryRate });
  expect(panel.rows).toEqual(buildNetWorthExplanation({ xray, displayCurrency: "TRY", usdTryRate }).rows);
  expect(panel.scopeNotes).toContain("Dolar kuru alınamadığı için dolar karşılığı hesaplanamıyor.");
});

it.each([[true, false], [false, true], [true, true]])("F03 tek yaklaşık kur notu %s %s", (td, debt) => {
  const panel = buildNetWorthExplanation({
    xray: { ...xray, termDepositMissingFxCurrencies: td ? ["EUR"] : [], debtMissingFxCurrencies: debt ? ["EUR"] : [] },
    displayCurrency: "TRY", usdTryRate: "43",
  });
  expect(panel.scopeNotes).toEqual(["EUR kuru geçici olarak alınamadığı için yaklaşık kur kullanıldı."]);
});

it("F04 iki panelde de yalnız TL kayıtları sayılır", () => {
  const entries = (["TRY", "USD"] as const).map(currency => finance.createCashflowEntry({
    id: currency, flowType: "FIXED_INCOME", category: "SALARY", amount: "100", currency, flowDate: "2026-12-01",
  }));
  const templates = (["TRY", "EUR"] as const).map(currency => finance.createRecurringTemplate({
    id: currency, title: "Kira", flowType: "FIXED_EXPENSE", category: "HOUSING",
    amount: "20", currency, dayOfMonth: 1, startMonth: "2026-12",
  }));
  const month = finance.summarizeMonthCashflow(entries, templates, "2026-12");
  const overview = buildXRaySavingsExplanation(summarizeActiveMonthCashflow(entries, templates, "2026-12"))!;
  const budget = buildBudgetSavingsExplanation(month, month.entries, "Aralık", true);
  for (const panel of [overview, budget]) {
    expect(panel.scopeNotes).toContain("Bu hesapta 1 elle girilen ve 1 düzenli kayıt yer alır.");
    expect(panel.scopeNotes).toContain("TL dışındaki kayıtlar bu hesaba girmez.");
  }
});

it("F05 P3 çekim ve reel getiri", () => {
  const panel = buildFireGoalExplanation({
    annualExpense: "1000", withdrawalRate: "0.040041", expectedRealReturn: "0.05004", currentPortfolio: "0",
    monthlyContribution: "0", fireTarget: "24974.40", fireProgressPct: "0", fireRunwayLabel: "—",
  });
  expect(panel.rows[0].label).toContain("%4,0041");
  expect(panel.rows[4].label).toContain("%5,004");
});

it("F05 P5 brüt ve stopaj", () => {
  const record = finance.createTermDepositRecord({
    id: "td", currency: "TRY", principal: "100000", annualGrossRate: "40.004", withholdingTaxRate: "17.5001",
    startDate: "2026-11-01", maturityDate: "2027-02-01", status: "active",
  });
  const panel = buildTermDepositExplanation({ record, calculation: finance.calculateTermDeposit(record, "2026-12-17") });
  expect(panel.rows[1].label).toContain("%40,004");
  expect(panel.rows[2].label).toContain("%17,5001");
});

function points(first: number, last: number) {
  return [first, last].map((value, i) => ({
    time: i ? "2026-12-15" : "2026-12-01", open: value, high: value, low: value, close: value, value,
  }));
}

it.each(finance.BENCHMARK_DEFINITIONS)("G5 $id ilk ve son fiyat", ({ id, currency }) => {
  const comparison = finance.computeBenchmarkComparison({
    benchmarkId: id, portfolioPoints: points(100, 110), benchmarkPoints: points(5000, 5250),
  });
  const panel = buildBenchmarkExplanation({ comparison, displayCurrency: "TRY", benchmarkCurrency: currency });
  const suffix = { GOLD: " TL", USD: " TL", SP500: "", BTC: "", BIST100: " puan" }[id];
  expect(panel?.rows[3]).toMatchObject({ textValue: "5.000,00 → 5.250,00" + suffix });
});

it("F02 açık panel ve düğme, hem gösterge hem aralık yanıtını bekler", async () => {
  clearBenchmarkHistoryCache();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const find = (id: string) => document.querySelector<HTMLElement>('[data-testid="' + id + '"]');
  const click = async (id: string) =>
    act(async () => {
      find(id)!.click();
    });
  const panel = () => find("explanation-sheet-benchmark");
  const info = "benchmark-info-btn";
  let release: (() => void) | undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const query = new URL(url, "https://example.org").searchParams;
    const sp = query.get("market") === "US";
    if (sp) {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    const series = sp ? (query.get("timeframe") === "1A" ? points(5000, 5250) : points(4000, 5500))
      : query.get("market") === "FX" ? [] : points(2000, 2200);
    return { ok: true, json: async () => ({ found: true, points: series }) };
  }));
  try {
    await act(async () => {
      root.render(React.createElement(PrivacyProvider, {}, React.createElement(PortfolioBenchmarkCompareCard, {
        portfolioPoints: points(100, 110),
      })));
    });
    await click("benchmark-toggle-selectors");
    await click(info);
    expect(panel()?.textContent).toContain("2.000,00");
    for (const [choice, expected] of [["benchmark-chip-SP500", "5.000,00"], ["benchmark-range-1Y", "4.000,00"]]) {
      release = undefined;
      await click(choice);
      expect(release).toBeTypeOf("function");
      expect.soft(find(info)).toBeNull();
      expect.soft(panel()).toBeNull();
      await act(async () => {
        release!();
      });
      expect(find(info)).toBeTruthy();
      if (!panel()) await click(info);
      expect(panel()?.textContent).toContain("S&P 500");
      expect(panel()?.textContent).toContain(expected);
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();
    clearBenchmarkHistoryCache();
    vi.unstubAllGlobals();
  }
});

it("EK3-1: Ayda yalnız USD kaydı varken overview-month-empty görünmez", async () => {
  const usdOnly = [
    finance.createCashflowEntry({
      id: "usd-only",
      flowType: "FIXED_INCOME",
      category: "SALARY",
      amount: "500",
      currency: "USD",
      flowDate: "2026-12-05",
    }),
  ];
  const summary = summarizeActiveMonthCashflow(usdOnly, [], "2026-12");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          {},
          React.createElement(OverviewMonthCard, { summary, onOpenBudgetTab: () => {} }),
        ),
      );
    });
    expect(summary.totalEntryCount).toBe(1);
    expect(summary.manualEntryCount).toBe(0);
    expect(host.querySelector('[data-testid="overview-month-empty"]')).toBeNull();
  } finally {
    await act(async () => {
      root.unmount();
    });
    host.remove();
  }
});
