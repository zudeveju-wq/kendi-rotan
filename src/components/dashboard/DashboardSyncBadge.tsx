"use client";

import React from "react";

export interface DashboardSyncBadgeProps {
  autoSyncEnabled: boolean;
  isAutoSyncing: boolean;
  e2eeSyncPaused?: boolean;
  hasConflict?: boolean;
  hasNewerRemote?: boolean;
  sessionNeedsRefresh?: boolean;
  lastSyncErrorAt?: string | null;
  lastSuccessAt?: string | null;
  dirtyAt: string | number | null;
  onClick: () => void;
}

export type SyncBadgeTone = "positive" | "warning" | "negative" | "neutral";
export type SyncBadgeIndicator =
  | "none"
  | "check"
  | "syncing"
  | "lock"
  | "alert"
  | "download"
  | "refresh"
  | "error"
  | "clock";

function formatShortTimeTr(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(parsed);
  } catch {
    return parsed.toISOString().slice(11, 16);
  }
}

export function resolveSyncBadgePresentation(props: Omit<DashboardSyncBadgeProps, "onClick">): {
  tone: SyncBadgeTone;
  stateKey: "off" | "syncing" | "locked" | "conflict" | "newer_remote" | "refresh" | "failed" | "pending" | "synced" | "connected_empty";
  indicator: SyncBadgeIndicator;
  mobileLabel: string | null;
  desktopLabel: string;
  ariaLabel: string;
} {
  if (!props.autoSyncEnabled) {
    return {
      tone: "neutral",
      stateKey: "off",
      indicator: "none",
      mobileLabel: null,
      desktopLabel: "Yedekleme",
      ariaLabel: "Google Drive yedekleme kapalı. Ayarları açmak için dokunun.",
    };
  }
  if (props.isAutoSyncing) {
    return {
      tone: "warning",
      stateKey: "syncing",
      indicator: "syncing",
      mobileLabel: "Yükleniyor",
      desktopLabel: "Drive yedekleniyor...",
      ariaLabel: "Google Drive yedeklemesi sürüyor.",
    };
  }
  if (props.e2eeSyncPaused) {
    return {
      tone: "warning",
      stateKey: "locked",
      indicator: "lock",
      mobileLabel: "Kilitli",
      desktopLabel: "Yedek kilitli",
      ariaLabel: "Şifreli yedek kilitli, otomatik yedekleme duraklatıldı. Parola girmek için dokunun.",
    };
  }
  if (props.hasConflict) {
    return {
      tone: "warning",
      stateKey: "conflict",
      indicator: "alert",
      mobileLabel: "Çakışma",
      desktopLabel: "Yedek çakışması",
      ariaLabel: "Google Drive'da çakışan yedek sürümleri var. Kontrol etmek için dokunun.",
    };
  }
  if (props.hasNewerRemote) {
    return {
      tone: "warning",
      stateKey: "newer_remote",
      indicator: "download",
      mobileLabel: "Yeni yedek",
      desktopLabel: "Yeni yedek var",
      ariaLabel: "Google Drive'da daha yeni bir yedek var. Kontrol etmek için dokunun.",
    };
  }
  if (props.sessionNeedsRefresh) {
    return {
      tone: "warning",
      stateKey: "refresh",
      indicator: "refresh",
      mobileLabel: "Oturum",
      desktopLabel: "Drive oturum yenile",
      ariaLabel: "Google Drive oturumu yenileme bekliyor. Yenilemek için dokunun.",
    };
  }
  if (props.lastSyncErrorAt) {
    return {
      tone: "negative",
      stateKey: "failed",
      indicator: "error",
      mobileLabel: "Hata",
      desktopLabel: "Yedek başarısız",
      ariaLabel: "Son Google Drive yedeklemesi başarısız oldu. Kontrol etmek için dokunun.",
    };
  }
  if (props.dirtyAt !== null) {
    return {
      tone: "warning",
      stateKey: "pending",
      indicator: "clock",
      mobileLabel: "Bekliyor",
      desktopLabel: "Drive bekliyor",
      ariaLabel: "Google Drive'a yedeklenmeyi bekleyen değişiklikler var.",
    };
  }
  const timeText = formatShortTimeTr(props.lastSuccessAt);
  if (timeText) {
    return {
      tone: "positive",
      stateKey: "synced",
      indicator: "check",
      mobileLabel: timeText,
      desktopLabel: `Yedekli · ${timeText}`,
      ariaLabel: `Google Drive yedeği güncel. Son başarılı yedek ${timeText}.`,
    };
  }
  return {
    tone: "neutral",
    stateKey: "connected_empty",
    indicator: "none",
    mobileLabel: "Hazır",
    desktopLabel: "Bağlı · Yedek yok",
    ariaLabel: "Google Drive bağlı ancak henüz tamamlanmış bir yedek yok. Ayarları açmak için dokunun.",
  };
}

function SyncStateIndicator({ indicator }: { indicator: SyncBadgeIndicator }) {
  if (indicator === "none") return null;
  const glyphMap: Record<Exclude<SyncBadgeIndicator, "none">, React.ReactNode> = {
    check: <path d="M2.5 6.5 5 9l4.5-5" />,
    syncing: <path d="M9.5 6A3.5 3.5 0 1 1 6 2.5M9.5 2.5v3.5H6" />,
    lock: (
      <>
        <rect x="2.5" y="5.5" width="7" height="5" rx="1" />
        <path d="M4 5.5V4a2 2 0 1 1 4 0v1.5" />
      </>
    ),
    alert: (
      <>
        <path d="M6 2.2v4.3" />
        <circle cx="6" cy="9.2" r="0.8" fill="currentColor" stroke="none" />
      </>
    ),
    download: <path d="M6 2v6.5M3.5 6 6 8.5 8.5 6M2.5 10h7" />,
    refresh: <path d="M9.5 5.5A3.5 3.5 0 1 0 8.5 8.5M9.5 2.5v3h-3" />,
    error: <path d="M3 3l6 6M9 3 3 9" />,
    clock: (
      <>
        <circle cx="6" cy="6" r="4.2" />
        <path d="M6 3.8v2.4l1.6 1" />
      </>
    ),
  };
  return (
    <span
      data-sync-indicator={indicator}
      aria-hidden="true"
      className="sm:hidden inline-flex shrink-0 items-center justify-center"
    >
      <svg
        width="11"
        height="11"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {glyphMap[indicator]}
      </svg>
    </span>
  );
}

export function DashboardSyncBadge(props: DashboardSyncBadgeProps) {
  const view = resolveSyncBadgePresentation(props);

  return (
    <button
      type="button"
      onClick={props.onClick}
      data-testid="header-backup-status-button"
      data-sync-state={view.stateKey}
      aria-label={view.ariaLabel}
      className="kr-btn-secondary inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 text-xs font-semibold kr-tabular"
    >
      <span
        className="kr-status-dot"
        data-tone={view.tone}
        aria-hidden="true"
      />
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
      </svg>
      <SyncStateIndicator indicator={view.indicator} />
      <span className="hidden sm:inline">{view.desktopLabel}</span>
    </button>
  );
}
