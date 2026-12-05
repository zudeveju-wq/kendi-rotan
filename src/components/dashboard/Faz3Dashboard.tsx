"use client";

import React, { useEffect, useMemo, useState } from "react";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { useCryptoLiveFeed } from "@/components/charts/useCryptoLiveFeed";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import {
  convertTryToDisplay,
  usePortfolioStore,
} from "@/components/dashboard/usePortfolioStore";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyProvider, PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { useVaultAutoLock } from "@/components/privacy/useVaultAutoLock";
import { VaultAutoLockBanner } from "@/components/privacy/VaultAutoLockControls";
import { ThemeProvider, ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import { UndoDeleteBanner } from "@/components/records/recordUi";
import {
  buildCryptoHistory,
  buildFireProgressSeries,
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  calculateFireProjection,
  mergeManualAndRecurringCashflows,
  sanitizeSeriesPoints,
  summarizeAssetAllocation,
  summarizeCashflows,
  toDecimal,
  updateLatestCandle,
  type ChartTimeframe,
} from "@/core/finance";
import { buildLiveDashboardInsights } from "./dashboardInsights";
import { getTodayIsoDate } from "./portfolioStoreDefaults";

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
  const [overviewSheet, setOverviewSheet] = useState<"trade" | "cashflow" | null>(null);
  const [portfolioTimeframe, setPortfolioTimeframe] = useState<ChartTimeframe>("1A");
  const [cryptoTimeframe, setCryptoTimeframe] = useState<ChartTimeframe>("1G");
  const {
    state,
    holdingModels,
    cashflowModels,
    recurringTemplates,
    besSettings,
    besNetWorth,
    netVestedPortfolioTry,
    fireInput,
    marketSyncInfo,
    refreshMarketPrices,
    toggleCurrency,
    addHolding,
    recordTrade,
    deleteTrade,
    removeHolding,
    updateHolding,
    addCashflow,
    removeCashflow,
    updateCashflow,
    addRecurringTemplate,
    reviseRecurringTemplate,
    toggleRecurringTemplate,
    removeRecurringTemplate,
    updateBesSettings,
    addNetWorthSnapshot,
    updateNetWorthSnapshot,
    deleteNetWorthSnapshot,
    addQuickEntry,
    updateQuickEntry,
    deleteQuickEntry,
    undoLastDelete,
    dismissUndo,
    lastUndo,
    setVaultVersion,
    updateFireSettings,
    resetToDemo,
    clearAllData,
    restoreState,
  } = usePortfolioStore();

  const cryptoFeed = useCryptoLiveFeed(state.usdTryRate, "BTCUSDT");
  const { lockBannerVisible, dismissLockBanner } = useVaultAutoLock();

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
        currentPortfolio: netVestedPortfolioTry,
        monthlyContribution: "0",
        monthlyIncome: "0",
        withdrawalRate: "0.04",
        expectedRealReturn: "0.05",
      });
    }
  }, [fireInput, netVestedPortfolioTry]);

  const activeCashflows = useMemo(() => {
    const todayMonth = getTodayIsoDate().slice(0, 7);
    const months = Array.from(
      new Set([todayMonth, ...cashflowModels.map((c) => c.flowDate.slice(0, 7))]),
    );
    return mergeManualAndRecurringCashflows(cashflowModels, recurringTemplates, months);
  }, [cashflowModels, recurringTemplates]);

  const cashflow = useMemo(
    () => summarizeCashflows(activeCashflows, { currency: "TRY" }),
    [activeCashflows],
  );
  const allocation = useMemo(() => summarizeAssetAllocation(holdingModels), [holdingModels]);
  const hasCryptoHoldings = useMemo(
    () => holdingModels.some((item) => item.assetClass === "CRYPTO"),
    [holdingModels],
  );
  const fireSeries = useMemo(() => {
    try {
      return buildFireProgressSeries(fireInput, 12);
    } catch {
      return sanitizeSeriesPoints([]);
    }
  }, [fireInput]);

  const insights = useMemo(
    () =>
      buildLiveDashboardInsights({
        annualExpense: state.fireSettings.annualExpense,
        holdings: holdingModels.map((h) => {
          const raw = state.holdings.find((item) => item.id === h.id);
          return {
            ...h,
            isBesStateContribution: raw?.isBesStateContribution,
            tradeDate: raw?.tradeDate,
          };
        }),
        cashflows: activeCashflows,
        dividends: state.dividends,
        besSettings,
      }),
    [state.fireSettings.annualExpense, state.holdings, state.dividends, holdingModels, activeCashflows, besSettings],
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
        totalPortfolioTry: netVestedPortfolioTry,
        totalCostTry,
        usdTryRate: state.usdTryRate,
        annualInflationPct: "44.00",
        fireTargetTry: fire.fireTarget,
        fireProgressPct: fire.progressPct,
        fireYearsPart: fire.yearsPart,
        fireMonthsPart: fire.monthsPart,
      }),
    [netVestedPortfolioTry, totalCostTry, state.usdTryRate, fire],
  );

  const portfolioOhlcPoints = useMemo(() => {
    const displayVal = convertTryToDisplay(netVestedPortfolioTry, displayCurrency, state.usdTryRate);
    const displayCost = convertTryToDisplay(totalCostTry, displayCurrency, state.usdTryRate);
    return buildPortfolioValueHistory(displayVal, displayCost, portfolioTimeframe);
  }, [netVestedPortfolioTry, totalCostTry, displayCurrency, state.usdTryRate, portfolioTimeframe]);

  const cryptoOhlcPoints = useMemo(() => {
    const base = buildCryptoHistory(cryptoFeed.priceUsd, cryptoTimeframe);
    return updateLatestCandle(base, cryptoFeed.priceUsd);
  }, [cryptoFeed.priceUsd, cryptoTimeframe]);

  const displayNetCashflow = convertTryToDisplay(
    cashflow.netCashflow,
    displayCurrency,
    state.usdTryRate,
  );

  return (
    <div className="kr-app-shell">
      <main className="mx-auto max-w-5xl space-y-4 p-4 pb-28 md:pb-6">
        <header className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">Kendi Rotan</h1>
              <span className="kr-badge-emerald">$0/ay Anonim</span>
            </div>
            <p className="text-xs text-slate-600">Portföy, Nakit Akışı ve FIRE</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeSwitcher />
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

        {lockBannerVisible ? <VaultAutoLockBanner onDismiss={dismissLockBanner} /> : null}

        <nav aria-label="Ana menü" className="kr-bottom-nav">
          {(
            [
              ["ozet", "Özet"],
              ["portfoy", "Portföy"],
              ["fire", "FIRE & Bütçe"],
              ["araclar", "TR & Gizlilik"],
            ] as const
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              data-active={activeTab === tabId}
              aria-current={activeTab === tabId ? "page" : undefined}
              onClick={() => setActiveTab(tabId)}
              className="kr-nav-item"
            >
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {activeTab === "ozet" ? (
          <OverviewTab
            financialXRay={financialXRay}
            besBreakdown={besNetWorth}
            displayCurrency={displayCurrency}
            usdTryRate={state.usdTryRate}
            displayNetCashflow={displayNetCashflow}
            savingsRatePct={cashflow.savingsRatePct}
            quickEntrySlot={
              <QuickEntryPanel
                snapshots={state.netWorthSnapshots}
                quickEntries={state.quickEntries}
                onAddSnapshot={addNetWorthSnapshot}
                onUpdateSnapshot={updateNetWorthSnapshot}
                onDeleteSnapshot={deleteNetWorthSnapshot}
                onAddQuickEntry={addQuickEntry}
                onUpdateQuickEntry={updateQuickEntry}
                onDeleteQuickEntry={deleteQuickEntry}
              />
            }
            portfolioOhlcPoints={portfolioOhlcPoints}
            portfolioTimeframe={portfolioTimeframe}
            onPortfolioTimeframeChange={setPortfolioTimeframe}
            hasCryptoHoldings={hasCryptoHoldings}
            cryptoFeed={cryptoFeed}
            cryptoOhlcPoints={cryptoOhlcPoints}
            cryptoTimeframe={cryptoTimeframe}
            onCryptoTimeframeChange={setCryptoTimeframe}
            fireSeries={fireSeries}
            allocation={allocation}
            onOpenPortfolioTab={() => setActiveTab("portfoy")}
            onOpenFireTab={() => setActiveTab("fire")}
            onOpenTradeSheet={() => setOverviewSheet("trade")}
            onOpenCashflowSheet={() => setOverviewSheet("cashflow")}
          />
        ) : null}

        {activeTab === "portfoy" ? (
          <div className="space-y-4">
            <PortfolioManagerCard
              holdings={state.holdings}
              usdTryRate={state.usdTryRate}
              marketSyncInfo={marketSyncInfo}
              onRefreshMarketPrices={() => void refreshMarketPrices()}
              onAddHolding={addHolding}
              onRecordTrade={recordTrade}
              onDeleteTrade={deleteTrade}
              onRemoveHolding={removeHolding}
              onUpdateHolding={updateHolding}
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
              recurringTemplates={recurringTemplates}
              onUpdateFireSettings={updateFireSettings}
              onAddCashflow={addCashflow}
              onRemoveCashflow={removeCashflow}
              onUpdateCashflow={updateCashflow}
              onAddRecurringTemplate={addRecurringTemplate}
              onReviseRecurringTemplate={reviseRecurringTemplate}
              onToggleRecurringTemplate={toggleRecurringTemplate}
              onRemoveRecurringTemplate={removeRecurringTemplate}
            />
          </div>
        ) : null}

        {activeTab === "araclar" ? (
          <div className="space-y-4">
            <TrMarketSummaryCard
              dividendSummary={insights.dividendSummary}
              besSummary={insights.besSummary}
              realReturn={insights.realReturn}
              ipoScenario={insights.ipoScenario}
              isLiveData={insights.isLiveData}
              besBreakdown={insights.besBreakdown}
              besSettings={besSettings}
              onUpdateBesSettings={updateBesSettings}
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

      <UndoDeleteBanner undo={lastUndo} onUndo={undoLastDelete} onDismiss={dismissUndo} />

      {overviewSheet === "trade" ? (
        <TradeEntrySheet
          holdings={state.holdings}
          usdTryRate={state.usdTryRate}
          onClose={() => setOverviewSheet(null)}
          onSubmitTrade={recordTrade}
        />
      ) : null}

      {overviewSheet === "cashflow" ? (
        <CashflowAddSheet
          defaultDate={getTodayIsoDate()}
          onClose={() => setOverviewSheet(null)}
          onAddCashflow={addCashflow}
        />
      ) : null}
    </div>
  );
}

export function Faz3Dashboard() {
  return (
    <ThemeProvider>
      <PrivacyProvider defaultPrivate={false}>
        <DashboardContent />
      </PrivacyProvider>
    </ThemeProvider>
  );
}
