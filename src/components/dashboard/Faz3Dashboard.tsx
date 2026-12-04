"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import {
  convertTryToDisplay,
  usePortfolioStore,
} from "@/components/dashboard/usePortfolioStore";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { PrivacyProvider, PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import {
  buildAssetAllocationSeries,
  buildCashflowComparisonSeries,
  buildFireProgressSeries,
  calculateFireProjection,
  calculateIpoCeilingScenarios,
  calculateRealPortfolioReturn,
  createBesContributionRecord,
  createDividendRecord,
  groupCashflowsByMonth,
  sanitizeSeriesPoints,
  summarizeAssetAllocation,
  summarizeBesPortfolio,
  summarizeCashflows,
  summarizeDividends,
} from "@/core/finance";

export type AppTab = "ozet" | "portfoy" | "fire" | "araclar";

function parseInitialTab(): AppTab {
  if (typeof window === "undefined") {
    return "ozet";
  }
  const param = new URLSearchParams(window.location.search).get("tab");
  if (param === "portfoy" || param === "fire" || param === "araclar") {
    return param;
  }
  return "ozet";
}

function DashboardContent() {
  const [activeTab, setActiveTab] = useState<AppTab>("ozet");
  const {
    state,
    holdingModels,
    cashflowModels,
    totalPortfolioTry,
    fireInput,
    toggleCurrency,
    addHolding,
    removeHolding,
    addCashflow,
    removeCashflow,
    updateFireSettings,
    resetToDemo,
    clearAllData,
  } = usePortfolioStore();

  useEffect(() => {
    setActiveTab(parseInitialTab());
  }, []);

  const displayCurrency = state.displayCurrency;

  const fire = useMemo(() => {
    try {
      return calculateFireProjection(fireInput);
    } catch {
      return calculateFireProjection({
        annualExpense: "420000",
        currentPortfolio: totalPortfolioTry,
        monthlyContribution: "0",
        monthlyIncome: "0",
        withdrawalRate: "0.04",
        expectedRealReturn: "0.05",
      });
    }
  }, [fireInput, totalPortfolioTry]);

  const cashflow = useMemo(
    () => summarizeCashflows(cashflowModels, { currency: "TRY" }),
    [cashflowModels],
  );
  const allocation = useMemo(() => summarizeAssetAllocation(holdingModels), [holdingModels]);
  const allocationSeries = useMemo(() => buildAssetAllocationSeries(allocation), [allocation]);
  const fireSeries = useMemo(() => {
    try {
      return buildFireProgressSeries(fireInput, 12);
    } catch {
      return sanitizeSeriesPoints([]);
    }
  }, [fireInput]);
  const cashflowSeries = useMemo(
    () => buildCashflowComparisonSeries(groupCashflowsByMonth(cashflowModels, "TRY")),
    [cashflowModels],
  );

  const dividendSummary = useMemo(
    () =>
      summarizeDividends(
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
        { portfolioCostTry: "250000", annualExpenseTargetTry: fireInput.annualExpense },
      ),
    [fireInput.annualExpense],
  );

  const besSummary = useMemo(
    () =>
      summarizeBesPortfolio(
        [
          createBesContributionRecord({
            id: "bes-1",
            contributionDate: "2026-01-10",
            amount: "50000",
          }),
        ],
        { defaultAnnualGrossMinimumWage: "240030", tenureYears: "4" },
      ),
    [],
  );

  const realReturn = useMemo(
    () =>
      calculateRealPortfolioReturn({
        initialValueTry: "1000000",
        endingNominalValueTry: "1550000",
        inflationPct: "44.00",
      }),
    [],
  );

  const ipoScenario = useMemo(
    () =>
      calculateIpoCeilingScenarios({
        symbol: "KENDI",
        lotCount: "10",
        ipoPrice: "50.00",
        ceilingDays: 5,
      }),
    [],
  );

  const displayPortfolio = convertTryToDisplay(
    totalPortfolioTry,
    displayCurrency,
    state.usdTryRate,
  );
  const displayFireTarget = convertTryToDisplay(
    fire.fireTarget,
    displayCurrency,
    state.usdTryRate,
  );
  const displayNetCashflow = convertTryToDisplay(
    cashflow.netCashflow,
    displayCurrency,
    state.usdTryRate,
  );

  return (
    <div className="kr-app-shell">
      <main className="mx-auto max-w-5xl space-y-4 p-4">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">Kendi Rotan</h1>
              <span className="kr-badge-emerald">$0/ay Anonim</span>
            </div>
            <p className="text-xs text-slate-600">Portföy, Nakit Akışı ve FIRE</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleCurrency}
              data-testid="currency-toggle-button"
              className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              {displayCurrency === "TRY" ? "TL" : "USD"}
            </button>
            <PrivacyToggleButton />
            <PwaInstallBar />
          </div>
        </header>

        {activeTab === "ozet" ? (
          <div className="space-y-4">
            <section className="grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs uppercase text-slate-500">Toplam Portföy</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">
                  <MaskedAmount amount={displayPortfolio} currency={displayCurrency} />
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  FIRE Hedefi: <MaskedAmount amount={displayFireTarget} currency={displayCurrency} />
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs uppercase text-slate-500">Net Nakit Akışı</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">
                  <MaskedAmount amount={displayNetCashflow} currency={displayCurrency} />
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Tasarruf Oranı:{" "}
                  <MaskedMetric value={cashflow.savingsRatePct} isPercentage maskWhenPrivate={false} />
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs uppercase text-slate-500">Tahmini FIRE Süresi</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">
                  {fire.yearsPart !== null
                    ? `${fire.yearsPart} Yıl ${fire.monthsPart ?? 0} Ay`
                    : "Ulaşılamıyor"}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  İlerleme:{" "}
                  <MaskedMetric value={fire.progressPct} isPercentage maskWhenPrivate={false} />
                </p>
              </div>
            </section>

            <section className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("portfoy")}
                className="kr-btn-primary"
              >
                + Varlık Ekle
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("fire")}
                className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
              >
                + Gelir / Gider Ekle
              </button>
            </section>

            <section className="grid gap-4 md:grid-cols-2">
              <FinancialChartCard title="FIRE Portföy Projeksiyonu" series={fireSeries} currency="TRY" />
              <FinancialChartCard title="Portföy Dağılım Grafiği" series={allocationSeries} currency="TRY" />
            </section>
          </div>
        ) : null}

        {activeTab === "portfoy" ? (
          <div className="space-y-4">
            <PortfolioManagerCard
              holdings={holdingModels}
              onAddHolding={addHolding}
              onRemoveHolding={removeHolding}
            />
            <AssetAllocationCard summary={allocation} />
          </div>
        ) : null}

        {activeTab === "fire" ? (
          <div className="space-y-4">
            <FireAndCashflowPanel
              annualExpense={state.fireSettings.annualExpense}
              expectedRealReturn={state.fireSettings.expectedRealReturn}
              cashflows={cashflowModels}
              onUpdateFireSettings={updateFireSettings}
              onAddCashflow={addCashflow}
              onRemoveCashflow={removeCashflow}
            />
            <FinancialChartCard title="Aylık Gelir-Gider Serisi" series={cashflowSeries} currency="TRY" />
          </div>
        ) : null}

        {activeTab === "araclar" ? (
          <div className="space-y-4">
            <TrMarketSummaryCard
              dividendSummary={dividendSummary}
              besSummary={besSummary}
              realReturn={realReturn}
              ipoScenario={ipoScenario}
            />
            <TrCalculatorsPanel />
            <PrivacyAndBackupSheet
              state={state}
              onResetToDemo={resetToDemo}
              onClearAll={clearAllData}
            />
          </div>
        ) : null}
      </main>

      <nav aria-label="Ana menü" className="kr-bottom-nav">
        <button
          type="button"
          data-active={activeTab === "ozet"}
          onClick={() => setActiveTab("ozet")}
          className="kr-nav-item"
        >
          <span>Özet</span>
        </button>
        <button
          type="button"
          data-active={activeTab === "portfoy"}
          onClick={() => setActiveTab("portfoy")}
          className="kr-nav-item"
        >
          <span>Portföy</span>
        </button>
        <button
          type="button"
          data-active={activeTab === "fire"}
          onClick={() => setActiveTab("fire")}
          className="kr-nav-item"
        >
          <span>FIRE & Bütçe</span>
        </button>
        <button
          type="button"
          data-active={activeTab === "araclar"}
          onClick={() => setActiveTab("araclar")}
          className="kr-nav-item"
        >
          <span>TR & Gizlilik</span>
        </button>
      </nav>
    </div>
  );
}

export function Faz3Dashboard() {
  return (
    <PrivacyProvider defaultPrivate={false}>
      <DashboardContent />
    </PrivacyProvider>
  );
}
