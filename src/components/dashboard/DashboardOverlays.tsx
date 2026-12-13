"use client";

import React from "react";
import { QuickAssetAddSheet } from "@/components/entry/QuickAssetAddSheet";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import type { CustomCashflowCategory, CustomCategoryFlow } from "@/components/fire/customCashflowCategories";
import type { BesContractsActions } from "@/components/portfolio/besUiHelpers";
import { CreatePortfolioSheet } from "@/components/portfolio/CreatePortfolioSheet";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { UndoDeleteBanner } from "@/components/records/recordUi";
import { DebtFormSheet } from "@/components/debt/DebtFormSheet";
import { TermDepositFormSheet } from "@/components/term-deposit/TermDepositFormSheet";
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
import { QuickAddDrawer, type QuickAddOptionKind } from "./QuickAddDrawer";
import { getTodayIsoDate } from "./portfolioStoreDefaults";
import type {
  HoldingRecord,
  PortfolioTradeSubmitInput,
  QuickEntryEditPatch,
  QuickEntryRecord,
  SnapshotEditPatch,
  UndoEntry,
} from "./recordTypes";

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
  onAddTermDeposit?: (input: Omit<TermDepositInput, "id">) => void;
  onAddDebt?: (input: Omit<DebtInput, "id">) => void;
  onOpenDebtSheet?: () => void;
  onAddRecurringTemplate: (input: Omit<RecurringCashflowTemplateInput, "id">) => void;
  customCategories?: ReadonlyArray<CustomCashflowCategory>;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory;
  onAddSnapshot: (snapshot: NetWorthSnapshot) => { skipped: boolean };
  onUpdateSnapshot: (fingerprint: string, patch: SnapshotEditPatch) => void;
  onDeleteSnapshot: (fingerprint: string) => void;
  onAddQuickEntry: (kind: "CASH_ADD" | "ASSET_BUY", amount: string, portfolioId?: string) => void;
  onUpdateQuickEntry: (id: string, patch: QuickEntryEditPatch) => void;
  onDeleteQuickEntry: (id: string) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[]) => void;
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
  onAddTermDeposit,
  onAddDebt,
  onOpenDebtSheet,
  onAddRecurringTemplate,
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
  return (
    <>
      <UndoDeleteBanner undo={lastUndo} onUndo={onUndoDelete} onDismiss={onDismissUndo} />

      <QuickAddDrawer
        open={quickAddOpen}
        onClose={onCloseQuickAdd}
        onSelectOption={onSelectQuickAdd}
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
          onAddRecurringTemplate={onAddRecurringTemplate}
          onSwitchToDebt={onOpenDebtSheet}
        />
      ) : null}

      {activeSheet === "termDeposit" && onAddTermDeposit ? (
        <TermDepositFormSheet
          open
          editing={null}
          onClose={onCloseSheet}
          onSave={(input) => onAddTermDeposit(input)}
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
