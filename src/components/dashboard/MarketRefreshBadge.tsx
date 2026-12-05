"use client";

import React, { useRef } from "react";
import { beginRefreshClick, endRefreshClick } from "./clientLiveMarketSync";

export interface MarketRefreshBadgeProps {
  statusMessage: string | null;
  loading: boolean;
  onRefresh: () => void | Promise<void>;
}

export function MarketRefreshBadge({ statusMessage, loading, onRefresh }: MarketRefreshBadgeProps) {
  const lockRef = useRef({ current: false });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        data-testid="market-sync-status"
        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 tabular-nums"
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
