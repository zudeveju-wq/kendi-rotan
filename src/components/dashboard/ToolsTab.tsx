"use client";

import React from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { BesSettings, StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { NotificationPreferencesCard } from "@/components/notifications/NotificationPreferencesCard";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { tr } from "@/content/tr";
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
      <section
        aria-label={tr.transparency.ariaLabel}
        data-testid="data-transparency-box"
        className="kr-card space-y-2.5 p-4"
      >
        <h2 className="text-base font-semibold text-slate-900">{tr.transparency.title}</h2>
        <ul className="space-y-2 text-xs text-slate-600">
          {tr.transparency.items.map((item) => (
            <li
              key={item.id}
              data-testid="transparency-item"
              className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2"
            >
              <strong className="font-semibold text-slate-900">{item.lead}</strong> {item.body}
            </li>
          ))}
        </ul>
      </section>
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
