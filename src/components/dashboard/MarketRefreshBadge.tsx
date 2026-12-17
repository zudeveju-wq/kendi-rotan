"use client";

import React, { useRef } from "react";
import { beginRefreshClick, endRefreshClick } from "./clientLiveMarketSync";

export interface MarketRefreshBadgeProps {
  statusMessage: string | null;
  loading: boolean;
  onRefresh: () => void | Promise<void>;
}

function badgeTone(statusMessage: string | null): "positive" | "negative" | "warning" | "neutral" {
  if (statusMessage?.startsWith("Canlı")) return "positive";
  if (statusMessage?.startsWith("Çevrimdışı")) return "negative";
  if (statusMessage?.startsWith("Piyasa Kapalı") || statusMessage?.startsWith("Önbellek")) return "warning";
  return "neutral";
}

export function MarketRefreshBadge({ statusMessage, loading, onRefresh }: MarketRefreshBadgeProps) {
  const lockRef = useRef({ current: false });
  const tone = badgeTone(statusMessage);

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span
        role="status"
        data-testid="market-sync-status"
        data-badge-tone={tone}
        aria-label={statusMessage ?? "Piyasa durumu"}
        className="kr-status-dot-badge max-w-full shrink-0 tabular-nums"
      >
        <span className="kr-status-dot" data-tone={tone} aria-hidden="true" />
        <span className="hidden truncate sm:inline">{statusMessage}</span>
      </span>
      <button
        type="button"
        data-testid="refresh-market-prices-button"
        aria-label="Fiyatları Yenile"
        aria-busy={loading}
        disabled={loading}
        onClick={() => {
          if (loading || !beginRefreshClick(lockRef.current)) return;
          void Promise.resolve()
            .then(() => onRefresh())
            .finally(() => endRefreshClick(lockRef.current));
        }}
        className="kr-btn-secondary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 px-2 text-xs"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
          <path d="M21 12a9 9 0 1 1-2.2-5.9" />
          <path d="M21 3v6h-6" />
        </svg>
        <span className="hidden sm:inline">Fiyatları Yenile</span>
      </button>
    </div>
  );
}
