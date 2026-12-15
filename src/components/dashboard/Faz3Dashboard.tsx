"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { DashboardHydratingSkeleton } from "@/components/dashboard/DashboardHydratingSkeleton";
import {
  convertTryToDisplay,
  usePortfolioStore,
} from "@/components/dashboard/usePortfolioStore";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { useDailyMarketChanges } from "@/components/portfolio/useDailyMarketChanges";
import { pickBesActions } from "@/components/portfolio/besUiHelpers";
import { appendTermDepositToAllocation, type TermDepositActions } from "@/components/portfolio/termDepositAllocation";
import { DriveNewerBackupBanner } from "@/components/backup/DriveNewerBackupBanner";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { ActionToastProvider, useActionToast } from "@/components/ui/ActionToastProvider";
import {
  buildFireProgressSeries, calculateFinancialXRay, calculateFireProjection,
  calculatePortfolioDailyPerformance, PORTFOLIO_FILTER_ALL, resolveFallbackPortfolioId,
  sanitizeSeriesPoints, summarizeActiveTermDeposits, summarizeAssetAllocation, toDecimal,
  type ChartTimeframe, type PortfolioFilterId,
} from "@/core/finance";
import { DashboardChrome } from "./DashboardChrome";
import { DashboardSyncBadge } from "./DashboardSyncBadge";
import { DriveSyncAttentionBar, openBackupSettingsSection } from "./DriveSyncAttentionBar";
import { MarketRefreshBadge } from "./MarketRefreshBadge";
import { DashboardOverlays, type ActiveOverlaySheet } from "./DashboardOverlays";
import { DemoDataBanner } from "./DemoDataBanner";
import type { QuickAddOptionKind } from "./QuickAddDrawer";
import { useAndroidCashflowWidgetBridge } from "./androidCashflowBridge";
import { buildLiveDashboardInsights } from "./dashboardInsights";
import { cleanSettingsUrlForTab, scrollWindowToTop, writeSavedTab, type AppTab } from "./dashboardTab";
import { getTodayIsoDate } from "./portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "./useDashboardFeedbackActions";
import { useMobileBackGuard } from "./useMobileBackGuard";
import { useWidgetUrlNavigation } from "./useWidgetUrlNavigation";

export type { AppTab };

