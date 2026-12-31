"use client";

import React, { useMemo, useState } from "react";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { DashboardHydratingSkeleton } from "@/components/dashboard/DashboardHydratingSkeleton";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PortfolioPerformanceSection } from "@/components/portfolio/PortfolioPerformanceSection";
import { pickBesActions } from "@/components/portfolio/besUiHelpers";
import type { TermDepositActions } from "@/components/portfolio/termDepositAllocation";
import { DriveNewerBackupBanner } from "@/components/backup/DriveNewerBackupBanner";
import { useDriveAutoSync } from "@/components/backup/useDriveAutoSync";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { ActionToastProvider, useActionToast } from "@/components/ui/ActionToastProvider";
import {
  PORTFOLIO_FILTER_ALL,
  resolveFallbackPortfolioId,
  type ChartTimeframe,
  type PortfolioFilterId,
} from "@/core/finance";
import { DashboardChrome } from "./DashboardChrome";
import { DashboardSyncBadge } from "./DashboardSyncBadge";
import { hasManualBackupableRecords } from "@/components/backup/driveClearHold";
import {
  isBackupReminderBlockedByAlerts,
  useLocalBackupStatus,
} from "@/components/backup/useLocalBackupStatus";
import {
  DriveSyncAttentionBar,
  openBackupSettingsSection,
} from "./DriveSyncAttentionBar";
import { LocalBackupReminderBar } from "./LocalBackupReminderBar";
import { MarketRefreshBadge } from "./MarketRefreshBadge";
import { DashboardOverlays, type ActiveOverlaySheet } from "./DashboardOverlays";
import { LEGACY_DEMO_MIGRATION_TOAST } from "./demoDataMode";
import { EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE } from "./externalAdoptionSignal";
import { StorageProtectionBanner } from "./StorageProtectionBanner";
import { useVersionMonitor } from "@/components/pwa/useVersionMonitor";
import { useDeferredOnCurrentVersion } from "@/components/pwa/useDeferredOnCurrentVersion";
import { VersionUpdateBanner } from "@/components/pwa/VersionUpdateBanner";
import type { QuickAddOptionKind } from "./QuickAddDrawer";
import { useAndroidCashflowWidgetBridge } from "./androidCashflowBridge";
import { cleanSettingsUrlForTab, scrollWindowToTop, writeSavedTab, type AppTab } from "./dashboardTab";
import { useDashboardDerivedData } from "./useDashboardDerivedData";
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
  const store = usePortfolioStore({
    onDemoMigrated: () => showToast(LEGACY_DEMO_MIGRATION_TOAST, "info"),
    onUnadoptedWriteBlocked: () => showToast(EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, "info"),
  });
  const feedback = useDashboardFeedbackActions(store, showToast);
  const {
    state, hydrated, pricesReady, reconciledHoldings, cashflowModels,
    recurringTemplates, besSettings, fireInput, marketSyncInfo, portfolios,
  } = store;

  const defaultPortfolioId =
    activePortfolioId !== PORTFOLIO_FILTER_ALL && portfolios.some((p) => p.id === activePortfolioId)
      ? activePortfolioId
      : resolveFallbackPortfolioId(portfolios);

  const hasOpenOverlayUi = quickAddOpen || overviewSheet !== null;
  const driveAutoSync = useDriveAutoSync({
    state, hydrated, userMutationSeq: store.userMutationSeq,
    autoInstallmentMutationSeq: store.autoInstallmentMutationSeq,
    storageProtectionLocked: store.storageProtectionLocked,
    hasOpenUi: hasOpenOverlayUi,
    onRestoreState: feedback.restoreState,
  });

  const hasOpenDraftUi =
    hasOpenOverlayUi ||
    driveAutoSync.pendingRemotePreview !== null;
  const versionSignal = useVersionMonitor({
    hasOpenUi: hasOpenDraftUi,
    isBackupInFlight: driveAutoSync.isAutoSyncing || driveAutoSync.remoteActionBusy,
  });

  const openSyncPanel = () => openBackupSettingsSection(setActiveTab);
  const openTradeSheet = () => setOverviewSheet("trade");
  const openQuickAddDrawer = () => setQuickAddOpen(true);
  const handleSelectQuickAdd = (option: QuickAddOptionKind) => setOverviewSheet(option);

  useWidgetUrlNavigation({ initialTab, isVaultLocked: false, setActiveTab, setOverviewSheet, setQuickAddOpen });
  useMobileBackGuard({
    isAndroidApp,
    hasOpenOverlay: quickAddOpen || overviewSheet !== null,
    activeTab,
    onCloseTopOverlay: () => {
      if (quickAddOpen) return setQuickAddOpen(false);
      if (overviewSheet !== null) return setOverviewSheet(null);
      if (typeof document !== "undefined") {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      }
    },
    onGoOverview: () => selectTab("ozet"),
    showToast,
  });

  useDeferredOnCurrentVersion(hydrated, versionSignal.status, () => {
    store.syncDueBesContributions();
  });

  const besActions = useMemo(() => pickBesActions(store), [store]);
  const tdActions: TermDepositActions = useMemo(() => ({
    add: feedback.addTermDeposit, update: feedback.updateTermDeposit,
    close: feedback.closeTermDeposit, remove: feedback.deleteTermDeposit, renew: feedback.renewTermDeposit,
  }), [feedback]);

  const {
    displayCurrency, insights, vestedPortfolioTry, monthFlow, fireInputForMonth,
    fireGoalExplanation, allocation, dailyChanges, dailyPerformance, financialXRay, displayNetCashflow,
  } = useDashboardDerivedData(store);

  const { hasBackup, activeRecordCount } = useLocalBackupStatus(hydrated, state, driveAutoSync.syncMeta);
  const hasCompetingReminderAlert = isBackupReminderBlockedByAlerts({
    driveAutoSync,
    versionStatus: versionSignal.status,
    storageProtectionLocked: store.storageProtectionLocked,
  });

  useAndroidCashflowWidgetBridge({ hydrated, isVaultLocked: false, monthFlow, displayCurrency, usdTryRate: state.usdTryRate });

  return (
    <div className="kr-app-shell">
      <DashboardChrome
        activeTab={activeTab}
        onSelectTab={selectTab}
        onOpenQuickAdd={openQuickAddDrawer}
        tradeEntryBlocked={false}
        displayCurrency={displayCurrency}
        onToggleCurrency={store.toggleCurrency}
        onOpenSyncPanel={openSyncPanel}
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
            hasConflict={Boolean(driveAutoSync.syncMeta.hasRemoteConflict || (driveAutoSync.conflictBranches?.length ?? 0) > 0)}
            hasNewerRemote={Boolean(driveAutoSync.newerRemoteBackup || driveAutoSync.pendingContinuePrompt || driveAutoSync.pendingRemotePreview)}
            sessionNeedsRefresh={driveAutoSync.syncMeta.sessionNeedsRefresh}
            lastSyncErrorAt={driveAutoSync.syncMeta.lastSyncErrorAt}
            lastSuccessAt={driveAutoSync.syncMeta.lastAutoSyncAt}
            dirtyAt={driveAutoSync.syncMeta.dirtyAt}
            onClick={openSyncPanel}
          />
        }
      >
        <DriveSyncAttentionBar
          autoSyncEnabled={driveAutoSync.autoSyncEnabled}
          isAutoSyncing={driveAutoSync.isAutoSyncing}
          syncMeta={driveAutoSync.syncMeta}
          hasManualBackupRecords={hasManualBackupableRecords(state)}
          hasOpenContinuePrompt={Boolean(driveAutoSync.pendingContinuePrompt)}
          onOpenBackupSettings={openSyncPanel}
        />
        <DriveNewerBackupBanner currentState={state} driveAutoSync={driveAutoSync} />
        {versionSignal.status === "stale" ? (
          <VersionUpdateBanner hasOpenDraft={hasOpenDraftUi} />
        ) : null}
        {hydrated && store.storageProtectionLocked ? (
          <StorageProtectionBanner onOpenBackupSettings={openSyncPanel} />
        ) : null}
        <LocalBackupReminderBar
          hydrated={hydrated}
          pricesReady={pricesReady}
          recordCount={activeRecordCount}
          hasBackup={hasBackup}
          hasCompetingAlert={hasCompetingReminderAlert}
          onOpenBackupSettings={openSyncPanel}
        />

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
                eurTryRate={marketSyncInfo?.eurTryRate ?? undefined}
                displayNetCashflow={displayNetCashflow}
                savingsRatePct={monthFlow.savingsRatePct}
                savingsBreakdown={monthFlow}
                fireGoalExplanation={fireGoalExplanation}
                holdings={reconciledHoldings}
                allocation={allocation}
                onOpenPortfolioTab={() => selectTab("portfoy")}
                onOpenFireTab={() => selectTab("fire")}
                onOpenTradeSheet={openTradeSheet}
                onOpenCashflowSheet={() => setOverviewSheet("cashflow")}
                onOpenBackupSettings={openSyncPanel}
                hasCashflows={cashflowModels.length > 0 || recurringTemplates.length > 0}
                hasBackup={hasBackup}
                cashflows={cashflowModels}
                recurringTemplates={recurringTemplates}
                customCategories={state.customCashflowCategories ?? []}
                debts={state.debts ?? []}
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
                <PortfolioPerformanceSection
                  financialXRay={financialXRay}
                  besBreakdown={insights.besBreakdown}
                  displayCurrency={displayCurrency}
                  usdTryRate={state.usdTryRate}
                  currentPortfolioTry={vestedPortfolioTry}
                  portfolioTimeframe={portfolioTimeframe}
                  onPortfolioTimeframeChange={setPortfolioTimeframe}
                  holdings={reconciledHoldings}
                  allocation={allocation}
                  onOpenPortfolioTab={() => selectTab("portfoy")}
                  onOpenTradeSheet={openTradeSheet}
                  portfolios={portfolios}
                  activePortfolioId={activePortfolioId}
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
                  monthlyIncome={String(fireInputForMonth.monthlyIncome)}
                  withdrawalRate={fireInput.withdrawalRate !== undefined ? String(fireInput.withdrawalRate) : "0.04"}
                  cashflows={cashflowModels}
                  recurringTemplates={recurringTemplates}
                  customCategories={state.customCashflowCategories ?? []}
                  onAddCustomCategory={feedback.addCustomCashflowCategory}
                  onUpdateFireSettings={feedback.updateFireSettings}
                  onAddCashflow={feedback.addCashflow}
                  onAddCashflowWithRecurringTemplate={feedback.addCashflowWithRecurringTemplate}
                  onRemoveCashflow={feedback.removeCashflow}
                  onUpdateCashflow={feedback.updateCashflow}
                  onAddRecurringTemplate={feedback.addRecurringTemplate}
                  onReviseRecurringTemplate={feedback.reviseRecurringTemplate}
                  onToggleRecurringTemplate={feedback.toggleRecurringTemplate}
                  onRemoveRecurringTemplate={feedback.removeRecurringTemplate}
                  debtSectionProps={{
                    debts: state.debts ?? [],
                    usdTryRate: state.usdTryRate,
                    eurTryRate: marketSyncInfo?.eurTryRate ?? undefined,
                    includeDebtsInNetWorth: state.includeDebtsInNetWorth !== false,
                    customCategories: state.customCashflowCategories ?? [],
                    onAddCustomCategory: feedback.addCustomCashflowCategory,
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
                onClearAll={feedback.clearAllData}
                onRestoreState={feedback.restoreState}
                onCommitBulkAssets={feedback.addBulkAssets} driveAutoSync={driveAutoSync}
                storageProtectionLocked={store.storageProtectionLocked}
              />
            ) : null}
          </>
        )}
      </DashboardChrome>

      <DashboardOverlays
        quickAddOpen={quickAddOpen} onCloseQuickAdd={() => setQuickAddOpen(false)}
        onSelectQuickAdd={handleSelectQuickAdd} quickAddTab={activeTab} activeSheet={overviewSheet} onCloseSheet={() => setOverviewSheet(null)}
        portfolios={portfolios} defaultPortfolioId={defaultPortfolioId}
        holdings={state.holdings} usdTryRate={state.usdTryRate}
        besContracts={state.besContracts ?? []} besActions={besActions}
        snapshots={state.netWorthSnapshots} quickEntries={state.quickEntries}
        lastUndo={store.lastUndo} onUndoDelete={feedback.undoLastDelete} onDismissUndo={store.dismissUndo}
        onSubmitTrade={feedback.recordTrade} onAddCashflow={feedback.addCashflow}
        onAddCashflowWithRecurringTemplate={feedback.addCashflowWithRecurringTemplate}
        onAddTermDeposit={feedback.addTermDeposit}
        onAddDebt={feedback.addDebt}
        onOpenDebtSheet={() => setOverviewSheet("debt")}
        customCategories={state.customCashflowCategories ?? []}
        onAddCustomCategory={feedback.addCustomCashflowCategory}
        onAddSnapshot={feedback.addNetWorthSnapshot}
        onUpdateSnapshot={feedback.updateNetWorthSnapshot} onDeleteSnapshot={feedback.deleteNetWorthSnapshot}
        onAddQuickEntry={feedback.addQuickEntry} onUpdateQuickEntry={feedback.updateQuickEntry}
        onDeleteQuickEntry={feedback.deleteQuickEntry} onCommitBulkAssets={feedback.addBulkAssets}
        onCreatePortfolio={feedback.createPortfolio}
        onCreatedPortfolio={(created) => setActivePortfolioId(created.id)}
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
