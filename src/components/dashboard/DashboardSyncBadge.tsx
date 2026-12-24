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
  mobileLabel: string | null;
  desktopLabel: string;
  ariaLabel: string;
} {
  if (!props.autoSyncEnabled) {
    return {
      tone: "neutral",
      stateKey: "off",
      mobileLabel: null,
      desktopLabel: "Yedekleme",
      ariaLabel: "Google Drive yedekleme kapalı. Ayarları açmak için dokunun.",
    };
  }
  if (props.isAutoSyncing) {
    return {
      tone: "warning",
      stateKey: "syncing",
      mobileLabel: "Yükleniyor",
      desktopLabel: "Drive yedekleniyor...",
      ariaLabel: "Google Drive yedeklemesi sürüyor.",
    };
  }
  if (props.e2eeSyncPaused) {
    return {
      tone: "warning",
      stateKey: "locked",
      mobileLabel: "Kilitli",
      desktopLabel: "Yedek kilitli",
      ariaLabel: "Şifreli yedek kilitli, otomatik yedekleme duraklatıldı. Parola girmek için dokunun.",
    };
  }
  if (props.hasConflict) {
    return {
      tone: "warning",
      stateKey: "conflict",
      mobileLabel: "Çakışma",
      desktopLabel: "Yedek çakışması",
      ariaLabel: "Google Drive'da çakışan yedek sürümleri var. Kontrol etmek için dokunun.",
    };
  }
  if (props.hasNewerRemote) {
    return {
      tone: "warning",
      stateKey: "newer_remote",
      mobileLabel: "Yeni yedek",
      desktopLabel: "Yeni yedek var",
      ariaLabel: "Google Drive'da daha yeni bir yedek var. Kontrol etmek için dokunun.",
    };
  }
  if (props.sessionNeedsRefresh) {
    return {
      tone: "warning",
      stateKey: "refresh",
      mobileLabel: "Oturum",
      desktopLabel: "Drive oturum yenile",
      ariaLabel: "Google Drive oturumu yenileme bekliyor. Yenilemek için dokunun.",
    };
  }
  if (props.lastSyncErrorAt) {
    return {
      tone: "negative",
      stateKey: "failed",
      mobileLabel: "Hata",
      desktopLabel: "Yedek başarısız",
      ariaLabel: "Son Google Drive yedeklemesi başarısız oldu. Kontrol etmek için dokunun.",
    };
  }
  if (props.dirtyAt !== null) {
    return {
      tone: "warning",
      stateKey: "pending",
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
      mobileLabel: timeText,
      desktopLabel: `Yedekli · ${timeText}`,
      ariaLabel: `Google Drive yedeği güncel. Son başarılı yedek ${timeText}.`,
    };
  }
  return {
    tone: "neutral",
    stateKey: "connected_empty",
    mobileLabel: "Hazır",
    desktopLabel: "Bağlı · Yedek yok",
    ariaLabel: "Google Drive bağlı ancak henüz tamamlanmış bir yedek yok. Ayarları açmak için dokunun.",
  };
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
      {view.mobileLabel ? (
        <span className="sm:hidden text-[11px] font-semibold">{view.mobileLabel}</span>
      ) : null}
      <span className="hidden sm:inline">{view.desktopLabel}</span>
    </button>
  );
}