function DashboardContent({ isAndroidApp = false, initialTab }: { isAndroidApp?: boolean; initialTab?: AppTab }) {
  const [activeTab, setActiveTab] = useState<AppTab>(initialTab ?? "ozet");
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

  const driveAutoSync = useDriveAutoSync({
    state, hydrated, userMutationSeq: store.userMutationSeq, onRestoreState: feedback.restoreState,
  });

  const openSyncPanel = () => openBackupSettingsSection(setActiveTab);

  const openTradeSheet = () => setOverviewSheet("trade");
  const openQuickAddDrawer = () => setQuickAddOpen(true);
  const handleSelectQuickAdd = (option: QuickAddOptionKind) => setOverviewSheet(option);

  useWidgetUrlNavigation({ initialTab, isVaultLocked: false, setActiveTab, setOverviewSheet, setQuickAddOpen });
  useMobileBackGuard({
    isAndroidApp,
    hasOpenOverlay: quickAddOpen || overviewSheet !== null || feedback.demoConfirmOpen,
    activeTab,
    onCloseTopOverlay: () => {
      if (quickAddOpen) return setQuickAddOpen(false);
      if (overviewSheet !== null) return setOverviewSheet(null);
      if (feedback.demoConfirmOpen) return feedback.cancelDemoConfirm();
      if (typeof document !== "undefined") {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      }
    },
    onGoOverview: () => selectTab("ozet"),
    showToast,
  });

  const besSyncTriggeredRef = useRef(false);
  useEffect(() => {
    if (!hydrated || besSyncTriggeredRef.current) return;
    besSyncTriggeredRef.current = true;
    store.syncDueBesContributions();
  }, [hydrated, store]);

  const besActions = useMemo(() => pickBesActions(store), [store]);
  const tdActions: TermDepositActions = useMemo(() => ({
    add: feedback.addTermDeposit, update: feedback.updateTermDeposit,
    close: feedback.closeTermDeposit, remove: feedback.deleteTermDeposit, renew: feedback.renewTermDeposit,
  }), [feedback]);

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
  useAndroidCashflowWidgetBridge({ hydrated, isVaultLocked: false, monthFlow, displayCurrency, usdTryRate: state.usdTryRate });
  const fireInputForMonth = useMemo(
    () => ({ ...fireInput, currentPortfolio: vestedPortfolioTry, monthlyContribution: monthFlow.monthlySavingsTry, monthlyIncome: monthFlow.totalIncome }),
    [fireInput, vestedPortfolioTry, monthFlow],
  );

  const fire = useMemo(() => {
    try { return calculateFireProjection(fireInputForMonth); } catch {
      return calculateFireProjection({ annualExpense: "420000", currentPortfolio: vestedPortfolioTry, monthlyContribution: "0", monthlyIncome: "0", withdrawalRate: "0.04", expectedRealReturn: "0.05" });
    }
  }, [fireInputForMonth, vestedPortfolioTry]);

  const baseAllocation = useMemo(() => summarizeAssetAllocation(holdingModels), [holdingModels]);
  const tdSummary = useMemo(() => summarizeActiveTermDeposits(state.termDeposits ?? [], getTodayIsoDate(), { TRY: "1", USD: state.usdTryRate, ...(marketSyncInfo?.eurTryRate ? { EUR: marketSyncInfo.eurTryRate } : {}) }, state.usdTryRate), [state.termDeposits, state.usdTryRate, marketSyncInfo?.eurTryRate]);
  const allocation = useMemo(() => appendTermDepositToAllocation(baseAllocation, tdSummary), [baseAllocation, tdSummary]);
  const fireSeries = useMemo(() => {
    try { return buildFireProgressSeries(fireInputForMonth); } catch { return sanitizeSeriesPoints([]); }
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
        termDeposits: state.termDeposits,
        debts: state.debts,
        includeDebtsInNetWorth: state.includeDebtsInNetWorth,
        asOfDate: getTodayIsoDate(),
        fxRates: { TRY: "1", USD: state.usdTryRate, ...(marketSyncInfo?.eurTryRate ? { EUR: marketSyncInfo.eurTryRate } : {}) },
      }),
    [vestedPortfolioTry, totalCostTry, totalCostUsdHistorical, state.usdTryRate, state.termDeposits, state.debts, state.includeDebtsInNetWorth, marketSyncInfo?.eurTryRate, fire, dailyPerformance.summary],
  );

  const displayNetCashflow = convertTryToDisplay(monthFlow.netCashflow, displayCurrency, state.usdTryRate);

  return (
    <div className="kr-app-shell">
      <main className="mx-auto max-w-5xl space-y-4 p-4 md:pb-6">
        <DashboardChrome
          activeTab={activeTab}
          onSelectTab={selectTab}
          onOpenQuickAdd={openQuickAddDrawer}
          tradeEntryBlocked={false}
          displayCurrency={displayCurrency}
          onToggleCurrency={store.toggleCurrency}
          marketBadge={
            <MarketRefreshBadge
              statusMessage={marketSyncInfo?.statusMessage ?? null}
              loading={Boolean(marketSyncInfo?.loading)}
              onRefresh={() => store.refreshMarketPrices()}
            />
          }
          syncBadge={
            <DashboardSyncBadge
              autoSyncEnabled={driveAutoSync.autoSyncEnabled}
              isAutoSyncing={driveAutoSync.isAutoSyncing}
              e2eeSyncPaused={driveAutoSync.syncMeta.e2eeSyncPaused}
              hasConflict={Boolean(driveAutoSync.syncMeta.hasRemoteConflict || (driveAutoSync.conflictBranches?.length ?? 0) > 0 || driveAutoSync.newerRemoteBackup || driveAutoSync.pendingRemotePreview)}
              sessionNeedsRefresh={driveAutoSync.syncMeta.sessionNeedsRefresh}
              lastSyncErrorAt={driveAutoSync.syncMeta.lastSyncErrorAt}
              lastSuccessAt={driveAutoSync.syncMeta.lastAutoSyncAt}
              dirtyAt={driveAutoSync.syncMeta.dirtyAt}
              onClick={openSyncPanel}
            />
          }
        />

        <DriveSyncAttentionBar
          autoSyncEnabled={driveAutoSync.autoSyncEnabled}
          isAutoSyncing={driveAutoSync.isAutoSyncing}
          syncMeta={driveAutoSync.syncMeta}
          onOpenBackupSettings={openSyncPanel}
        />
        <DriveNewerBackupBanner driveAutoSync={driveAutoSync} />
        {hydrated && store.isDemoData ? <DemoDataBanner onClearDemoAndStart={feedback.clearDemoAndStart} /> : null}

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
                currentPortfolioTry={vestedPortfolioTry}
                portfolioTimeframe={portfolioTimeframe}
                onPortfolioTimeframeChange={setPortfolioTimeframe}
                holdings={reconciledHoldings}
                fireSeries={fireSeries}
                allocation={allocation}
                onOpenPortfolioTab={() => selectTab("portfoy")}
                onOpenFireTab={() => selectTab("fire")}
                onOpenTradeSheet={openTradeSheet}
                onOpenCashflowSheet={() => setOverviewSheet("cashflow")}
                hasCashflows={cashflowModels.length > 0 || recurringTemplates.length > 0}
                dailySummary={dailyPerformance.summary}
                portfolios={portfolios}
                activePortfolioId={activePortfolioId}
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
                  onApplyCorporateAction={feedback.applyCorporateAction}
                  allocation={allocation}
                  besContracts={state.besContracts ?? []}
                  besPendingContributions={state.besPendingContributions ?? []}
                  besSettings={besSettings}
                  besActions={besActions}
                  termDeposits={state.termDeposits ?? []}
                  eurTryRate={marketSyncInfo?.eurTryRate}
                  termDepositActions={tdActions}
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
                  customCategories={state.customCashflowCategories ?? []}
                  onAddCustomCategory={store.addCustomCashflowCategory}
                  onUpdateFireSettings={store.updateFireSettings}
                  onAddCashflow={feedback.addCashflow}
                  onAddCashflowWithRecurringTemplate={feedback.addCashflowWithRecurringTemplate}
                  onRemoveCashflow={feedback.removeCashflow}
                  onUpdateCashflow={feedback.updateCashflow}
                  onAddRecurringTemplate={feedback.addRecurringTemplate}
                  onReviseRecurringTemplate={store.reviseRecurringTemplate}
                  onToggleRecurringTemplate={store.toggleRecurringTemplate}
                  onRemoveRecurringTemplate={feedback.removeRecurringTemplate}
                  debtSectionProps={{
                    debts: state.debts ?? [],
                    usdTryRate: state.usdTryRate,
                    eurTryRate: marketSyncInfo?.eurTryRate ?? undefined,
                    includeDebtsInNetWorth: state.includeDebtsInNetWorth !== false,
                    customCategories: state.customCashflowCategories ?? [],
                    onAddCustomCategory: store.addCustomCashflowCategory,
                    onAddDebt: feedback.addDebt,
                    onUpdateDebt: feedback.updateDebt,
                    onPayDebt: feedback.payDebt,
                    onCloseDebtEarly: feedback.closeDebtEarly,
                    onDeleteDebt: feedback.deleteDebt,
                    onToggleIncludeInNetWorth: feedback.setIncludeDebtsInNetWorth,
                  }}
                />
              </div>
            ) : null}

            {activeTab === "araclar" ? (
              <ToolsTab
                state={state} displayCurrency={displayCurrency}
                isAndroidApp={isAndroidApp}
                onToggleCurrency={store.toggleCurrency}
                onResetToDemo={store.resetToDemo} onClearAll={store.clearAllData}
                onRestoreState={feedback.restoreState}
                onCommitBulkAssets={feedback.addBulkAssets} driveAutoSync={driveAutoSync}
              />
            ) : null}
          </>
        )}
      </main>

      <DashboardOverlays
        quickAddOpen={quickAddOpen} onCloseQuickAdd={() => setQuickAddOpen(false)}
        onSelectQuickAdd={handleSelectQuickAdd} quickAddTab={activeTab} activeSheet={overviewSheet} onCloseSheet={() => setOverviewSheet(null)}
        portfolios={portfolios} defaultPortfolioId={defaultPortfolioId}
        holdings={state.holdings} usdTryRate={state.usdTryRate}
        besContracts={state.besContracts ?? []} besActions={besActions}
        snapshots={state.netWorthSnapshots} quickEntries={state.quickEntries}
        lastUndo={store.lastUndo} onUndoDelete={store.undoLastDelete} onDismissUndo={store.dismissUndo}
        onSubmitTrade={feedback.recordTrade} onAddCashflow={feedback.addCashflow}
        onAddCashflowWithRecurringTemplate={feedback.addCashflowWithRecurringTemplate}
        onAddTermDeposit={feedback.addTermDeposit}
        onAddDebt={feedback.addDebt}
        onOpenDebtSheet={() => setOverviewSheet("debt")}
        customCategories={state.customCashflowCategories ?? []}
        onAddCustomCategory={store.addCustomCashflowCategory}
        onAddSnapshot={feedback.addNetWorthSnapshot}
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
