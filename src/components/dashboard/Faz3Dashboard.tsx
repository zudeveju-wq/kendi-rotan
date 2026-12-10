"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { QuickEntryPanel } from "@/components/entry/QuickEntryPanel";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { DashboardHydratingSkeleton } from "@/components/dashboard/DashboardHydratingSkeleton";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import {
  convertTryToDisplay,
  usePortfolioStore,
} from "@/components/dashboard/usePortfolioStore";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { useDailyMarketChanges } from "@/components/portfolio/useDailyMarketChanges";
import { pickBesActions } from "@/components/portfolio/besUiHelpers";
import { DriveNewerBackupBanner } from "@/components/backup/DriveNewerBackupBanner";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { useVaultAutoLock } from "@/components/privacy/useVaultAutoLock";
import { useVaultAutoSync } from "@/components/privacy/useVaultAutoSync";
import { useVaultSyncStatus } from "@/components/privacy/useVaultSyncStatus";
import { VaultAutoLockBanner } from "@/components/privacy/VaultAutoLockControls";
import { VaultAutoSyncNoticeBanner } from "@/components/privacy/VaultAutoSyncNoticeBanner";
import { VaultSyncStatusBadge } from "@/components/privacy/VaultSyncStatusBadge";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { ActionToastProvider, useActionToast } from "@/components/ui/ActionToastProvider";
import {
  buildFireProgressSeries, calculateFinancialXRay, calculateFireProjection,
  calculatePortfolioDailyPerformance, PORTFOLIO_FILTER_ALL, resolveFallbackPortfolioId,
  sanitizeSeriesPoints, summarizeAssetAllocation, toDecimal,
  type ChartTimeframe, type PortfolioFilterId,
} from "@/core/finance";
import { tr } from "@/content/tr";
import { DashboardChrome } from "./DashboardChrome";
import { DashboardOverlays, type ActiveOverlaySheet } from "./DashboardOverlays";
import { DemoDataBanner } from "./DemoDataBanner";
import type { QuickAddOptionKind } from "./QuickAddDrawer";
import { useAndroidCashflowWidgetBridge } from "./androidCashflowBridge";
import { buildLiveDashboardInsights } from "./dashboardInsights";
import { cleanSettingsUrlForTab, scrollWindowToTop, writeSavedTab, type AppTab } from "./dashboardTab";
import { getTodayIsoDate } from "./portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "./useDashboardFeedbackActions";
import { useWidgetUrlNavigation } from "./useWidgetUrlNavigation";

export type { AppTab };

