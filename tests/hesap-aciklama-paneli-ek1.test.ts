// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/activeMonthCashflowSummary";
import { attachMobileBackGuard } from "@/components/dashboard/useMobileBackGuard";
import { useDashboardDerivedData } from "@/components/dashboard/useDashboardDerivedData";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import {
  buildBenchmarkExplanation,
  buildBudgetSavingsExplanation,
  buildFireGoalExplanation,
  buildNetWorthExplanation,
  buildSavingsRateExplanation,
  buildTermDepositExplanation,
} from "@/components/explanation/buildExplanations";
import { CalculationExplanationSheet } from "@/components/explanation/CalculationExplanationSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import * as finance from "@/core/finance";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe("KR-HESAP-PANELI-01-EK1 · Ek Doğrulamalar (B3, B4, T2–T6)", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T12:00:00.000Z"));
    window.localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ configured: true, fx: { usdTry: "43.00", eurTry: "46.00" }, assets: [] }),
      }),
    );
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
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("B3 & B4: P5 anapara + alt satır işleyen net faiz; P1 kur 4 haneye kadar yazılır", () => {
    const td = finance.createTermDepositRecord({
      id: "td-b3",
      currency: "TRY",
      principal: "100000",
      annualGrossRate: "40",
      withholdingTaxRate: "17.5",
      startDate: "2026-11-01",
      maturityDate: "2027-02-01",
      status: "active",
    });
    const calc = finance.calculateTermDeposit(td, "2026-12-17");
    const p5 = buildTermDepositExplanation({ record: td, calculation: calc });
    expect(p5.rows).toHaveLength(5);
    expect(p5.rows[0].label).toBe("Anapara");
    expect(p5.rows[4].label).toBe("Bugünkü değer");
    expect(p5.rows[4].kind === "money" ? p5.rows[4].secondaryLabel : "").toContain("Bugüne işleyen net faiz (46/92 gün)");
    expect(p5.rows[4].kind === "money" ? p5.rows[4].secondaryAmount : "").toBe("4158.90");

    const xray = finance.calculateFinancialXRay({
      totalPortfolioTry: "500000",
      totalCostTry: "400000",
      usdTryRate: "43.1234",
      annualInflationPct: "44.00",
      fireTargetTry: "10500000",
      fireProgressPct: "4.76",
      fireYearsPart: 18,
      fireMonthsPart: 7,
    });
    const p1 = buildNetWorthExplanation({ xray, displayCurrency: "USD", usdTryRate: "43.1234" });
    expect(p1.rows[p1.rows.length - 1].label).toContain("43,1234 TL");
  });

  it("T2: K7 karşılaştırma beklenen yüzdeleri (%10,00 · %5,00 · %5,00)", () => {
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
    const p4 = buildBenchmarkExplanation({ comparison: comp, displayCurrency: "TRY", benchmarkCurrency: "USD" });
    expect(p4?.rows.slice(0, 3).map((r) => (r.kind === "percent" ? r.value : ""))).toEqual([
      "10.00",
      "5.00",
      "5.00",
    ]);
  });

  it("T3: useDashboardDerivedData gerçek kancası mevduat hariç tutar ve hata yolunda 420.000/0/%5 döndürür", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);

    let captured: ReturnType<typeof useDashboardDerivedData> | null = null;
    function Probe({ annualExpense, withDeposit }: { annualExpense: string; withDeposit: boolean }) {
      const store = usePortfolioStore();
      const fakeStore = {
        ...store,
        netVestedPortfolioTry: "500000.00",
        fireInput: {
          annualExpense,
          currentPortfolio: "500000.00",
          monthlyContribution: "25749.50",
          withdrawalRate: "0.04",
          expectedRealReturn: "0.05",
        },
        state: {
          ...store.state,
          fireSettings: { ...store.state.fireSettings, annualExpense },
          termDeposits: withDeposit
            ? [
                finance.createTermDepositRecord({
                  id: "td-t3",
                  currency: "TRY",
                  principal: "100000",
                  annualGrossRate: "40",
                  withholdingTaxRate: "17.5",
                  startDate: "2026-11-01",
                  maturityDate: "2027-02-01",
                  status: "active",
                }),
              ]
            : [],
        },
      } as ReturnType<typeof usePortfolioStore>;
      captured = useDashboardDerivedData(fakeStore);
      return null;
    }

    await act(async () => {
      root.render(React.createElement(Probe, { annualExpense: "420000", withDeposit: false }));
    });
    const withoutTd = captured!.fireGoalExplanation;
    await act(async () => {
      root.render(React.createElement(Probe, { annualExpense: "420000", withDeposit: true }));
    });
    expect(captured!.fireGoalExplanation).toEqual(withoutTd);

    await act(async () => {
      root.render(React.createElement(Probe, { annualExpense: "0", withDeposit: false }));
    });
    expect(captured!.fireGoalExplanation.annualExpense).toBe("420000");
    expect(captured!.fireGoalExplanation.monthlyContribution).toBe("0");
    expect(captured!.fireGoalExplanation.expectedRealReturn).toBe("0.05");
  });

  it("T4: Beş panelin tamamında gizlilik modu tüm tutarları DOM'dan gizler", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);

    const td = finance.createTermDepositRecord({
      id: "td-t4",
      currency: "TRY",
      principal: "123456",
      annualGrossRate: "40",
      withholdingTaxRate: "17.5",
      startDate: "2026-11-01",
      maturityDate: "2027-02-01",
      status: "active",
    });
    const calc = finance.calculateTermDeposit(td, "2026-12-17");
    const xray = finance.calculateFinancialXRay({
      totalPortfolioTry: "543210",
      totalCostTry: "400000",
      usdTryRate: "43",
      annualInflationPct: "44.00",
      fireTargetTry: "10500000",
      fireProgressPct: "4.76",
      fireYearsPart: 18,
      fireMonthsPart: 7,
      termDeposits: [td],
      asOfDate: "2026-12-17",
    });
    const comp = finance.computeBenchmarkComparison({
      benchmarkId: "GOLD",
      portfolioPoints: [
        { time: "2026-11-20", open: 100000, high: 100000, low: 100000, close: 100000, value: 100000 },
        { time: "2026-12-15", open: 110000, high: 110000, low: 110000, close: 110000, value: 110000 },
      ],
      benchmarkPoints: [
        { time: "2026-11-20", open: 5000, high: 5000, low: 5000, close: 5000, value: 5000 },
        { time: "2026-12-15", open: 5250, high: 5250, low: 5250, close: 5250, value: 5250 },
      ],
    });

    const payloads = [
      buildNetWorthExplanation({ xray, displayCurrency: "TRY", usdTryRate: "43" }),
      buildSavingsRateExplanation({ totalIncome: "45678.00", totalExpense: "12345.00", netCashflow: "33333.00", savingsRatePct: "72.97" }),
      buildFireGoalExplanation({ annualExpense: "420000", withdrawalRate: "0.04", currentPortfolio: "543210", fireTarget: "10500000", fireProgressPct: "4.76", monthlyContribution: "33333", expectedRealReturn: "0.05", fireRunwayLabel: "18 Yıl 7 Ay" }),
      buildBenchmarkExplanation({ comparison: comp, displayCurrency: "TRY", benchmarkCurrency: "TRY" })!,
      buildTermDepositExplanation({ record: td, calculation: calc }),
    ];

    for (const payload of payloads) {
      await act(async () => {
        root.render(
          React.createElement(
            PrivacyProvider,
            { defaultPrivate: true },
            React.createElement(CalculationExplanationSheet, { open: true, onClose: () => {}, payload }),
          ),
        );
      });
      const html = document.querySelector(`[data-testid="explanation-sheet-${payload.id}"]`)?.innerHTML ?? "";
      expect(html).toContain("****");
      for (const secret of [
        "543.210", "128.590,42", "671.800,42", "45.678", "12.345", "33.333",
        "420.000", "10.500.000", "18 Yıl 7 Ay", "%4,76", "5.000,00", "5.250,00",
        "123.456", "12.447,07", "2.178,24", "10.268,83", "5.134,42",
      ]) {
        expect(html).not.toContain(secret);
      }
    }
  });

  it("T5 (B2): Gerçek şablonla 2 elle + 1 düzenli kayıt; Özet ve Bütçe aynı sayıyı gösterir", () => {
    const manual = [
      finance.createCashflowEntry({ id: "m1", flowType: "FIXED_INCOME", category: "SALARY", amount: "40000", currency: "TRY", flowDate: "2026-12-05" }),
      finance.createCashflowEntry({ id: "m2", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "5000", currency: "TRY", flowDate: "2026-12-10" }),
    ];
    const tpl = finance.createRecurringTemplate({
      id: "tpl-kira",
      title: "Kira",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "15000",
      currency: "TRY",
      dayOfMonth: 1,
      startMonth: "2026-10",
    });
    const ozet = summarizeActiveMonthCashflow(manual, [tpl], "2026-12");
    const recEntries = finance.materializeRecurringForMonth([tpl], "2026-12");
    const allEntries = [...manual, ...recEntries];
    const sum = finance.summarizeCashflows(allEntries, { currency: "TRY" });
    const butce = buildBudgetSavingsExplanation(sum, allEntries, "Aralık 2026", true);

    expect(ozet.manualEntryCount).toBe(2);
    expect(ozet.recurringTemplateCount).toBe(1);
    expect(butce.scopeNotes).toContain("Bu hesapta 2 elle girilen ve 1 düzenli kayıt yer alır.");
  });

  it("T6: Gerçek CalculationExplanationSheet açıkken mobil geri tuşu paneli kapatır, sekme değişmez", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);

    const onClose = vi.fn();
    const onGoOverview = vi.fn();
    const payload = buildSavingsRateExplanation({
      totalIncome: "10000",
      totalExpense: "4000",
      netCashflow: "6000",
      savingsRatePct: "60.00",
    });

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          React.createElement(CalculationExplanationSheet, { open: true, onClose, payload }),
        ),
      );
    });

    const detach = attachMobileBackGuard({
      targetWindow: window,
      targetDocument: document,
      isStandaloneOrApp: true,
      getState: () => ({
        hasOpenOverlay: false,
        activeTab: "fire",
        onCloseTopOverlay: onClose,
        onGoOverview,
        showToast: () => {},
      }),
    });

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onGoOverview).not.toHaveBeenCalled();
    detach();
  });
});
