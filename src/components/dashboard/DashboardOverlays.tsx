"use client";

import React from "react";
import { QuickAssetAddSheet } from "@/components/entry/QuickAssetAddSheet";
import type { BulkCommitOptions, BulkCommitStatus } from "@/components/entry/csvCommitOutcome";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import type { BesContractsActions } from "@/components/portfolio/besUiHelpers";
import { CreatePortfolioSheet } from "@/components/portfolio/CreatePortfolioSheet";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { UndoDeleteBanner } from "@/components/records/recordUi";
import { DebtFormSheet } from "@/components/debt/DebtFormSheet";
import { TermDepositFormSheet } from "@/components/term-deposit/TermDepositFormSheet";
import { SheetModeTabs, type SheetModeTab } from "@/components/ui/SheetModeTabs";
import type {
  BesContract,
  CashflowEntryInput,
  CustomPortfolio,
  DebtInput,
  NetWorthSnapshot,
  PortfolioType,
  RecurringCashflowTemplateInput,
  TermDepositInput,
} from "@/core/finance";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import { DemoStartConfirmDialog } from "./DemoStartConfirmDialog";
import { QuickAddDrawer, type QuickAddActiveTab, type QuickAddOptionKind } from "./QuickAddDrawer";
import { getTodayIsoDate } from "./portfolioStoreDefaults";
import type {
  HoldingRecord,
  PortfolioTradeSubmitInput,
  QuickEntryEditPatch,
  QuickEntryRecord,
  SnapshotEditPatch,
  UndoEntry,
} from "./recordTypes";

const INVESTMENT_TABS: readonly SheetModeTab[] = [
  { id: "trade", label: "İşlem / BES", testId: "sheet-mode-trade" },
  { id: "termDeposit", label: "Vadeli Mevduat", testId: "sheet-mode-term-deposit" },
];

const BUDGET_TABS: readonly SheetModeTab[] = [
  { id: "cashflow", label: "Gelir / Gider", testId: "sheet-mode-cashflow" },
  { id: "debt", label: "Borç / Taksit", testId: "cashflow-switch-to-debt-btn" },
];

function intentTabs(
  ariaLabel: string,
  tabs: readonly SheetModeTab[],
  value: string,
  onPick: (id: string) => void,
) {
  return (
    <SheetModeTabs
      ariaLabel={ariaLabel}
      tabs={tabs}
      value={value}
      onChange={(id) => {
        if (id !== value) onPick(id);
      }}
    />
  );
}

export type ActiveOverlaySheet =
  | "quick_asset"
  | "trade"
  | "trade_bulk"
  | "trade_bes"
  | "cashflow"
  | "cashflow_income"
  | "termDeposit"
  | "debt"
  | "new_portfolio"
  | null;

export interface DashboardOverlaysProps {
  quickAddOpen: boolean;
  onCloseQuickAdd: () => void;
  onSelectQuickAdd: (option: QuickAddOptionKind) => void;
  quickAddTab?: QuickAddActiveTab;
  activeSheet: ActiveOverlaySheet;
  onCloseSheet: () => void;
  portfolios: readonly CustomPortfolio[];
  defaultPortfolioId: string;
  holdings: HoldingRecord[];
  usdTryRate: string;
  besContracts: readonly BesContract[];
  besActions: Pick<BesContractsActions, "addBesContract" | "addExtraBesContribution">;
  snapshots: NetWorthSnapshot[];
  quickEntries?: QuickEntryRecord[];
  lastUndo: UndoEntry | null;
  onUndoDelete: () => void;
  onDismissUndo: () => void;
  onSubmitTrade: (input: PortfolioTradeSubmitInput) => void;
  onAddCashflow: (input: Omit<CashflowEntryInput, "id">) => void;
  onAddCashflowWithRecurringTemplate?: (
    cashflow: Omit<CashflowEntryInput, "id">,
    template: Omit<RecurringCashflowTemplateInput, "id">,
  ) => void;
  onAddTermDeposit?: (input: Omit<TermDepositInput, "id">) => void;
  onAddDebt?: (input: Omit<DebtInput, "id">) => void;
  onOpenDebtSheet?: () => void;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
  onAddSnapshot: (snapshot: NetWorthSnapshot) => { skipped: boolean };
  onUpdateSnapshot: (fingerprint: string, patch: SnapshotEditPatch) => void;
  onDeleteSnapshot: (fingerprint: string) => void;
  onAddQuickEntry: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => void;
  onUpdateQuickEntry: (id: string, patch: QuickEntryEditPatch) => void;
  onDeleteQuickEntry: (id: string) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions) => BulkCommitStatus | unknown;
  onCreatePortfolio?: (name: string, portfolioType?: PortfolioType) => CustomPortfolio | void;
  onCreatedPortfolio?: (portfolio: CustomPortfolio) => void;
  demoConfirmOpen?: boolean;
  onConfirmDemoCleanStart?: () => void;
  onConfirmDemoKeep?: () => void;
  onCancelDemoConfirm?: () => void;
}

