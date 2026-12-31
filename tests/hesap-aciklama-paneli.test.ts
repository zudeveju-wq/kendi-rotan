// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildBenchmarkExplanation,
  buildFireGoalExplanation,
  buildNetWorthExplanation,
  buildSavingsRateExplanation,
  buildTermDepositExplanation,
} from "@/components/explanation/buildExplanations";
import { CalculationExplanationSheet } from "@/components/explanation/CalculationExplanationSheet";
import { EXPLANATION_COPY } from "@/components/explanation/explanationCopy";
import { attachMobileBackGuard } from "@/components/dashboard/useMobileBackGuard";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { PrivacyProvider, usePrivacy } from "@/components/privacy/PrivacyProvider";
import * as finance from "@/core/finance";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function createK5Deposit(principal = "100000") {
  return finance.createTermDepositRecord({
    id: "td-k5",
    bankName: "Örnek Banka",
    currency: "TRY",
    principal,
    annualGrossRate: "40",
    withholdingTaxRate: "17.5",
    startDate: "2026-11-01",
    maturityDate: "2027-02-01", // 92 gün
    status: "active",
  });
}

describe("KR-HESAP-PANELI-01 · Hesap Açıklama Paneli (K1–K11 + Mobil Geri)", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T12:00:00.000Z"));
    window.localStorage.clear();
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("K1 & K2: P1 Net varlık tutarları, USD karşılığı ve mevduat/borç koşulları", () => {
    const td = createK5Deposit("100000");
    const debt = finance.createDebtRecord({
      id: "debt-1",
      title: "İhtiyaç Kredisi",
      kind: "loan",
      currency: "TRY",
      remainingAmount: "60000",
      includeInNetWorth: true,
    });
    const xray = finance.calculateFinancialXRay({
      totalPortfolioTry: "500000",
      totalCostTry: "400000",
      usdTryRate: "43",
      annualInflationPct: "44.00",
      fireTargetTry: "10500000",
      fireProgressPct: "4.76",
      fireYearsPart: 18,
      fireMonthsPart: 7,
      termDeposits: [td],
      debts: [debt],
      includeDebtsInNetWorth: true,
      asOfDate: "2026-12-17", // 46. gün
    });
    expect(xray.netWorthTry).toBe("544158.90");
    const p1Usd = buildNetWorthExplanation({ xray, displayCurrency: "USD", usdTryRate: "43" });
    expect(p1Usd.rows.map((r) => (r.kind === "money" ? r.amount : ""))).toEqual([
      "500000.00",
      "104158.90",
      "60000.00",
      "544158.90",
      "12654.86",
    ]);

    const xrayEmpty = finance.calculateFinancialXRay({
      totalPortfolioTry: "500000",
      totalCostTry: "400000",
      usdTryRate: "43",
      annualInflationPct: "44.00",
      fireTargetTry: "10500000",
      fireProgressPct: "4.76",
      fireYearsPart: 18,
      fireMonthsPart: 7,
    });
    const p1Empty = buildNetWorthExplanation({ xray: xrayEmpty, displayCurrency: "TRY", usdTryRate: "43" });
    expect(p1Empty.rows.map((r) => r.label)).toEqual(["Varlıklar", "Net varlık"]);

    const xrayExcluded = finance.calculateFinancialXRay({
      totalPortfolioTry: "500000",
      totalCostTry: "400000",
      usdTryRate: "43",
      annualInflationPct: "44.00",
      fireTargetTry: "10500000",
      fireProgressPct: "4.76",
      fireYearsPart: 18,
      fireMonthsPart: 7,
      debts: [debt],
      includeDebtsInNetWorth: false,
    });
    const p1Excluded = buildNetWorthExplanation({ xray: xrayExcluded, displayCurrency: "TRY", usdTryRate: "43" });
    expect(p1Excluded.rows.some((r) => r.label.includes("Düşülen borç"))).toBe(false);
    expect(p1Excluded.scopeNotes).toContain(EXPLANATION_COPY.netWorth.partialDebtNote);
  });

  it("K3: P2 Tasarruf oranı pozitif, negatif ve sıfır gelir durumları", () => {
    const pos = buildSavingsRateExplanation({
      totalIncome: "45000.00",
      totalExpense: "19250.50",
      netCashflow: "25749.50",
      savingsRatePct: "57.22",
      manualCount: 2,
      recurringCount: 1,
    });
    expect(pos.rows.find((r) => r.kind === "percent")?.value).toBe("57.22");
    expect(pos.scopeNotes[0]).toContain("2 elle girilen ve 1 düzenli");

    const neg = buildSavingsRateExplanation({
      totalIncome: "20000.00",
      totalExpense: "25000.00",
      netCashflow: "-5000.00",
      savingsRatePct: "-25.00",
    });
    expect(neg.rows.find((r) => r.kind === "percent")?.value).toBe("-25.00");

    const zero = buildSavingsRateExplanation({
      totalIncome: "0.00",
      totalExpense: "5000.00",
      netCashflow: "-5000.00",
      savingsRatePct: "0.00",
      isCurrentMonth: true,
    });
    expect(zero.rows.some((r) => r.kind === "percent")).toBe(false);
    expect(zero.scopeNotes).toContain(EXPLANATION_COPY.savingsRate.zeroIncomeThisMonth);
  });

  it("K4 & K11: P3 Hedef ve tahmini süre, mevduat hariç tutma ve uç yollar", () => {
    const fire = finance.calculateFireProjection({
      annualExpense: "420000",
      withdrawalRate: "0.04",
      currentPortfolio: "500000",
      monthlyContribution: "25749.50",
      expectedRealReturn: "0.05",
    });
    expect(fire.fireTarget).toBe("10500000.00");
    expect(fire.progressPct).toBe("4.76");
    expect(fire.yearsPart).toBe(18);
    expect(fire.monthsPart).toBe(7);

    const p3 = buildFireGoalExplanation({
      annualExpense: "420000",
      withdrawalRate: "0.04",
      currentPortfolio: "500000",
      fireTarget: fire.fireTarget,
      fireProgressPct: fire.progressPct,
      monthlyContribution: "25749.50",
      expectedRealReturn: "0.05",
      fireRunwayLabel: "18 Yıl 7 Ay",
    });
    expect(p3.scopeNotes).toContain(EXPLANATION_COPY.fireGoal.scopeNoteExclusions);

    const p3Unreachable = buildFireGoalExplanation({
      annualExpense: "420000",
      withdrawalRate: "0.04",
      currentPortfolio: "0",
      fireTarget: "10500000.00",
      fireProgressPct: "0.00",
      monthlyContribution: "0",
      expectedRealReturn: "0.05",
      fireRunwayLabel: "Hesaplanamıyor",
    });
    expect(p3Unreachable.rows.find((r) => r.kind === "runway")?.runwayLabel).toBe("Hesaplanamıyor");

    const p3Reached = buildFireGoalExplanation({
      annualExpense: "420000",
      withdrawalRate: "0.04",
      currentPortfolio: "11000000",
      fireTarget: "10500000.00",
      fireProgressPct: "104.76",
      monthlyContribution: "0",
      expectedRealReturn: "0.05",
      fireRunwayLabel: "FIRE Hedefine Ulaşıldı",
    });
    expect(p3Reached.rows.find((r) => r.kind === "runway")?.runwayLabel).toBe("FIRE Hedefine Ulaşıldı");
  });

  it("K5 & K6: P5 Mevduat hesaplaması ve kuruş yuvarlama farkı notu", () => {
    const td5 = createK5Deposit("100000");
    const calc46 = finance.calculateTermDeposit(td5, "2026-12-17");
    const p5Day46 = buildTermDepositExplanation({ record: td5, calculation: calc46 });
    expect(p5Day46.rows.map((r) => (r.kind === "money" ? r.amount : ""))).toEqual([
      "100000.00",
      "10082.19",
      "1764.38",
      "8317.81",
      "104158.90",
    ]);
    expect(p5Day46.rows[4].kind === "money" ? p5Day46.rows[4].secondaryAmount : "").toBe("4158.90");
    expect(p5Day46.scopeNotes).not.toContain(EXPLANATION_COPY.roundingNote);

    const calc92 = finance.calculateTermDeposit(td5, "2027-02-01");
    expect(calc92.currentEstimatedValue).toBe("108317.81");

    const td6 = createK5Deposit("100050");
    const calc6 = finance.calculateTermDeposit(td6, "2026-12-17");
    const p5K6 = buildTermDepositExplanation({ record: td6, calculation: calc6 });
    expect(p5K6.rows.slice(1, 4).map((r) => (r.kind === "money" ? r.amount : ""))).toEqual([
      "10087.23",
      "1765.27",
      "8321.97",
    ]);
    expect(p5K6.scopeNotes).toContain(EXPLANATION_COPY.roundingNote);
  });

  it("K7 & K8: P4 Karşılaştırma yüzdeleri, yetersiz veri ve para birimi notu", () => {
    const comp = finance.computeBenchmarkComparison({
      benchmarkId: "SP500",
      portfolioPoints: [
        { time: "2026-11-20", open: 100000, high: 100000, low: 100000, close: 100000, value: 100000 },
        { time: "2026-12-15", open: 110000, high: 110000, low: 110000, close: 110000, value: 110000 },
      ],
      benchmarkPoints: [
        { time: "2026-11-20", open: 5000, high: 5000, low: 5000, close: 5000, value: 5000 },
        { time: "2026-12-15", open: 5250, high: 5250, low: 5250, close: 5250, value: 5250 },
      ],
    });
    expect(buildBenchmarkExplanation({ comparison: comp, displayCurrency: "TRY", benchmarkCurrency: "USD" })?.scopeNotes)
      .toContain(EXPLANATION_COPY.benchmark.usdBenchTryPortfolioNote);
    expect(buildBenchmarkExplanation({ comparison: comp, displayCurrency: "USD", benchmarkCurrency: "USD" })?.scopeNotes)
      .not.toContain(EXPLANATION_COPY.benchmark.usdBenchTryPortfolioNote);
    expect(buildBenchmarkExplanation({ comparison: comp, displayCurrency: "USD", benchmarkCurrency: "TRY" })?.scopeNotes)
      .toContain(EXPLANATION_COPY.benchmark.tryBenchUsdPortfolioNote);
    expect(buildBenchmarkExplanation({ comparison: comp, displayCurrency: "TRY", benchmarkCurrency: "TRY" })?.scopeNotes)
      .not.toContain(EXPLANATION_COPY.benchmark.tryBenchUsdPortfolioNote);

    const insufficient = finance.computeBenchmarkComparison({
      benchmarkId: "GOLD",
      portfolioPoints: [{ time: "2026-12-01", open: 100000, high: 100000, low: 100000, close: 100000, value: 100000 }],
      benchmarkPoints: [{ time: "2026-12-01", open: 3000, high: 3000, low: 3000, close: 3000, value: 3000 }],
    });
    expect(buildBenchmarkExplanation({ comparison: insufficient, displayCurrency: "TRY", benchmarkCurrency: "TRY" })).toBeNull();
  });

  it("K9: Bütçe'de önceki ay seçiliyken P2 o ayın tutarlarını gösterir", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);

    const cashflows = [
      finance.createCashflowEntry({
        id: "cf-nov",
        flowType: "FIXED_INCOME",
        category: "SALARY",
        amount: "33333.00",
        currency: "TRY",
        flowDate: "2026-11-10",
      }),
      finance.createCashflowEntry({
        id: "cf-dec",
        flowType: "FIXED_INCOME",
        category: "SALARY",
        amount: "55555.00",
        currency: "TRY",
        flowDate: "2026-12-10",
      }),
    ];

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(FireAndCashflowPanel, {
            annualExpense: "420000",
            expectedRealReturn: "0.05",
            cashflows,
            onUpdateFireSettings: () => {},
            onAddCashflow: () => {},
            onRemoveCashflow: () => {},
            onUpdateCashflow: () => {},
          }),
        ),
      );
    });

    await act(async () => {
      (document.querySelector('[data-testid="month-prev-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (document.querySelector('[data-testid="budget-savings-info-btn"]') as HTMLButtonElement).click();
    });
    const sheetText = document.querySelector('[data-testid="explanation-sheet-savingsRate"]')?.textContent ?? "";
    expect(sheetText).toContain("33.333,00");
    expect(sheetText).not.toContain("55.555,00");
  });

  it("K10: Gizlilik modunda tutarlar ve P3 ilerleme/süre maskelenir, anlık geçiş çalışır", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);

    const payload = buildFireGoalExplanation({
      annualExpense: "420000.00",
      withdrawalRate: "0.04",
      currentPortfolio: "500000.00",
      fireTarget: "10500000.00",
      fireProgressPct: "4.76",
      monthlyContribution: "25749.50",
      expectedRealReturn: "0.05",
      fireRunwayLabel: "18 Yıl 7 Ay",
    });

    function Harness() {
      const { togglePrivacyMode } = usePrivacy();
      return React.createElement(
        React.Fragment,
        null,
        React.createElement("button", { type: "button", "data-testid": "toggle-priv", onClick: togglePrivacyMode }, "Gizle"),
        React.createElement(CalculationExplanationSheet, { open: true, onClose: () => {}, payload }),
      );
    }

    await act(async () => {
      root.render(React.createElement(PrivacyProvider, { defaultPrivate: false }, React.createElement(Harness)));
    });
    expect(document.body.textContent).toContain("18 Yıl 7 Ay");
    expect(document.body.textContent).toContain("420.000,00");

    await act(async () => {
      (document.querySelector('[data-testid="toggle-priv"]') as HTMLButtonElement).click();
    });
    const sheetHtml = document.querySelector('[data-testid="explanation-sheet-fireGoal"]')?.innerHTML ?? "";
    for (const secret of ["420.000", "500.000", "10.500.000", "25.749,50", "4,76", "18 Yıl 7 Ay"]) {
      expect(sheetHtml).not.toContain(secret);
    }
  });

  it("Mobil geri tuşu açık paneli kapatır, aktif sekmeyi değiştirmez", () => {
    const closeSpy = vi.fn();
    const overviewSpy = vi.fn();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);

    const detach = attachMobileBackGuard({
      targetWindow: window,
      targetDocument: document,
      isStandaloneOrApp: true,
      getState: () => ({
        hasOpenOverlay: false,
        activeTab: "fire",
        onCloseTopOverlay: closeSpy,
        onGoOverview: overviewSpy,
        showToast: () => {},
      }),
    });

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(overviewSpy).not.toHaveBeenCalled();
    detach();
  });
});
