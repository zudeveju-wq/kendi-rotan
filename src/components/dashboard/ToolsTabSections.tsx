"use client";

import React, { useEffect, useState } from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { DisplayCurrency, StoredAppState } from "./portfolioStoreDefaults";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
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
import { disconnectGoogleDrive } from "@/lib/backup/googleDriveAuth";
import { SupportFooter } from "./SupportFooter";

export function ToolsGroupHeader({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="border-b border-slate-100 pb-2.5">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-0.5 text-xs text-slate-600">{desc}</p>
    </div>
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
      className="kr-card space-y-4 p-4"
    >
      <ToolsGroupHeader
        title={tr.tools.groups.appearanceTitle}
        desc={tr.tools.groups.appearanceDesc}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-3" data-testid="settings-theme-row">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.themeLabel}</p>
          <ThemeSwitcher />
        </div>
        <div className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-3">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.privacyLabel}</p>
          <PrivacyToggleButton className="kr-touch-btn w-full rounded-md border border-slate-300 kr-surface px-3 text-xs font-semibold text-slate-800" />
        </div>
        <div className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-3">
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

      <NotificationPreferencesCard isAndroidApp={isAndroidApp} />
    </section>
  );
}

export function ToolsGuideGroup() {
  return (
    <section
      aria-label={tr.tools.groups.guideTitle}
      data-testid="tools-group-guide"
      className="kr-card space-y-4 p-4"
    >
      <ToolsGroupHeader title={tr.tools.groups.guideTitle} desc={tr.tools.groups.guideDesc} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-900">{tr.tools.appInfo.howToUseLabel}</p>
        <HowToUseLauncher />
      </div>
      <DataFlowTransparencyTable />
    </section>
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
    <section
      aria-label={tr.tools.groups.feedbackTitle}
      data-testid="tools-group-feedback"
      data-android={isAndroidApp ? "true" : "false"}
      className="kr-card space-y-4 p-4"
    >
      <ToolsGroupHeader title={tr.tools.groups.feedbackTitle} desc={tr.tools.groups.feedbackDesc} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600">
          {tr.tools.appInfo.versionLabel}: {tr.tools.appInfo.versionValue}
        </p>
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
    </section>
  );
}

export function ToolsLegalGroup() {
  return (
    <section
      aria-label={tr.tools.groups.legalTitle}
      data-testid="tools-group-legal"
      className="kr-card space-y-4 p-4"
    >
      <ToolsGroupHeader title={tr.tools.groups.legalTitle} desc={tr.tools.groups.legalDesc} />
      <SupportFooter embedded />
    </section>
  );
}

export function ToolsDataImportGroup({
  state,
  onCommitBulkAssets,
  onResetToDemo,
  onClearAll,
}: {
  state: StoredAppState;
  onCommitBulkAssets?: (items: readonly BulkHoldingCommitInput[]) => void;
  onResetToDemo: () => void;
  onClearAll: () => void;
}) {
  return (
    <section
      aria-label={tr.tools.groups.dataTitle}
      data-testid="tools-group-data"
      className="kr-card space-y-4 p-4"
    >
      <ToolsGroupHeader title={tr.tools.groups.dataTitle} desc={tr.tools.groups.dataDesc} />
      <SimpleCsvImportPanel
        deviceId={state.deviceId}
        portfolios={state.portfolios}
        existingHoldings={state.holdings}
        defaultUsdTryRate={state.usdTryRate}
        onCommitImportedTransactions={(_txs, items) => onCommitBulkAssets?.(items)}
      />
      <div className="space-y-2 border-t border-slate-100 pt-3">
        <p className="text-xs text-slate-600">{tr.tools.dataControls.resetHint}</p>
        <div className="flex flex-wrap gap-2">
          <InlineConfirmButton
            label={tr.tools.dataControls.resetToDemoBtn}
            confirmLabel={tr.tools.dataControls.resetToDemoConfirm}
            onConfirm={onResetToDemo}
            testId="tools-reset-demo-btn"
            confirmTestId="tools-reset-demo-confirm"
            className="kr-btn-secondary kr-touch-btn text-xs"
          />
          <InlineConfirmButton
            label={tr.tools.dataControls.clearAllBtn}
            confirmLabel={tr.tools.dataControls.clearAllConfirm}
            onConfirm={() => {
              void disconnectGoogleDrive().catch(() => undefined);
              onClearAll();
            }}
            testId="tools-clear-all-btn"
            confirmTestId="tools-clear-all-confirm"
          />
        </div>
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
    </section>
  );
}
