"use client";

import React from "react";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import { OfflineStatusBanner } from "@/components/pwa/OfflineStatusBanner";
import { useTheme } from "@/components/theme/ThemeProvider";
import type { ThemePreference } from "@/components/theme/themeTokens";
import { tr } from "@/content/tr";
import type { AppTab } from "./dashboardTab";
import type { DisplayCurrency } from "./portfolioStoreDefaults";

const LEFT_TAB_IDS = ["ozet", "portfoy"] as const;
const RIGHT_TAB_IDS = ["fire", "araclar"] as const;

/** Mobil alt menü: (+) sütunu 48px; dört etiket kalan genişliği paylaşır. */
const MOBILE_NAV_FIT_CSS = `
@media (max-width: 767px) {
  .kr-bottom-nav {
    grid-template-columns: minmax(0, 0.82fr) minmax(0, 1.12fr) 48px minmax(0, 1.55fr) minmax(0, 0.9fr);
    gap: 0.125rem;
    padding-left: max(0.2rem, env(safe-area-inset-left, 0px));
    padding-right: max(0.2rem, env(safe-area-inset-right, 0px));
  }
  .kr-bottom-nav .kr-nav-item {
    font-size: 10.5px;
    line-height: 1.15;
    padding-left: 0.125rem;
    padding-right: 0.125rem;
    overflow: visible;
    text-overflow: clip;
  }
}
@media (min-width: 640px) and (max-width: 767px) {
  .kr-bottom-nav .kr-nav-item {
    font-size: 0.75rem;
    line-height: 1rem;
  }
}
`;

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

const THEME_CYCLE: ReadonlyArray<{ id: ThemePreference; label: string }> = [
  { id: "dark", label: "Koyu" },
  { id: "light", label: "Açık" },
  { id: "system", label: "Sistem" },
];

function ThemeIcon({ preference }: { preference: ThemePreference }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "shrink-0",
  };
  if (preference === "light") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    );
  }
  if (preference === "system") {
    return (
      <svg {...common}>
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

function CompactThemeButton() {
  const { preference, setPreference } = useTheme();
  const currentIdx = THEME_CYCLE.findIndex((item) => item.id === preference);
  const current = THEME_CYCLE[currentIdx >= 0 ? currentIdx : 0] ?? THEME_CYCLE[0];
  const next = THEME_CYCLE[(currentIdx + 1) % THEME_CYCLE.length] ?? THEME_CYCLE[0];

  return (
    <button
      type="button"
      data-testid="theme-cycle-button"
      data-theme-preference={current.id}
      data-theme-choice={next.id}
      aria-label={`Tema: ${current.label}. Sonraki tema: ${next.label}`}
      onClick={() => setPreference(next.id)}
      className="kr-btn-secondary kr-touch-btn shrink-0 whitespace-nowrap px-2.5 text-xs font-semibold"
    >
      <ThemeIcon preference={current.id} />
      <span>{current.label}</span>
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
}

export function DashboardChrome({
  activeTab,
  onSelectTab,
  onOpenQuickAdd,
  onAddTrade,
  tradeEntryBlocked,
  displayCurrency,
  onToggleCurrency,
  syncBadge,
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
      <style>{MOBILE_NAV_FIT_CSS}</style>
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{tr.brand.name}</h1>
            <HowToUseLauncher />
          </div>
          <p className="text-xs text-slate-600">{tr.brand.tagline}</p>
        </div>

        <div className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto scrollbar-none sm:flex-wrap sm:gap-2">
          <div className="shrink-0">{syncBadge}</div>
          <CompactThemeButton />
          <button
            type="button"
            onClick={onToggleCurrency}
            data-testid="currency-toggle-button"
            className="kr-btn-secondary kr-touch-btn shrink-0 whitespace-nowrap px-2.5 text-xs font-semibold sm:text-sm"
          >
            {displayCurrency === "TRY" ? tr.nav.currencyToggleTry : tr.nav.currencyToggleUsd}
          </button>
          <PrivacyToggleButton className="kr-btn-secondary kr-touch-btn shrink-0 whitespace-nowrap px-2.5 text-xs font-semibold sm:text-sm" />
          <PwaInstallBar />
          <DesktopQuickAddButton
            blocked={tradeEntryBlocked}
            onOpenQuickAdd={handleOpenQuickAdd}
          />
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
