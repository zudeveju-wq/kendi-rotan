"use client";

import React from "react";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import { OfflineStatusBanner } from "@/components/pwa/OfflineStatusBanner";
import { tr } from "@/content/tr";
import type { AppTab } from "./dashboardTab";
import type { DisplayCurrency } from "./portfolioStoreDefaults";

const LEFT_TAB_IDS = ["ozet", "portfoy"] as const;
const RIGHT_TAB_IDS = ["fire", "araclar"] as const;

function TabIcon({ tabId }: { tabId: AppTab }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "shrink-0",
  };
  if (tabId === "ozet") {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </svg>
    );
  }
  if (tabId === "portfoy") {
    return (
      <svg {...common}>
        <path d="M3 17l6-6 4 4 8-8" />
        <path d="M17 7h4v4" />
      </svg>
    );
  }
  if (tabId === "fire") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

interface QuickAddTriggerProps {
  blocked: boolean;
  onOpenQuickAdd: () => void;
}

function DesktopQuickAddButton({ blocked, onOpenQuickAdd }: QuickAddTriggerProps) {
  return (
    <button
      type="button"
      data-testid="desktop-quick-add-button"
      className="kr-btn-primary kr-persistent-add kr-desktop-quick-add"
      aria-label={blocked ? tr.quickAdd.lockedAria : tr.quickAdd.desktopBtnAria}
      title={blocked ? tr.quickAdd.lockedHint : tr.quickAdd.drawerSubtitle}
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (blocked) return;
        onOpenQuickAdd();
      }}
    >
      {tr.quickAdd.desktopBtnLabel}
    </button>
  );
}

function MobileQuickAddButton({ blocked, onOpenQuickAdd }: QuickAddTriggerProps) {
  return (
    <button
      type="button"
      data-testid="mobile-quick-add-button"
      className="kr-persistent-add kr-mobile-quick-add"
      aria-label={blocked ? tr.quickAdd.lockedAria : tr.quickAdd.mobileBtnAria}
      title={blocked ? tr.quickAdd.lockedHint : tr.quickAdd.drawerTitle}
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (blocked) return;
        onOpenQuickAdd();
      }}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  );
}

export interface DashboardChromeProps {
  activeTab: AppTab;
  onSelectTab: (tabId: AppTab) => void;
  onOpenQuickAdd?: () => void;
  onAddTrade?: () => void;
  tradeEntryBlocked: boolean;
  displayCurrency: DisplayCurrency;
  onToggleCurrency: () => void;
  syncBadge: React.ReactNode;
  marketBadge?: React.ReactNode;
}

export function DashboardChrome({
  activeTab,
  onSelectTab,
  onOpenQuickAdd,
  onAddTrade,
  tradeEntryBlocked,
  syncBadge,
  marketBadge,
}: DashboardChromeProps) {
  const handleOpenQuickAdd = onOpenQuickAdd ?? onAddTrade ?? (() => {});
  const renderTabButton = (tabId: AppTab) => (
    <button
      key={tabId}
      type="button"
      data-active={activeTab === tabId}
      aria-current={activeTab === tabId ? "page" : undefined}
      onClick={() => onSelectTab(tabId)}
      className="kr-nav-item text-[10.5px] px-0.5 leading-tight sm:text-xs"
    >
      <TabIcon tabId={tabId} />
      <span className="max-w-full whitespace-nowrap leading-tight">{tr.nav.tabs[tabId].label}</span>
    </button>
  );

  return (
    <>
      <header className="flex h-12 min-h-12 items-center justify-between gap-1.5 overflow-hidden border-b border-slate-200">
        <div className="flex shrink-0 items-center gap-1">
          <h1 className="whitespace-nowrap text-base font-bold text-slate-900">{tr.brand.name}</h1>
          <HowToUseLauncher />
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          {marketBadge ? <div className="min-w-0">{marketBadge}</div> : null}
          <div className="shrink-0">{syncBadge}</div>
          <PrivacyToggleButton className="kr-btn-secondary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 text-xs font-semibold" />
          <PwaInstallBar />
          <DesktopQuickAddButton blocked={tradeEntryBlocked} onOpenQuickAdd={handleOpenQuickAdd} />
        </div>
      </header>

      <OfflineStatusBanner />

      <nav aria-label={tr.nav.ariaLabel} className="kr-bottom-nav">
        {LEFT_TAB_IDS.map(renderTabButton)}
        <MobileQuickAddButton
          blocked={tradeEntryBlocked}
          onOpenQuickAdd={handleOpenQuickAdd}
        />
        {RIGHT_TAB_IDS.map(renderTabButton)}
      </nav>
    </>
  );
}
