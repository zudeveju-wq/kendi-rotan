"use client";

import React, { useEffect, useMemo, useState } from "react";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { DashboardHydratingSkeleton } from "@/components/dashboard/DashboardHydratingSkeleton";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import {
  convertTryToDisplay,
  usePortfolioStore,
} from "@/components/dashboard/usePortfolioStore";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyProvider, PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { useVaultAutoLock } from "@/components/privacy/useVaultAutoLock";
import { useVaultAutoSync } from "@/components/privacy/useVaultAutoSync";
import { useVaultSyncStatus } from "@/components/privacy/useVaultSyncStatus";
import { VaultAutoLockBanner } from "@/components/privacy/VaultAutoLockControls";
import { VaultSyncStatusBadge } from "@/components/privacy/VaultSyncStatusBadge";
import { ThemeProvider, ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import { UndoDeleteBanner } from "@/components/records/recordUi";
import {
  buildFireProgressSeries,
  calculateFinancialXRay,
  calculateFireProjection,
  mergeManualAndRecurringCashflows,
  sanitizeSeriesPoints,
  summarizeAssetAllocation,
  summarizeCashflows,
  toDecimal,
  type ChartTimeframe,
} from "@/core/finance";
import { tr } from "@/content/tr";
import { buildLiveDashboardInsights } from "./dashboardInsights";
import { parseInitialTab, scrollWindowToTop, type AppTab } from "./dashboardTab";
import { getTodayIsoDate } from "./portfolioStoreDefaults";

export type { AppTab };

function DashboardContent() {
  const [activeTab, setActiveTab] = useState<AppTab>("ozet");
  const selectTab = (tabId: AppTab) => {
    setActiveTab(tabId);
    scrollWindowToTop();
  };
  const [overviewSheet, setOverviewSheet] = useState<"trade" | "cashflow" | null>(null);
  const [portfolioTimeframe, setPortfolioTimeframe] = useState<ChartTimeframe>("1A");
  const [focusedChartSymbol, setFocusedChartSymbol] = useState<string | null>(null);
  const store = usePortfolioStore();
  const {
    state,
    hydrated,
    pricesReady,
    holdingModels,
    reconciledHoldings,
    cashflowModels,
    recurringTemplates,
    besSettings,
    besNetWorth,
    netVestedPortfolioTry,
    fireInput,
    marketSyncInfo,
  } = store;

  const { isVaultLocked, lockBannerVisible, dismissLockBanner } = useVaultAutoLock();
  const vaultSync = useVaultSyncStatus({ onSyncedVersion: store.setVaultVersion });
  const autoSync = useVaultAutoSync({
    state,
    hydrated,
    userMutationSeq: store.userMutationSeq,
    isLocked: isVaultLocked,
    onSyncedVersion: store.setVaultVersion,
    onRemotePulled: store.restoreState,
  });

  const openVaultPanel = () => {
    setActiveTab("araclar");
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>('[data-testid="privacy-backup-sheet"]');
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };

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

  const totalCostUsdHistorical = useMemo(() => {
    const sum = reconciledHoldings
      .filter((h) => toDecimal(h.quantity).gt(0) && h.costUsdHistorical && toDecimal(h.costUsdHistorical).gt(0))
      .reduce((acc, h) => acc.plus(toDecimal(h.costUsdHistorical!)), toDecimal("0"));
    return sum.gt(0) ? sum.toFixed(2) : undefined;
  }, [reconciledHoldings]);

  const financialXRay = useMemo(
    () =>
      calculateFinancialXRay({
        totalPortfolioTry: netVestedPortfolioTry,
        totalCostTry,
        totalCostUsdHistorical,
        usdTryRate: state.usdTryRate,
        annualInflationPct: "44.00",
        fireTargetTry: fire.fireTarget,
        fireProgressPct: fire.progressPct,
        fireYearsPart: fire.yearsPart,
        fireMonthsPart: fire.monthsPart,
      }),
    [netVestedPortfolioTry, totalCostTry, totalCostUsdHistorical, state.usdTryRate, fire],
  );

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
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">{tr.brand.name}</h1>
              <span className="kr-badge-emerald">{tr.brand.badge}</span>
              <HowToUseLauncher />
            </div>
            <p className="text-xs text-slate-600">{tr.brand.tagline}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <VaultSyncStatusBadge
              vaultVersion={state.vaultVersion}
              isDirty={vaultSync.meta.dirty}
              queuedCount={vaultSync.outbox.length}
              hasConflict={vaultSync.meta.lastConflict !== null}
              isSyncing={vaultSync.isSyncing || autoSync.isAutoSyncing}
              isOnline={vaultSync.isOnline}
              onClick={openVaultPanel}
            />
            <ThemeSwitcher />
            <button
              type="button"
              onClick={store.toggleCurrency}
              data-testid="currency-toggle-button"
              className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              {displayCurrency === "TRY" ? tr.nav.currencyToggleTry : tr.nav.currencyToggleUsd}
            </button>
            <PrivacyToggleButton />
            <PwaInstallBar />
          </div>
        </header>

        {lockBannerVisible ? <VaultAutoLockBanner onDismiss={dismissLockBanner} /> : null}

        <nav aria-label={tr.nav.ariaLabel} className="kr-bottom-nav">
          {(["ozet", "portfoy", "fire", "araclar"] as const).map((tabId) => (
            <button
              key={tabId}
              type="button"
              data-active={activeTab === tabId}
              aria-current={activeTab === tabId ? "page" : undefined}
              onClick={() => selectTab(tabId)}
              className="kr-nav-item"
            >
              <span className="truncate max-w-full">{tr.nav.tabs[tabId].label}</span>
            </button>
          ))}
        </nav>

        <p
          data-testid="tab-scope-banner"
          className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
        >
          <span className="font-semibold text-slate-800">{tr.nav.tabs[activeTab].label}:</span>{" "}
          {tr.nav.tabs[activeTab].scope}
        </p>

        {!hydrated || !pricesReady ? (
          <DashboardHydratingSkeleton />
        ) : (
          <>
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
                    onAddSnapshot={store.addNetWorthSnapshot}
                    onUpdateSnapshot={store.updateNetWorthSnapshot}
                    onDeleteSnapshot={store.deleteNetWorthSnapshot}
                    onAddQuickEntry={store.addQuickEntry}
                    onUpdateQuickEntry={store.updateQuickEntry}
                    onDeleteQuickEntry={store.deleteQuickEntry}
                  />
                }
                currentPortfolioTry={netVestedPortfolioTry}
                portfolioTimeframe={portfolioTimeframe}
                onPortfolioTimeframeChange={setPortfolioTimeframe}
                holdings={reconciledHoldings}
                focusedChartSymbol={focusedChartSymbol}
                fireSeries={fireSeries}
                allocation={allocation}
                onOpenPortfolioTab={() => selectTab("portfoy")}
                onOpenFireTab={() => selectTab("fire")}
                onOpenTradeSheet={() => setOverviewSheet("trade")}
                onOpenCashflowSheet={() => setOverviewSheet("cashflow")}
                marketSyncInfo={marketSyncInfo}
                onRefreshMarketPrices={() => store.refreshMarketPrices()}
              />
            ) : null}

            {activeTab === "portfoy" ? (
              <div className="space-y-4">
                <PortfolioManagerCard
                  holdings={reconciledHoldings}
                  usdTryRate={state.usdTryRate}
                  marketSyncInfo={marketSyncInfo}
                  onRefreshMarketPrices={() => store.refreshMarketPrices()}
                  onAddHolding={store.addHolding}
                  onRecordTrade={store.recordTrade}
                  onDeleteTrade={store.deleteTrade}
                  onRemoveHolding={store.removeHolding}
                  onUpdateHolding={store.updateHolding}
                  onOpenChart={(symbol) => {
                    setFocusedChartSymbol(symbol);
                    selectTab("ozet");
                  }}
                  allocation={allocation}
                />
              </div>
            ) : null}

            {activeTab === "fire" ? (
              <div className="space-y-4">
                <FireAndCashflowPanel
                  annualExpense={state.fireSettings.annualExpense}
                  expectedRealReturn={state.fireSettings.expectedRealReturn}
                  currentPortfolio={String(fireInput.currentPortfolio)}
                  monthlyContribution={String(fireInput.monthlyContribution)}
                  withdrawalRate={fireInput.withdrawalRate !== undefined ? String(fireInput.withdrawalRate) : "0.04"}
                  cashflows={cashflowModels}
                  recurringTemplates={recurringTemplates}
                  onUpdateFireSettings={store.updateFireSettings}
                  onAddCashflow={store.addCashflow}
                  onRemoveCashflow={store.removeCashflow}
                  onUpdateCashflow={store.updateCashflow}
                  onAddRecurringTemplate={store.addRecurringTemplate}
                  onReviseRecurringTemplate={store.reviseRecurringTemplate}
                  onToggleRecurringTemplate={store.toggleRecurringTemplate}
                  onRemoveRecurringTemplate={store.removeRecurringTemplate}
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
                  onUpdateBesSettings={store.updateBesSettings}
                />
                <TrCalculatorsPanel deviceId={state.deviceId} existingBesPositions={store.besExistingPositions} onApplyBesContribution={store.applyBesContribution} onApplyBesRebalance={store.applyBesRebalance} />
                <PrivacyAndBackupSheet
                  state={state}
                  onResetToDemo={store.resetToDemo}
                  onClearAll={store.clearAllData}
                  onRestoreState={store.restoreState}
                  onVaultVersionChange={store.setVaultVersion}
                />
              </div>
            ) : null}
          </>
        )}

        <SupportFooter />
      </main>

      <UndoDeleteBanner undo={store.lastUndo} onUndo={store.undoLastDelete} onDismiss={store.dismissUndo} />

      {overviewSheet === "trade" ? (
        <TradeEntrySheet
          holdings={state.holdings}
          usdTryRate={state.usdTryRate}
          onClose={() => setOverviewSheet(null)}
          onSubmitTrade={store.recordTrade}
        />
      ) : null}

      {overviewSheet === "cashflow" ? (
        <CashflowAddSheet
          defaultDate={getTodayIsoDate()}
          onClose={() => setOverviewSheet(null)}
          onAddCashflow={store.addCashflow}
          onAddRecurringTemplate={store.addRecurringTemplate}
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
