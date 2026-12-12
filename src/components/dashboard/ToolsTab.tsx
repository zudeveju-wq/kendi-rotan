"use client";

import React from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { BesSettings, DisplayCurrency, StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { TermDepositSection } from "@/components/term-deposit/TermDepositSection";
import type { RenewTermDepositPayload } from "./termDepositWrites";
import type { TermDepositInput } from "@/core/finance";
import { tr } from "@/content/tr";
import type { buildLiveDashboardInsights } from "./dashboardInsights";
import { VoluntarySupportCard } from "./VoluntarySupportCard";
import {
  ToolsAppSupportGroup,
  ToolsAppearanceGroup,
  ToolsDataImportGroup,
  ToolsGuideGroup,
  ToolsLegalGroup,
} from "./ToolsTabSections";

export interface ToolsTabProps {
  state: StoredAppState;
  insights?: ReturnType<typeof buildLiveDashboardInsights>;
  besSettings?: BesSettings;
  displayCurrency?: DisplayCurrency;
  isAndroidApp: boolean;
  onToggleCurrency?: () => void;
  onUpdateBesSettings?: (next: Partial<BesSettings>) => void;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => boolean | void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[]) => void;
  driveAutoSync?: DriveAutoSyncController;
  eurTryRate?: string | null;
  onAddTermDeposit?: (input: Omit<TermDepositInput, "id">) => void;
  onUpdateTermDeposit?: (id: string, patch: Partial<Omit<TermDepositInput, "id">>) => void;
  onCloseTermDeposit?: (id: string) => void;
  onDeleteTermDeposit?: (id: string) => void;
  onRenewTermDeposit?: (id: string, payload: RenewTermDepositPayload) => void;
}

export function ToolsTab({
  state,
  displayCurrency,
  isAndroidApp,
  onToggleCurrency,
  onResetToDemo,
  onClearAll,
  onRestoreState,
  onCommitBulkAssets,
  driveAutoSync,
  eurTryRate,
  onAddTermDeposit,
  onUpdateTermDeposit,
  onCloseTermDeposit,
  onDeleteTermDeposit,
  onRenewTermDeposit,
}: ToolsTabProps) {
  return (
    <div className="space-y-3" data-testid="tools-tab-root">
      <VoluntarySupportCard isAndroidApp={isAndroidApp} />

      {onAddTermDeposit && onUpdateTermDeposit && onCloseTermDeposit && onDeleteTermDeposit && onRenewTermDeposit ? (
        <details
          data-testid="tools-group-term-deposit"
          open={(state.termDeposits?.length ?? 0) > 0}
          className="kr-card group p-3"
        >
          <summary
            aria-label="Vadeli Mevduat"
            className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900">Vadeli Mevduat</span>
              <span className="block truncate text-xs text-slate-500">
                Basit faiz, stopaj ve vade yenileme (temdit) takibi
              </span>
            </span>
            <span className="shrink-0 text-xs font-medium text-slate-500 transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <div className="mt-3 border-t border-slate-100 pt-3">
            <TermDepositSection
              deposits={state.termDeposits ?? []}
              usdTryRate={state.usdTryRate}
              eurTryRate={eurTryRate}
              onAdd={onAddTermDeposit}
              onUpdate={onUpdateTermDeposit}
              onClose={onCloseTermDeposit}
              onDelete={onDeleteTermDeposit}
              onRenew={onRenewTermDeposit}
            />
          </div>
        </details>
      ) : null}

      <details
        data-testid="tools-group-backup"
        className="kr-card group p-3"
      >
        <summary
          aria-label={tr.tools.groups.backupTitle}
          className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-900">
              {tr.tools.groups.backupTitle}
            </span>
            <span className="block truncate text-xs text-slate-500">
              {tr.tools.groups.backupDesc}
            </span>
          </span>
          <span className="shrink-0 text-xs font-medium text-slate-500 transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="mt-3 border-t border-slate-100 pt-3">
          <DriveAndFileBackupCard
            state={state}
            onRestoreState={onRestoreState}
            driveAutoSync={driveAutoSync}
          />
        </div>
      </details>

      <ToolsAppearanceGroup
        displayCurrency={displayCurrency ?? state.displayCurrency}
        onToggleCurrency={onToggleCurrency}
        isAndroidApp={isAndroidApp}
      />
      <ToolsGuideGroup />
      <ToolsAppSupportGroup isAndroidApp={isAndroidApp} />
      <ToolsLegalGroup />
      <ToolsDataImportGroup
        state={state}
        onCommitBulkAssets={onCommitBulkAssets}
        onResetToDemo={onResetToDemo}
        onClearAll={onClearAll}
      />
    </div>
  );
}
