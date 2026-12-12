"use client";

import React, { useState } from "react";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { DisplayCurrency, StoredAppState } from "./portfolioStoreDefaults";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { FeedbackDrawer } from "@/components/help/FeedbackDrawer";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { NotificationPreferencesCard } from "@/components/notifications/NotificationPreferencesCard";
import { PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { tr } from "@/content/tr";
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
        <div className="rounded-md border border-slate-200 kr-surface-subtle p-3 space-y-2" data-testid="settings-theme-row">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.themeLabel}</p>
          <ThemeSwitcher />
        </div>

        <div className="rounded-md border border-slate-200 kr-surface-subtle p-3 space-y-2">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.privacyLabel}</p>
          <PrivacyToggleButton className="kr-touch-btn w-full rounded-md border border-slate-300 kr-surface px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100" />
        </div>

        <div className="rounded-md border border-slate-200 kr-surface-subtle p-3 space-y-2">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.appearance.currencyLabel}</p>
          {onToggleCurrency ? (
            <button
              type="button"
              onClick={onToggleCurrency}
              data-testid="tools-currency-toggle"
              className="kr-touch-btn w-full rounded-md border border-slate-300 kr-surface px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {displayCurrency === "TRY" ? "TL (₺) — USD'ye Geç" : "USD ($) — TL'ye Geç"}
            </button>
          ) : (
            <p className="text-xs font-semibold text-slate-700">{displayCurrency}</p>
          )}
        </div>
      </div>

      <NotificationPreferencesCard isAndroidApp={isAndroidApp} />

      <div
        aria-label={tr.transparency.ariaLabel}
        data-testid="data-transparency-box"
        className="space-y-2 rounded-md border border-slate-200 kr-surface-subtle p-3"
      >
        <h3 className="text-sm font-semibold text-slate-900">{tr.transparency.title}</h3>
        <ul className="space-y-2 text-xs text-slate-600">
          {tr.transparency.items.map((item) => (
            <li
              key={item.id}
              data-testid="transparency-item"
              className="rounded-md border border-slate-200 kr-surface px-3 py-2"
            >
              <strong className="font-semibold text-slate-900">{item.lead}</strong> {item.body}
            </li>
          ))}
        </ul>
      </div>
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
    </section>
  );
}

export function ToolsAppSupportGroup({ isAndroidApp }: { isAndroidApp: boolean }) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <section
      aria-label={tr.tools.groups.appTitle}
      data-testid="tools-group-app"
      className="kr-card space-y-4 p-4"
    >
      <ToolsGroupHeader title={tr.tools.groups.appTitle} desc={tr.tools.groups.appDesc} />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 kr-surface-subtle p-3">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-slate-900">{tr.tools.appInfo.howToUseLabel}</p>
          <p className="text-xs text-slate-600">
            {tr.tools.appInfo.versionLabel}: {tr.tools.appInfo.versionValue}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="tools-feedback-open-btn"
            onClick={() => setFeedbackOpen(true)}
            className="min-h-[48px] rounded-md border border-slate-300 kr-surface px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            Sorun Bildir / Geri Bildirim
          </button>
          <HowToUseLauncher />
        </div>
      </div>

      <FeedbackDrawer open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />

      <SupportFooter hideSupport={isAndroidApp} />
    </section>
  );
}
