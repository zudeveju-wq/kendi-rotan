"use client";

import React from "react";
import { HowToUseLauncher } from "@/components/help/HowToUseModal";
import { PrivacyToggleButton } from "@/components/privacy/PrivacyProvider";
import { PwaInstallBar } from "@/components/pwa/PwaInstallBar";
import { OfflineStatusBanner } from "@/components/pwa/OfflineStatusBanner";
import { tr } from "@/content/tr";
import { BrandCompassMark, CompassTabIcon } from "./BrandCompassMark";
import type { AppTab } from "./dashboardTab";
import type { DisplayCurrency } from "./portfolioStoreDefaults";

const LEFT_TAB_IDS = ["ozet", "portfoy"] as const;
const RIGHT_TAB_IDS = ["fire", "araclar"] as const;

function formatTodayHeaderTr(): string {
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      day: "numeric",
      month: "long",
      year: "numeric",
      weekday: "long",
    }).format(new Date());
  } catch {
    return "";
  }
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
  onOpenSyncPanel?: () => void;
  children?: React.ReactNode;
}

export function DashboardChrome({
  activeTab,
  onSelectTab,
  onOpenQuickAdd,
  onAddTrade,
  tradeEntryBlocked,
  syncBadge,
  marketBadge,
  onOpenSyncPanel,
  children,
}: DashboardChromeProps) {
  const handleOpenQuickAdd = onOpenQuickAdd ?? onAddTrade ?? (() => {});
  const todayLabel = formatTodayHeaderTr();

  const renderTabButton = (tabId: AppTab) => (
    <button
      key={tabId}
      type="button"
      data-active={activeTab === tabId}
      aria-current={activeTab === tabId ? "page" : undefined}
      onClick={() => onSelectTab(tabId)}
      className="kr-nav-item text-[10.5px] px-0.5 leading-tight sm:text-xs"
    >
      <CompassTabIcon tabId={tabId} />
      <span className="max-w-full whitespace-nowrap leading-tight">{tr.nav.tabs[tabId].label}</span>
    </button>
  );

  return (
    <>
      <aside className="kr-sidebar-shell" aria-label="Yan gezinme">
        <div className="kr-sidebar-art" aria-hidden="true" />
        <div className="kr-sidebar-inner">
          <div className="kr-sidebar-brand">
            <BrandCompassMark size={36} />
            <div className="min-w-0">
              <h1 className="kr-sidebar-brand-name">{tr.brand.name}</h1>
              <span className="kr-sidebar-brand-sub">Finansal pusula</span>
            </div>
          </div>

          <span className="kr-sidebar-heading" aria-hidden="true">
            Rota
          </span>
          <nav aria-label={tr.nav.ariaLabel} className="kr-bottom-nav">
            {LEFT_TAB_IDS.map(renderTabButton)}
            <MobileQuickAddButton
              blocked={tradeEntryBlocked}
              onOpenQuickAdd={handleOpenQuickAdd}
            />
            {RIGHT_TAB_IDS.map(renderTabButton)}
          </nav>

          <div className="kr-sidebar-bottom">
            {onOpenSyncPanel ? (
              <button
                type="button"
                data-testid="sidebar-backup-settings-button"
                onClick={onOpenSyncPanel}
                className="kr-sidebar-note kr-touch-target w-full justify-start rounded-xl border-0 bg-transparent text-left hover:bg-white/10"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className="shrink-0">
                  <rect x="5" y="11" width="14" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 1 1 8 0v4" />
                </svg>
                <span>Yedekleme ayarları</span>
              </button>
            ) : (
              <p className="kr-sidebar-note">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className="shrink-0">
                  <rect x="5" y="11" width="14" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 1 1 8 0v4" />
                </svg>
                <span>Yedekleme tercihleri Ayarlar&apos;da yönetilir.</span>
              </p>
            )}
          </div>
        </div>
      </aside>

      <div className="kr-shell-workspace">
        <header className="kr-topbar min-h-12">
          <div className="kr-topbar-brand">
            <BrandCompassMark size={28} />
            <h1 className="kr-topbar-brand-title">{tr.brand.name}</h1>
          </div>

          {todayLabel ? (
            <div className="kr-topbar-context" aria-label="Bugünün tarihi">
              <span className="kr-topbar-rule" aria-hidden="true" />
              <span>{todayLabel}</span>
            </div>
          ) : null}

          <div className="kr-topbar-actions">
            <HowToUseLauncher />
            {marketBadge ? <div className="min-w-0">{marketBadge}</div> : null}
            <div className="shrink-0">{syncBadge}</div>
            <PrivacyToggleButton className="kr-btn-secondary inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold" />
            <PwaInstallBar />
            <DesktopQuickAddButton blocked={tradeEntryBlocked} onOpenQuickAdd={handleOpenQuickAdd} />
          </div>
        </header>

        <OfflineStatusBanner />

        {children ? <main className="kr-shell-main space-y-4">{children}</main> : null}
      </div>
    </>
  );
}
