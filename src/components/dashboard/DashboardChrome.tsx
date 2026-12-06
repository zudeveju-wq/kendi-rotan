"use client";

import React from "react";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import { ThemeSwitcher } from "@/components/theme/ThemeProvider";
import { tr } from "@/content/tr";
import type { AppTab } from "./dashboardTab";
import type { DisplayCurrency } from "./portfolioStoreDefaults";

const TAB_IDS = ["ozet", "portfoy", "fire", "araclar"] as const;

interface AddTradeButtonProps {
  testId: string;
  className: string;
  blocked: boolean;
  onAddTrade: () => void;
}

function AddTradeButton({ testId, className, blocked, onAddTrade }: AddTradeButtonProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      className={className}
      aria-label={blocked ? tr.nav.addTradeLockedAria : tr.nav.addTradeAria}
      title={blocked ? tr.nav.addTradeLockedHint : tr.nav.addTradeHint}
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (blocked) return;
        onAddTrade();
      }}
    >
      {tr.nav.addTradeLabel}
    </button>
  );
}

export interface DashboardChromeProps {
  activeTab: AppTab;
  onSelectTab: (tabId: AppTab) => void;
  onAddTrade: () => void;
  tradeEntryBlocked: boolean;
  displayCurrency: DisplayCurrency;
  onToggleCurrency: () => void;
  syncBadge: React.ReactNode;
}

export function DashboardChrome({
  activeTab,
  onSelectTab,
  onAddTrade,
  tradeEntryBlocked,
  displayCurrency,
  onToggleCurrency,
  syncBadge,
}: DashboardChromeProps) {
  return (
    <>
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{tr.brand.name}</h1>
            <span className="kr-badge-emerald">{tr.brand.badge}</span>
            <HowToUseLauncher />
          </div>
          <p className="text-xs text-slate-600">{tr.brand.tagline}</p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <AddTradeButton
            testId="persistent-add-trade-header"
            className="kr-btn-primary kr-persistent-add kr-persistent-add-header"
            blocked={tradeEntryBlocked}
            onAddTrade={onAddTrade}
          />
          {syncBadge}
          <ThemeSwitcher />
          <button
            type="button"
            onClick={onToggleCurrency}
            data-testid="currency-toggle-button"
            className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
          >
            {displayCurrency === "TRY" ? tr.nav.currencyToggleTry : tr.nav.currencyToggleUsd}
          </button>
          <PrivacyToggleButton />
          <PwaInstallBar />
        </div>
      </header>

      <nav aria-label={tr.nav.ariaLabel} className="kr-bottom-nav">
        <AddTradeButton
          testId="persistent-add-trade-dock"
          className="kr-btn-primary kr-persistent-add kr-persistent-add-dock"
          blocked={tradeEntryBlocked}
          onAddTrade={onAddTrade}
        />
        {TAB_IDS.map((tabId) => (
          <button
            key={tabId}
            type="button"
            data-active={activeTab === tabId}
            aria-current={activeTab === tabId ? "page" : undefined}
            onClick={() => onSelectTab(tabId)}
            className="kr-nav-item"
          >
            <span className="truncate max-w-full">{tr.nav.tabs[tabId].label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
