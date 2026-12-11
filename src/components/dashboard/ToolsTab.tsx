"use client";

import React, { useEffect, useState } from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { BesSettings, DisplayCurrency, StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import type { DriveAutoSyncController } from "@/components/backup/useDriveAutoSync";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { PrivacyAndBackupSheet } from "@/components/privacy/PrivacyAndBackupSheet";
import { readSessionVaultKey } from "@/components/privacy/vaultRecoveryHelpers";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";
import type { buildLiveDashboardInsights } from "./dashboardInsights";
import {
  ToolsAppSupportGroup,
  ToolsAppearanceGroup,
  ToolsDataImportGroup,
  ToolsGroupHeader,
} from "./ToolsTabSections";

export interface ToolsTabProps {
  state: StoredAppState;
  insights?: ReturnType<typeof buildLiveDashboardInsights>;
  besSettings?: BesSettings;
  displayCurrency?: DisplayCurrency;
  isAndroidApp: boolean;
  legacyVaultOpenSignal?: number;
  onToggleCurrency?: () => void;
  onUpdateBesSettings?: (next: Partial<BesSettings>) => void;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onVaultVersionChange: (nextVersion: number, vaultDeviceId?: string) => void;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[]) => void;
  driveAutoSync?: DriveAutoSyncController;
}

export function ToolsTab({
  state,
  displayCurrency,
  isAndroidApp,
  legacyVaultOpenSignal = 0,
  onToggleCurrency,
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
    <div className="space-y-4" data-testid="tools-tab-root">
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

        <div
          aria-label="Gelişmiş — Eski Bulut Kasası (XXXX-XXXX Geçiş Köprüsü)"
          data-testid="legacy-vault-bridge-section"
          className="space-y-3 border-t border-slate-100 pt-3"
        >
          <button
            type="button"
            onClick={() => setLegacyVaultOpen((prev) => !prev)}
            aria-expanded={legacyVaultOpen}
            data-testid="legacy-vault-bridge-toggle"
            className="kr-touch-btn flex min-h-[48px] w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-left"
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
        </div>
      </section>

      <ToolsAppearanceGroup
        displayCurrency={displayCurrency ?? state.displayCurrency}
        onToggleCurrency={onToggleCurrency}
        isAndroidApp={isAndroidApp}
      />

      <section
        aria-label={tr.tools.groups.calculatorsTitle}
        data-testid="tools-group-calculators"
        className="kr-card space-y-4 p-4"
      >
        <ToolsGroupHeader
          title={tr.tools.groups.calculatorsTitle}
          desc={tr.tools.groups.calculatorsDesc}
        />
        <TrCalculatorsPanel
          deviceId={state.deviceId}
          portfolios={state.portfolios}
          holdings={state.holdings}
          usdTryRate={state.usdTryRate}
          onCommitBulkAssets={onCommitBulkAssets}
        />
        <p data-testid="calculators-legal-disclaimer" className="text-[11px] text-slate-500">
          {trLegal.shortDisclaimer}
        </p>
      </section>

      <ToolsDataImportGroup
        state={state}
        onCommitBulkAssets={onCommitBulkAssets}
        onResetToDemo={onResetToDemo}
        onClearAll={onClearAll}
      />

      <ToolsAppSupportGroup isAndroidApp={isAndroidApp} />
    </div>
  );
}