function DashboardContent({ isAndroidApp = false, initialTab }: { isAndroidApp?: boolean; initialTab?: AppTab }) {
  const [activeTab, setActiveTab] = useState<AppTab>(initialTab ?? "ozet");
  const [legacyVaultOpenSignal, setLegacyVaultOpenSignal] = useState(0);
  const selectTab = (tabId: AppTab) => {
    setActiveTab(tabId);
    writeSavedTab(tabId);
    cleanSettingsUrlForTab(tabId);
    scrollWindowToTop();
  };
  const [overviewSheet, setOverviewSheet] = useState<ActiveOverlaySheet>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [activePortfolioId, setActivePortfolioId] = useState<PortfolioFilterId>(PORTFOLIO_FILTER_ALL);
  const [portfolioTimeframe, setPortfolioTimeframe] = useState<ChartTimeframe>("1A");
  const [focusedChartSymbol, setFocusedChartSymbol] = useState<string | null>(null);
  const { showToast } = useActionToast();
  const store = usePortfolioStore();
  const feedback = useDashboardFeedbackActions(store, showToast);
  const {
    state, hydrated, pricesReady, holdingModels, reconciledHoldings, cashflowModels,
    recurringTemplates, besSettings, netVestedPortfolioTry, fireInput, marketSyncInfo, portfolios,
  } = store;
  const defaultPortfolioId =
    activePortfolioId !== PORTFOLIO_FILTER_ALL && portfolios.some((p) => p.id === activePortfolioId)
      ? activePortfolioId
      : resolveFallbackPortfolioId(portfolios);

  const { isVaultLocked, lockBannerVisible, dismissLockBanner, unlockPrivacyNow } = useVaultAutoLock();
  const vaultSync = useVaultSyncStatus({ onSyncedVersion: store.setVaultVersion });
  const driveAutoSync = useDriveAutoSync({
    state, hydrated, userMutationSeq: store.userMutationSeq, onRestoreState: feedback.restoreState,
  });
  const autoSync = useVaultAutoSync({
    state, hydrated, userMutationSeq: store.userMutationSeq, isLocked: isVaultLocked,
    pausedByDriveSync: driveAutoSync.autoSyncEnabled,
    onSyncedVersion: store.setVaultVersion,
    onRemotePulled: store.restoreState,
    onRemoteMerged: store.mergeRemoteVaultState,
  });

  const openSyncPanel = () => {
    setActiveTab("araclar");
    if (!driveAutoSync.autoSyncEnabled) setLegacyVaultOpenSignal((prev) => prev + 1);
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        const selector = driveAutoSync.autoSyncEnabled
          ? '[data-testid="drive-file-backup-card"]'
          : '[data-testid="privacy-backup-sheet"], [data-testid="legacy-vault-bridge-section"]';
        document.querySelector<HTMLElement>(selector)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }
  };

  const openTradeSheet = () => { if (!isVaultLocked) setOverviewSheet("trade"); };
  const openQuickAddDrawer = () => { if (!isVaultLocked) setQuickAddOpen(true); };
  const handleSelectQuickAdd = (option: QuickAddOptionKind) => { if (!isVaultLocked) setOverviewSheet(option); };

  useEffect(() => {
    if (!isVaultLocked) return;
    setQuickAddOpen(false);
    setOverviewSheet((current) =>
      current === "trade" || current === "quick_asset" || current === "new_portfolio" ? null : current,
    );
  }, [isVaultLocked]);

  useWidgetUrlNavigation({ initialTab, isVaultLocked, setActiveTab, setOverviewSheet, setQuickAddOpen });

  const besSyncTriggeredRef = useRef(false);
  useEffect(() => {
    if (!hydrated || besSyncTriggeredRef.current) return;
    besSyncTriggeredRef.current = true;
    store.syncDueBesContributions();
  }, [hydrated, store]);

  const besActions = useMemo(() => pickBesActions(store), [store]);

  const displayCurrency = state.displayCurrency;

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
            besContractId: raw?.besContractId,
          };
        }),
        cashflows: cashflowModels,
        recurringTemplates,
        dividends: state.dividends,
        besSettings,
        besContracts: state.besContracts ?? [],
        asOfDate: getTodayIsoDate(),
      }),
    [state.fireSettings.annualExpense, state.holdings, state.dividends, state.besContracts, holdingModels, cashflowModels, recurringTemplates, besSettings],
  );

  const vestedPortfolioTry = insights.besBreakdown?.netVestedPortfolioTry ?? netVestedPortfolioTry;
  const monthFlow = insights.activeMonthCashflow;
  useAndroidCashflowWidgetBridge({ hydrated, isVaultLocked, monthFlow, displayCurrency, usdTryRate: state.usdTryRate });
  const fireInputForMonth = useMemo(
    () => ({ ...fireInput, currentPortfolio: vestedPortfolioTry, monthlyContribution: monthFlow.monthlySavingsTry, monthlyIncome: monthFlow.totalIncome }),
    [fireInput, vestedPortfolioTry, monthFlow],
  );

  const fire = useMemo(() => {
    try { return calculateFireProjection(fireInputForMonth); } catch {
      return calculateFireProjection({ annualExpense: "420000", currentPortfolio: vestedPortfolioTry, monthlyContribution: "0", monthlyIncome: "0", withdrawalRate: "0.04", expectedRealReturn: "0.05" });
    }
  }, [fireInputForMonth, vestedPortfolioTry]);

  const allocation = useMemo(() => summarizeAssetAllocation(holdingModels), [holdingModels]);
  const fireSeries = useMemo(() => {
    try { return buildFireProgressSeries(fireInputForMonth, 12); } catch { return sanitizeSeriesPoints([]); }
  }, [fireInputForMonth]);

  const totalCostTry = useMemo(
    () => holdingModels.reduce((acc, item) => acc.plus(toDecimal(item.costTry)), toDecimal("0")).toFixed(2),
    [holdingModels],
  );

  const totalCostUsdHistorical = useMemo(() => {
    const sum = reconciledHoldings
      .filter((h) => toDecimal(h.quantity).gt(0) && h.costUsdHistorical && toDecimal(h.costUsdHistorical).gt(0))
      .reduce((acc, h) => acc.plus(toDecimal(h.costUsdHistorical!)), toDecimal("0"));
    return sum.gt(0) ? sum.toFixed(2) : undefined;
  }, [reconciledHoldings]);

  const dailyChanges = useDailyMarketChanges(reconciledHoldings, marketSyncInfo?.lastUpdatedAt ?? marketSyncInfo?.statusMessage ?? null);
  const dailyPerformance = useMemo(
    () => calculatePortfolioDailyPerformance(reconciledHoldings, dailyChanges, { displayCurrency, usdTryRate: state.usdTryRate }),
    [reconciledHoldings, dailyChanges, displayCurrency, state.usdTryRate],
  );

  const financialXRay = useMemo(
    () =>
      calculateFinancialXRay({
        totalPortfolioTry: vestedPortfolioTry,
        totalCostTry,
        totalCostUsdHistorical,
        usdTryRate: state.usdTryRate,
        annualInflationPct: "44.00",
        fireTargetTry: fire.fireTarget,
        fireProgressPct: fire.progressPct,
        fireYearsPart: fire.yearsPart,
        fireMonthsPart: fire.monthsPart,
        dailyPerformance: dailyPerformance.summary,
      }),
    [vestedPortfolioTry, totalCostTry, totalCostUsdHistorical, state.usdTryRate, fire, dailyPerformance.summary],
  );

  const displayNetCashflow = convertTryToDisplay(monthFlow.netCashflow, displayCurrency, state.usdTryRate);

  return (
    <div className="kr-app-shell">
      <main className="mx-auto max-w-5xl space-y-4 p-4 md:pb-6">
        <DashboardChrome
          activeTab={activeTab}
          onSelectTab={selectTab}
          onOpenQuickAdd={openQuickAddDrawer}
          tradeEntryBlocked={isVaultLocked}
          displayCurrency={displayCurrency}
          onToggleCurrency={store.toggleCurrency}
          syncBadge={
            <VaultSyncStatusBadge
              vaultVersion={state.vaultVersion} isDirty={vaultSync.meta.dirty}
              queuedCount={vaultSync.outbox.length} hasConflict={vaultSync.meta.lastConflict !== null}
              isSyncing={vaultSync.isSyncing || autoSync.isAutoSyncing} isOnline={vaultSync.isOnline}
              driveSync={{
                active: driveAutoSync.autoSyncEnabled, isSyncing: driveAutoSync.isAutoSyncing,
                hasDirtyChanges: driveAutoSync.syncMeta.dirtyAt !== null,
                sessionNeedsRefresh: driveAutoSync.syncMeta.sessionNeedsRefresh,
              }}
              onClick={openSyncPanel}
            />
          }
        />

        {lockBannerVisible ? <VaultAutoLockBanner onDismiss={dismissLockBanner} onUnlock={unlockPrivacyNow} /> : null}
        {!driveAutoSync.autoSyncEnabled && autoSync.passphraseRequiredNotice ? (
          <VaultAutoSyncNoticeBanner message={autoSync.passphraseRequiredNotice} onOpenVault={openSyncPanel} onDismiss={autoSync.dismissPassphraseNotice} />
        ) : null}
        <DriveNewerBackupBanner driveAutoSync={driveAutoSync} />
        {hydrated && store.isDemoData ? <DemoDataBanner onClearDemoAndStart={feedback.clearDemoAndStart} /> : null}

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
                besBreakdown={insights.besBreakdown}
                displayCurrency={displayCurrency}
                usdTryRate={state.usdTryRate}
                displayNetCashflow={displayNetCashflow}
                savingsRatePct={monthFlow.savingsRatePct}
                quickEntrySlot={
                  <QuickEntryPanel
                    portfolios={portfolios} holdings={state.holdings} usdTryRate={state.usdTryRate}
                    selectedPortfolioId={defaultPortfolioId}
                    snapshots={state.netWorthSnapshots}
                    quickEntries={state.quickEntries}
                    onAddSnapshot={feedback.addNetWorthSnapshot}
                    onUpdateSnapshot={feedback.updateNetWorthSnapshot}
                    onDeleteSnapshot={feedback.deleteNetWorthSnapshot}
                    onAddQuickEntry={feedback.addQuickEntry} onUpdateQuickEntry={feedback.updateQuickEntry}
                    onDeleteQuickEntry={feedback.deleteQuickEntry} onCommitBulkAssets={feedback.addBulkAssets}
                  />
                }
                currentPortfolioTry={vestedPortfolioTry}
                portfolioTimeframe={portfolioTimeframe}
                onPortfolioTimeframeChange={setPortfolioTimeframe}
                holdings={reconciledHoldings}
                focusedChartSymbol={focusedChartSymbol}
                fireSeries={fireSeries}
                allocation={allocation}
                onOpenPortfolioTab={() => selectTab("portfoy")}
                onOpenFireTab={() => selectTab("fire")}
                onOpenTradeSheet={openTradeSheet}
                onOpenCashflowSheet={() => setOverviewSheet("cashflow")}
                marketSyncInfo={marketSyncInfo}
                onRefreshMarketPrices={() => store.refreshMarketPrices()}
                hasCashflows={cashflowModels.length > 0 || recurringTemplates.length > 0}
                dailySummary={dailyPerformance.summary}
              />
            ) : null}

            {activeTab === "portfoy" ? (
              <div className="space-y-4">
                <PortfolioManagerCard
                  holdings={reconciledHoldings}
                  usdTryRate={state.usdTryRate}
                  displayCurrency={displayCurrency}
                  dailyChanges={dailyChanges}
                  dailyPerformance={dailyPerformance}
                  marketSyncInfo={marketSyncInfo}
                  onRefreshMarketPrices={() => store.refreshMarketPrices()}
                  onRefreshHistoricalFx={feedback.refreshHistoricalFx}
                  onAddHolding={feedback.addHolding}
                  onRecordTrade={feedback.recordTrade}
                  onUpdateTrade={feedback.updateTrade}
                  onDeleteTrade={feedback.deleteTrade}
                  onRemoveHolding={feedback.removeHolding}
                  onUpdateHolding={feedback.updateHolding}
                  onOpenChart={(symbol) => { setFocusedChartSymbol(symbol); selectTab("ozet"); }}
                  allocation={allocation}
                  besContracts={state.besContracts ?? []}
                  besPendingContributions={state.besPendingContributions ?? []}
                  besSettings={besSettings}
                  besActions={besActions}
                  portfolios={portfolios}
                  activePortfolioId={activePortfolioId}
                  onSelectPortfolio={setActivePortfolioId}
                  onCreatePortfolio={feedback.createPortfolio}
                  onRenamePortfolio={feedback.renamePortfolio}
                  onDeletePortfolio={feedback.deletePortfolio}
                  onClearPortfolio={feedback.clearPortfolio}
                  onMoveHoldingPortfolio={feedback.moveHoldingPortfolio}
                />
              </div>
            ) : null}

            {activeTab === "fire" ? (
              <div className="space-y-4">
                <FireAndCashflowPanel
                  annualExpense={state.fireSettings.annualExpense}
                  expectedRealReturn={state.fireSettings.expectedRealReturn}
                  currentPortfolio={String(fireInputForMonth.currentPortfolio)}
                  monthlyContribution={String(fireInputForMonth.monthlyContribution)}
                  withdrawalRate={fireInput.withdrawalRate !== undefined ? String(fireInput.withdrawalRate) : "0.04"}
                  cashflows={cashflowModels}
                  recurringTemplates={recurringTemplates}
                  onUpdateFireSettings={store.updateFireSettings}
                  onAddCashflow={feedback.addCashflow}
                  onRemoveCashflow={feedback.removeCashflow}
                  onUpdateCashflow={feedback.updateCashflow}
                  onAddRecurringTemplate={feedback.addRecurringTemplate}
                  onReviseRecurringTemplate={store.reviseRecurringTemplate}
                  onToggleRecurringTemplate={store.toggleRecurringTemplate}
                  onRemoveRecurringTemplate={feedback.removeRecurringTemplate}
                />
              </div>
            ) : null}

            {activeTab === "araclar" ? (
              <ToolsTab
                state={state} insights={insights} besSettings={besSettings}
                isAndroidApp={isAndroidApp} legacyVaultOpenSignal={legacyVaultOpenSignal}
                onUpdateBesSettings={store.updateBesSettings}
                onResetToDemo={store.resetToDemo} onClearAll={store.clearAllData}
                onRestoreState={feedback.restoreState} onVaultVersionChange={store.setVaultVersion}
                onCommitBulkAssets={feedback.addBulkAssets} driveAutoSync={driveAutoSync}
              />
            ) : null}
          </>
        )}

        <SupportFooter hideSupport />
      </main>

      <DashboardOverlays
        quickAddOpen={quickAddOpen} onCloseQuickAdd={() => setQuickAddOpen(false)}
        onSelectQuickAdd={handleSelectQuickAdd} activeSheet={overviewSheet} onCloseSheet={() => setOverviewSheet(null)}
        portfolios={portfolios} defaultPortfolioId={defaultPortfolioId}
        holdings={state.holdings} usdTryRate={state.usdTryRate}
        besContracts={state.besContracts ?? []} besActions={besActions}
        snapshots={state.netWorthSnapshots} quickEntries={state.quickEntries}
        lastUndo={store.lastUndo} onUndoDelete={store.undoLastDelete} onDismissUndo={store.dismissUndo}
        onSubmitTrade={feedback.recordTrade} onAddCashflow={feedback.addCashflow}
        onAddRecurringTemplate={feedback.addRecurringTemplate} onAddSnapshot={feedback.addNetWorthSnapshot}
        onUpdateSnapshot={feedback.updateNetWorthSnapshot} onDeleteSnapshot={feedback.deleteNetWorthSnapshot}
        onAddQuickEntry={feedback.addQuickEntry} onUpdateQuickEntry={feedback.updateQuickEntry}
        onDeleteQuickEntry={feedback.deleteQuickEntry} onCommitBulkAssets={feedback.addBulkAssets}
        onCreatePortfolio={feedback.createPortfolio}
        onCreatedPortfolio={(created) => setActivePortfolioId(created.id)}
        demoConfirmOpen={feedback.demoConfirmOpen}
        onConfirmDemoCleanStart={feedback.confirmCleanStart}
        onConfirmDemoKeep={feedback.confirmKeepDemo}
        onCancelDemoConfirm={feedback.cancelDemoConfirm}
      />
    </div>
  );
}

export function Faz3Dashboard({ isAndroidApp = false, initialTab }: { isAndroidApp?: boolean; initialTab?: AppTab } = {}) {
  return (
    <ThemeProvider>
      <PrivacyProvider defaultPrivate={false}>
        <ActionToastProvider>
          <DashboardContent isAndroidApp={isAndroidApp} initialTab={initialTab} />
        </ActionToastProvider>
      </PrivacyProvider>
    </ThemeProvider>
  );
}
