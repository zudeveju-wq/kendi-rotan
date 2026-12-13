"use client";

import React from "react";

export interface DashboardSyncBadgeProps {
  autoSyncEnabled: boolean;
  isAutoSyncing: boolean;
  sessionNeedsRefresh?: boolean;
  dirtyAt: string | number | null;
  onClick: () => void;
}

export function DashboardSyncBadge({
  autoSyncEnabled,
  isAutoSyncing,
  sessionNeedsRefresh,
  dirtyAt,
  onClick,
}: DashboardSyncBadgeProps) {
  const label = autoSyncEnabled
    ? isAutoSyncing
      ? "Drive eşitleniyor"
      : sessionNeedsRefresh
        ? "Drive oturum yenile"
        : dirtyAt !== null
          ? "Drive bekliyor"
          : "Drive aktif"
    : "Yedekleme";

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="header-backup-status-button"
      aria-label="Yedekleme ve Google Drive ayarlarını aç"
      className="kr-btn-secondary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 text-xs font-semibold"
    >
      <span
        className="kr-status-dot"
        data-tone={autoSyncEnabled ? "positive" : "neutral"}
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
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