export function DashboardOverlays({
  quickAddOpen,
  onCloseQuickAdd,
  onSelectQuickAdd,
  quickAddTab,
  activeSheet,
  onCloseSheet,
  portfolios,
  defaultPortfolioId,
  holdings,
  usdTryRate,
  besContracts,
  besActions,
  snapshots,
  quickEntries,
  lastUndo,
  onUndoDelete,
  onDismissUndo,
  onSubmitTrade,
  onAddCashflow,
  onAddCashflowWithRecurringTemplate,
  onAddTermDeposit,
  onAddDebt,
  onOpenDebtSheet,
  customCategories = [],
  onAddCustomCategory,
  onAddSnapshot,
  onUpdateSnapshot,
  onDeleteSnapshot,
  onAddQuickEntry,
  onUpdateQuickEntry,
  onDeleteQuickEntry,
  onCommitBulkAssets,
  onCreatePortfolio,
  onCreatedPortfolio,
  demoConfirmOpen = false,
  onConfirmDemoCleanStart,
  onConfirmDemoKeep,
  onCancelDemoConfirm,
}: DashboardOverlaysProps) {
  const pickIntent = (id: string) => {
    if (id === "debt") {
      onOpenDebtSheet?.();
      return;
    }
    if (id === "trade" || id === "cashflow" || id === "termDeposit" || id === "new_portfolio") {
      onSelectQuickAdd(id);
    }
  };

  return (
    <>
      <UndoDeleteBanner undo={lastUndo} onUndo={onUndoDelete} onDismiss={onDismissUndo} />

      <QuickAddDrawer
        open={quickAddOpen}
        onClose={onCloseQuickAdd}
        onSelectOption={onSelectQuickAdd}
        activeTab={quickAddTab}
      />

      {activeSheet === "quick_asset" ? (
        <QuickAssetAddSheet
          portfolios={portfolios}
          holdings={holdings}
          usdTryRate={usdTryRate}
          defaultPortfolioId={defaultPortfolioId}
          snapshots={snapshots}
          quickEntries={quickEntries}
          onClose={onCloseSheet}
          onAddSnapshot={onAddSnapshot}
          onUpdateSnapshot={onUpdateSnapshot}
          onDeleteSnapshot={onDeleteSnapshot}
          onAddQuickEntry={onAddQuickEntry}
          onUpdateQuickEntry={onUpdateQuickEntry}
          onDeleteQuickEntry={onDeleteQuickEntry}
          onCommitBulkAssets={onCommitBulkAssets}
        />
      ) : null}

      {activeSheet === "trade" || activeSheet === "trade_bulk" || activeSheet === "trade_bes" ? (
        <TradeEntrySheet
          holdings={holdings}
          usdTryRate={usdTryRate}
          initialSheetMode={
            activeSheet === "trade_bulk"
              ? "bulk"
              : activeSheet === "trade_bes"
                ? "bes"
                : "single"
          }
          besContracts={besContracts}
          besActions={besActions}
          portfolios={portfolios}
          defaultPortfolioId={defaultPortfolioId}
          onClose={onCloseSheet}
          onSubmitTrade={onSubmitTrade}
          onCommitBulkAssets={onCommitBulkAssets}
          modeSwitch={intentTabs("Yatırım ekleme türü", INVESTMENT_TABS, "trade", pickIntent)}
        />
      ) : null}

      {activeSheet === "cashflow" || activeSheet === "cashflow_income" ? (
        <CashflowAddSheet
          defaultDate={getTodayIsoDate()}
          initialFlowType={activeSheet === "cashflow_income" ? "INCOME" : "VARIABLE_EXPENSE"}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onClose={onCloseSheet}
          onAddCashflow={onAddCashflow}
          onAddCashflowWithRecurringTemplate={onAddCashflowWithRecurringTemplate}
          modeSwitch={intentTabs("Bütçe ekleme türü", BUDGET_TABS, "cashflow", pickIntent)}
        />
      ) : null}

      {activeSheet === "termDeposit" && onAddTermDeposit ? (
        <TermDepositFormSheet
          open
          editing={null}
          onClose={onCloseSheet}
          onSave={(input) => onAddTermDeposit(input)}
          modeSwitch={intentTabs("Yatırım ekleme türü", INVESTMENT_TABS, "termDeposit", pickIntent)}
        />
      ) : null}

      {activeSheet === "debt" && onAddDebt ? (
        <DebtFormSheet
          open
          editing={null}
          customCategories={customCategories}
          onAddCustomCategory={onAddCustomCategory}
          onClose={onCloseSheet}
          onSave={(input) => onAddDebt(input)}
          modeSwitch={intentTabs("Bütçe ekleme türü", BUDGET_TABS, "debt", pickIntent)}
        />
      ) : null}

      {activeSheet === "new_portfolio" && onCreatePortfolio ? (
        <CreatePortfolioSheet
          onClose={onCloseSheet}
          onCreatePortfolio={onCreatePortfolio}
          onCreated={onCreatedPortfolio}
        />
      ) : null}

      <DemoStartConfirmDialog
        open={demoConfirmOpen}
        onConfirmCleanStart={() => onConfirmDemoCleanStart?.()}
        onConfirmKeepDemo={() => onConfirmDemoKeep?.()}
        onCancel={() => onCancelDemoConfirm?.()}
      />
    </>
  );
}
