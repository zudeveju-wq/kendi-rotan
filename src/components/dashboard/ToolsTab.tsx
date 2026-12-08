"use client";

import React from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { BesSettings, StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { NotificationPreferencesCard } from "@/components/notifications/NotificationPreferencesCard";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import type { BesContract } from "@/core/finance";
import type { buildLiveDashboardInsights } from "./dashboardInsights";

export interface ToolsTabProps {
  state: StoredAppState;
  insights: ReturnType<typeof buildLiveDashboardInsights>;
  besSettings: BesSettings;
  isAndroidApp: boolean;
  onUpdateBesSettings: (next: Partial<BesSettings>) => void;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onVaultVersionChange: (nextVersion: number, vaultDeviceId?: string) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[]) => void;
}

export function ToolsTab({
  state,
  insights,
  besSettings,
  isAndroidApp,
  onUpdateBesSettings,
  onResetToDemo,
  onClearAll,
  onRestoreState,
  onVaultVersionChange,
  onCommitBulkAssets,
}: ToolsTabProps) {
  return (
    <div className="space-y-4">
      <TrMarketSummaryCard
        dividendSummary={insights.dividendSummary}
        besSummary={insights.besSummary}
        realReturn={insights.realReturn}
        ipoScenario={insights.ipoScenario}
        isLiveData={insights.isLiveData}
        besBreakdown={insights.besBreakdown}
        besContracts={(state.besContracts ?? []) as BesContract[]}
        besSettings={besSettings}
        onUpdateBesSettings={onUpdateBesSettings}
      />
      <TrCalculatorsPanel
        deviceId={state.deviceId}
        portfolios={state.portfolios}
        onCommitBulkAssets={onCommitBulkAssets}
      />
      <NotificationPreferencesCard isAndroidApp={isAndroidApp} />
      <PrivacyAndBackupSheet
        state={state}
        onResetToDemo={onResetToDemo}
        onClearAll={onClearAll}
        onRestoreState={onRestoreState}
        onVaultVersionChange={onVaultVersionChange}
      />
    </div>
  );
}
