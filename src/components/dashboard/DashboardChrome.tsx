"use client";

import React from "react";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import { useTheme } from "@/components/theme/ThemeProvider";
import type { ThemePreference } from "@/components/theme/themeTokens";
import { tr } from "@/content/tr";
import type { AppTab } from "./dashboardTab";
import type { DisplayCurrency } from "./portfolioStoreDefaults";

const TAB_IDS = ["ozet", "portfoy", "fire", "araclar"] as const;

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
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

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

        <div className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto scrollbar-none sm:flex-wrap sm:gap-2">
          <AddTradeButton
            testId="persistent-add-trade-header"
            className="kr-btn-primary kr-persistent-add kr-persistent-add-header"
            blocked={tradeEntryBlocked}
            onAddTrade={onAddTrade}
          />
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
            <TabIcon tabId={tabId} />
            <span className="truncate max-w-full">{tr.nav.tabs[tabId].label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
