"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { useCryptoLiveFeed } from "@/components/charts/useCryptoLiveFeed";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import {
  convertTryToDisplay,
  usePortfolioStore,
} from "@/components/dashboard/usePortfolioStore";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyProvider, PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import {
  buildAssetAllocationSeries,
  buildCashflowComparisonSeries,
  buildCryptoHistory,
  buildFireProgressSeries,
  buildPortfolioValueHistory,
  calculateFinancialXRay,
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
  toDecimal,
  updateLatestCandle,
  type ChartTimeframe,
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
  const [portfolioTimeframe, setPortfolioTimeframe] = useState<ChartTimeframe>("1A");
  const [cryptoTimeframe, setCryptoTimeframe] = useState<ChartTimeframe>("1G");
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
    addNetWorthSnapshot,
    setVaultVersion,
    updateFireSettings,
    resetToDemo,
    clearAllData,
    restoreState,
  } = usePortfolioStore();

  const cryptoFeed = useCryptoLiveFeed(state.usdTryRate, "BTCUSDT");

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

  const totalCostTry = useMemo(
    () =>
      holdingModels
        .reduce((acc, item) => acc.plus(toDecimal(item.costTry)), toDecimal("0"))
        .toFixed(2),
    [holdingModels],
  );

  const financialXRay = useMemo(
    () =>
      calculateFinancialXRay({
        totalPortfolioTry,
        totalCostTry,
        usdTryRate: state.usdTryRate,
        annualInflationPct: "44.00",
        fireTargetTry: fire.fireTarget,
        fireProgressPct: fire.progressPct,
        fireYearsPart: fire.yearsPart,
        fireMonthsPart: fire.monthsPart,
      }),
    [totalPortfolioTry, totalCostTry, state.usdTryRate, fire],
  );

  const portfolioOhlcPoints = useMemo(() => {
    const displayVal = convertTryToDisplay(totalPortfolioTry, displayCurrency, state.usdTryRate);
    const displayCost = convertTryToDisplay(totalCostTry, displayCurrency, state.usdTryRate);
    return buildPortfolioValueHistory(displayVal, displayCost, portfolioTimeframe);
  }, [totalPortfolioTry, totalCostTry, displayCurrency, state.usdTryRate, portfolioTimeframe]);

  const cryptoOhlcPoints = useMemo(() => {
    const base = buildCryptoHistory(cryptoFeed.priceUsd, cryptoTimeframe);
    return updateLatestCandle(base, cryptoFeed.priceUsd);
  }, [cryptoFeed.priceUsd, cryptoTimeframe]);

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
          <>
          <QuickEntryPanel
            snapshots={state.netWorthSnapshots}
            onAddSnapshot={addNetWorthSnapshot}
            onAddHolding={(draft) =>
              addHolding({
                symbol: draft.symbol,
                name: draft.name,
                assetClass: draft.assetClass,
                subType: draft.subType,
                currency: draft.currency,
                quantity: draft.quantity,
                marketValueTry: draft.marketValueTry,
                costTry: draft.costTry,
              })
            }
          />
          <OverviewTab
            financialXRay={financialXRay}
            displayCurrency={displayCurrency}
            usdTryRate={state.usdTryRate}
            displayPortfolio={displayPortfolio}
            displayFireTarget={displayFireTarget}
            displayNetCashflow={displayNetCashflow}
            savingsRatePct={cashflow.savingsRatePct}
            fireYearsPart={fire.yearsPart}
            fireMonthsPart={fire.monthsPart}
            fireProgressPct={fire.progressPct}
            portfolioOhlcPoints={portfolioOhlcPoints}
            portfolioTimeframe={portfolioTimeframe}
            onPortfolioTimeframeChange={setPortfolioTimeframe}
            cryptoFeed={cryptoFeed}
            cryptoOhlcPoints={cryptoOhlcPoints}
            cryptoTimeframe={cryptoTimeframe}
            onCryptoTimeframeChange={setCryptoTimeframe}
            fireSeries={fireSeries}
            allocationSeries={allocationSeries}
            onOpenPortfolioTab={() => setActiveTab("portfoy")}
            onOpenFireTab={() => setActiveTab("fire")}
          />
          </>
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
            <TrCalculatorsPanel deviceId={state.deviceId} />
            <PrivacyAndBackupSheet
              state={state}
              onResetToDemo={resetToDemo}
              onClearAll={clearAllData}
              onRestoreState={restoreState}
              onVaultVersionChange={setVaultVersion}
            />
          </div>
        ) : null}

        <SupportFooter />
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
