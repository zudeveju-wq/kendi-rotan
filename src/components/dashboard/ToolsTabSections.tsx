"use client";

import React, { useEffect, useState } from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { DisplayCurrency, StoredAppState } from "./portfolioStoreDefaults";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import type { BulkCommitOptions, BulkCommitStatus } from "@/components/entry/csvCommitOutcome";
import { DataFlowTransparencyTable } from "@/components/help/DataFlowTransparencyTable";
import { FeedbackDrawer } from "@/components/help/FeedbackDrawer";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { NotificationPreferencesCard } from "@/components/notifications/NotificationPreferencesCard";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { tr } from "@/content/tr";
import { trLegal } from "@/content/trLegal";
import { buildMaskedDiagnosticSummary } from "@/core/observability/blackBox";
import { DRIVE_CLEAR_STORAGE_ERROR_MESSAGE } from "@/components/backup/driveClearHold";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { disconnectGoogleDrive } from "@/lib/backup/googleDriveAuth";
import { SupportFooter } from "./SupportFooter";

export function ToolsGroupHeader({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="border-b border-slate-100 pb-2.5">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      <p className="mt-0.5 text-xs text-slate-600">{desc}</p>
    </div>
  );
}

function ToolsAccordionSection({
  testId,
  title,
  desc,
  dataAndroid,
  children,
}: {
  testId: string;
  title: string;
  desc: string;
  dataAndroid?: string;
  children: React.ReactNode;
}) {
  return (
    <details
      data-testid={testId}
      data-android={dataAndroid}
      className="kr-card group p-3"
    >
      <summary
        aria-label={title}
        className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          <span className="block truncate text-xs text-slate-500">{desc}</span>
        </span>
        <span className="shrink-0 text-xs font-medium text-slate-500 transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">{children}</div>
    </details>
  );
}

export function ToolsAppearanceGroup({
  displayCurrency,
  onToggleCurrency,
  isAndroidApp,
}: {
  displayCurrency: DisplayCurrency;
  onToggleCurrency?: () => void;
  isAndroidApp: boolean;
}) {
  return (
    <section
      aria-label={tr.tools.groups.appearanceTitle}
      data-testid="tools-group-appearance"
      className="kr-card space-y-3 p-3"
    >
      <ToolsGroupHeader
        title={tr.tools.groups.appearanceTitle}
        desc={tr.tools.groups.appearanceDesc}
      />

      <div className="grid gap-2.5 sm:grid-cols-3">
        <div className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-2.5" data-testid="settings-theme-row">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.themeLabel}</p>
          <ThemeSwitcher />
        </div>
        <div className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-2.5">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.privacyLabel}</p>
          <PrivacyToggleButton className="kr-touch-btn w-full rounded-md border border-slate-300 kr-surface px-3 text-xs font-semibold text-slate-800" />
        </div>
        <div className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-2.5">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.currencyLabel}</p>
          {onToggleCurrency ? (
            <button
              type="button"
              onClick={onToggleCurrency}
              data-testid="tools-currency-toggle"
              className="kr-touch-btn w-full rounded-md border border-slate-300 kr-surface px-3 text-xs font-semibold text-slate-800"
            >
              {displayCurrency === "TRY" ? "TL (₺) — USD'ye Geç" : "USD ($) — TL'ye Geç"}
            </button>
          ) : (
            <p className="text-xs font-semibold text-slate-700">{displayCurrency}</p>
          )}
        </div>
      </div>

      <details className="group rounded-md border border-slate-200 kr-surface-subtle px-3 py-1">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
          <span>Bildirim Tercihleri &amp; Anonim İstatistikler</span>
          <span className="shrink-0 text-slate-500 transition-transform group-open:rotate-180">▾</span>
        </summary>
        <div className="pb-2 pt-1">
          <NotificationPreferencesCard isAndroidApp={isAndroidApp} />
        </div>
      </details>
    </section>
  );
}

