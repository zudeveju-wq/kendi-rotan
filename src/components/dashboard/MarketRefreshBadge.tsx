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
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <span data-testid="market-sync-status" data-badge-tone={tone} className="kr-status-dot-badge max-w-full truncate tabular-nums">
        <span className="kr-status-dot" data-tone={tone} aria-hidden="true" />
        {statusMessage}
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
        className="kr-btn-secondary kr-touch-btn shrink-0 px-2.5 text-xs"
      >
        Fiyatları Yenile
      </button>
    </div>
  );
}
