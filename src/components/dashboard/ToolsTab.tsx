"use client";

import React from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { BesSettings, DisplayCurrency, StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { tr } from "@/content/tr";
import type { buildLiveDashboardInsights } from "./dashboardInsights";
import { VoluntarySupportCard } from "./VoluntarySupportCard";
import {
  ToolsAppSupportGroup,
  ToolsAppearanceGroup,
  ToolsDataImportGroup,
  ToolsGroupHeader,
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
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[]) => void;
  driveAutoSync?: DriveAutoSyncController;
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
}: ToolsTabProps) {
  return (
    <div className="space-y-4" data-testid="tools-tab-root">
      <VoluntarySupportCard isAndroidApp={isAndroidApp} />

      <section
        aria-label={tr.tools.groups.backupTitle}
        data-testid="tools-group-backup"
        className="kr-card space-y-4 p-4"
      >
        <ToolsGroupHeader title={tr.tools.groups.backupTitle} desc={tr.tools.groups.backupDesc} />
        <DriveAndFileBackupCard
          state={state}
          onRestoreState={onRestoreState}
          driveAutoSync={driveAutoSync}
        />
      </section>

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
