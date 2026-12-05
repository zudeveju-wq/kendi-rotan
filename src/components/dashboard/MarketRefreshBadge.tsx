"use client";

import React, { useRef } from "react";
import { beginRefreshClick, endRefreshClick } from "./clientLiveMarketSync";

export interface MarketRefreshBadgeProps {
  statusMessage: string | null;
  loading: boolean;
  onRefresh: () => void | Promise<void>;
}

function badgeTone(statusMessage: string | null): string {
  if (statusMessage?.startsWith("Canlı")) return "kr-badge-emerald";
  if (statusMessage?.startsWith("Çevrimdışı")) return "kr-badge-offline";
  if (statusMessage?.startsWith("Piyasa Kapalı") || statusMessage?.startsWith("Önbellek")) {
    return "kr-badge-amber";
  }
  return "kr-badge-neutral";
}

export function MarketRefreshBadge({ statusMessage, loading, onRefresh }: MarketRefreshBadgeProps) {
  const lockRef = useRef({ current: false });
  const tone = badgeTone(statusMessage);

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <span
        data-testid="market-sync-status"
        data-badge-tone={tone}
        className={`${tone} max-w-full truncate tabular-nums`}
      >
        {statusMessage}
      </span>
      <button
        type="button"
        data-testid="refresh-market-prices-button"
        aria-busy={loading}
        disabled={loading}
        onClick={() => {
          if (loading || !beginRefreshClick(lockRef.current)) return;
          void Promise.resolve()
            .then(() => onRefresh())
            .finally(() => endRefreshClick(lockRef.current));
        }}
        className="kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
      >
        Fiyatları Yenile
      </button>
    </div>
  );
}
