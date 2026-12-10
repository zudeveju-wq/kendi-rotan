"use client";

import React, { useEffect, useState } from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { BesSettings, StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { NotificationPreferencesCard } from "@/components/notifications/NotificationPreferencesCard";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { readSessionVaultKey } from "@/components/privacy/vaultRecoveryHelpers";
import { tr } from "@/content/tr";
import type { BesContract } from "@/core/finance";
import { SupportFooter } from "./SupportFooter";
import type { buildLiveDashboardInsights } from "./dashboardInsights";

export interface ToolsTabProps {
  state: StoredAppState;
  insights: ReturnType<typeof buildLiveDashboardInsights>;
  besSettings: BesSettings;
  isAndroidApp: boolean;
  legacyVaultOpenSignal?: number;
  onUpdateBesSettings: (next: Partial<BesSettings>) => void;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onVaultVersionChange: (nextVersion: number, vaultDeviceId?: string) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[]) => void;
  driveAutoSync?: DriveAutoSyncController;
}

export function ToolsTab({
  state,
  insights,
  besSettings,
  isAndroidApp,
  legacyVaultOpenSignal = 0,
  onUpdateBesSettings,
  onResetToDemo,
  onClearAll,
  onRestoreState,
  onVaultVersionChange,
  onCommitBulkAssets,
  driveAutoSync,
}: ToolsTabProps) {
  const syncedVaultId = state.syncedVaultDeviceId?.trim() ?? "";
  const [legacyVaultOpen, setLegacyVaultOpen] = useState<boolean>(
    () => Boolean(syncedVaultId) || legacyVaultOpenSignal > 0,
  );

  useEffect(() => {
    if (syncedVaultId || readSessionVaultKey().trim().length > 0) {
      setLegacyVaultOpen(true);
    }
  }, [syncedVaultId]);

  useEffect(() => {
    if (legacyVaultOpenSignal > 0) {
      setLegacyVaultOpen(true);
    }
  }, [legacyVaultOpenSignal]);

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

      <DriveAndFileBackupCard
        state={state}
        onRestoreState={onRestoreState}
        driveAutoSync={driveAutoSync}
      />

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
        holdings={state.holdings}
        usdTryRate={state.usdTryRate}
        onCommitBulkAssets={onCommitBulkAssets}
      />
      <NotificationPreferencesCard isAndroidApp={isAndroidApp} />

      <section
        aria-label="Gelişmiş — Eski Bulut Kasası (XXXX-XXXX Geçiş Köprüsü)"
        data-testid="legacy-vault-bridge-section"
        className="kr-card p-4 space-y-3"
      >
        <button
          type="button"
          onClick={() => setLegacyVaultOpen((prev) => !prev)}
          aria-expanded={legacyVaultOpen}
          data-testid="legacy-vault-bridge-toggle"
          className="kr-touch-btn flex w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-left min-h-[48px]"
        >
          <span className="min-w-0 space-y-1">
            <span className="block text-sm font-semibold text-slate-900">
              Gelişmiş — Eski Bulut Kasası (XXXX-XXXX Geçiş Köprüsü)
            </span>
            <span className="block text-xs text-slate-600">
              Mevcut XXXX-XXXX bulut kasası kullanıcıları için şifreli senkron, kurtarma ve cihaz
              sıfırlama araçları.
            </span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-slate-700">
            {legacyVaultOpen ? "Gizle" : "Aç"}
          </span>
        </button>

        {driveAutoSync?.autoSyncEnabled ? (
          <p
            role="status"
            data-testid="legacy-vault-paused-by-drive-notice"
            className="kr-alert-info text-xs"
          >
            Google Drive otomatik yedekleme aktif olduğu için Eski Bulut Kasası otomatik senkronu
            çift bulut çakışmasını önlemek amacıyla duraklatıldı. Mevcut verileriniz silinmedi.
          </p>
        ) : null}

        {legacyVaultOpen ? (
          <PrivacyAndBackupSheet
            state={state}
            onResetToDemo={onResetToDemo}
            onClearAll={onClearAll}
            onRestoreState={onRestoreState}
            onVaultVersionChange={onVaultVersionChange}
          />
        ) : null}
      </section>

      <SupportFooter hideSupport />
    </div>
  );
}