export function ToolsGuideGroup() {
  return (
    <ToolsAccordionSection
      testId="tools-group-guide"
      title={tr.tools.groups.guideTitle}
      desc={tr.tools.groups.guideDesc}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-900">{tr.tools.appInfo.howToUseLabel}</p>
        <HowToUseLauncher />
      </div>
      <DataFlowTransparencyTable />
    </ToolsAccordionSection>
  );
}

function SettingsBlackBoxSummary() {
  const [text, setText] = useState(
    "Cihaz içi kr_blackbox_v1 özeti bu cihazda tutulur (en fazla 200 olay, kişisel veri içermez).",
  );

  useEffect(() => {
    setText(buildMaskedDiagnosticSummary(8));
  }, []);

  return (
    <pre
      data-testid="settings-blackbox-summary"
      className="kr-surface max-h-32 overflow-auto whitespace-pre-wrap rounded-md border border-slate-200 p-2.5 font-mono text-xs text-slate-700"
    >
      {text}
    </pre>
  );
}

export function ToolsAppSupportGroup({ isAndroidApp }: { isAndroidApp: boolean }) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <ToolsAccordionSection
      testId="tools-group-feedback"
      title={tr.tools.groups.feedbackTitle}
      desc={`${tr.tools.appInfo.versionLabel}: ${tr.tools.appInfo.versionValue}`}
      dataAndroid={isAndroidApp ? "true" : "false"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600">{tr.tools.groups.feedbackDesc}</p>
        <button
          type="button"
          data-testid="tools-feedback-open-btn"
          onClick={() => setFeedbackOpen(true)}
          className="min-h-[48px] rounded-md border border-slate-300 kr-surface px-3 text-xs font-semibold text-slate-800"
        >
          Sorun Bildir / Geri Bildirim
        </button>
      </div>
      <SettingsBlackBoxSummary />
      <FeedbackDrawer open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </ToolsAccordionSection>
  );
}

export function ToolsLegalGroup() {
  return (
    <section
      aria-label={tr.tools.groups.legalTitle}
      data-testid="tools-group-legal"
      className="kr-card space-y-3 p-3"
    >
      <ToolsGroupHeader title={tr.tools.groups.legalTitle} desc={tr.tools.groups.legalDesc} />
      <SupportFooter embedded />
    </section>
  );
}

export function ToolsDataImportGroup({
  state,
  onCommitBulkAssets,
  onClearAll,
}: {
  state: StoredAppState;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions) => BulkCommitStatus | unknown;
  onClearAll: () => boolean | void;
}) {
  const [clearError, setClearError] = useState<string | null>(null);
  return (
    <ToolsAccordionSection
      testId="tools-group-data"
      title={tr.tools.groups.dataTitle}
      desc={tr.tools.groups.dataDesc}
    >
      <SimpleCsvImportPanel
        deviceId={state.deviceId}
        portfolios={state.portfolios}
        existingHoldings={state.holdings}
        defaultUsdTryRate={state.usdTryRate}
        onCommitImportedTransactions={(_txs, items, options) => onCommitBulkAssets?.(items, options)}
      />
      <div className="space-y-2 border-t border-slate-100 pt-3">
        <p className="text-xs text-slate-600">{tr.tools.dataControls.resetHint}</p>
        <div className="flex flex-wrap gap-2">
          <InlineConfirmButton
            label={tr.tools.dataControls.clearAllBtn}
            confirmLabel={tr.tools.dataControls.clearAllConfirm}
            onConfirm={() => {
              setClearError(null);
              if (isVersionWriteBlocked()) {
                onClearAll();
                return;
              }
              const cleared = onClearAll();
              if (cleared === false) {
                setClearError(DRIVE_CLEAR_STORAGE_ERROR_MESSAGE);
                return;
              }
              lockDriveSessionPassphrase();
              void disconnectGoogleDrive().catch(() => undefined);
            }}
            testId="tools-clear-all-btn"
            confirmTestId="tools-clear-all-confirm"
          />
        </div>
        {clearError ? (
          <p role="alert" data-testid="tools-clear-all-error" className="text-xs font-medium text-rose-700">
            {clearError}
          </p>
        ) : null}
      </div>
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
    </ToolsAccordionSection>
  );
}
