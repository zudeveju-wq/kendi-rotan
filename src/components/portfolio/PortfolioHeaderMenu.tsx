"use client";

import React, { useState } from "react";
import { tr } from "@/content/tr";
import type { PortfolioBarActionMode } from "./CustomPortfolioBar";

export interface PortfolioHeaderMenuProps {
  isAllPortfolios: boolean;
  hasAnyTrades: boolean;
  hasScopedHoldings: boolean;
  canDeleteActive: boolean;
  refreshingHistoricalFx: boolean;
  onRefreshHistoricalFx?: () => void;
  onTriggerPortfolioAction: (mode: Exclude<PortfolioBarActionMode, "idle">) => void;
  hasCreatePortfolio: boolean;
  hasRenamePortfolio: boolean;
  hasClearPortfolio: boolean;
  hasDeletePortfolio: boolean;
}

/**
 * Varlıklarım üst başlığındaki `⋮` (Diğer İşlemler) menüsü:
 * Geçmiş kurları güncelleme ve portföy yönetim aksiyonlarını tek noktada toplar.
 */
export function PortfolioHeaderMenu({
  isAllPortfolios,
  hasAnyTrades,
  hasScopedHoldings,
  canDeleteActive,
  refreshingHistoricalFx,
  onRefreshHistoricalFx,
  onTriggerPortfolioAction,
  hasCreatePortfolio,
  hasRenamePortfolio,
  hasClearPortfolio,
  hasDeletePortfolio,
}: PortfolioHeaderMenuProps) {
  const [open, setOpen] = useState(false);

  const hasItems = Boolean(
    onRefreshHistoricalFx ||
      hasCreatePortfolio ||
      (!isAllPortfolios && (hasRenamePortfolio || hasClearPortfolio || hasDeletePortfolio)),
  );
  if (!hasItems) return null;

  const fireAction = (mode: Exclude<PortfolioBarActionMode, "idle">) => {
    setOpen(false);
    onTriggerPortfolioAction(mode);
  };

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="portfolio-more-menu-btn"
        aria-label="Diğer portföy işlemleri"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="kr-btn-secondary kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center text-base font-bold"
      >
        ⋮
      </button>
      {open ? (
        <div
          role="menu"
          data-testid="portfolio-more-menu"
          className="absolute right-0 z-30 mt-1.5 w-56 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg space-y-1"
        >
          {onRefreshHistoricalFx ? (
            <button
              type="button"
              role="menuitem"
              data-testid="portfolio-refresh-historical-fx-btn"
              aria-busy={refreshingHistoricalFx}
              disabled={refreshingHistoricalFx || !hasAnyTrades}
              onClick={() => {
                setOpen(false);
                onRefreshHistoricalFx();
              }}
              className="kr-touch-btn flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {refreshingHistoricalFx ? "Kurlar Güncelleniyor..." : "Geçmiş Kurları Güncelle"}
            </button>
          ) : null}
          {hasCreatePortfolio ? (
            <button
              type="button"
              role="menuitem"
              data-testid="portfolio-menu-create-btn"
              onClick={() => fireAction("create")}
              className="kr-touch-btn flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {tr.customPortfolios.newPortfolioBtn}
            </button>
          ) : null}
          {!isAllPortfolios && hasRenamePortfolio ? (
            <button
              type="button"
              role="menuitem"
              data-testid="portfolio-menu-rename-btn"
              onClick={() => fireAction("rename")}
              className="kr-touch-btn flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {tr.customPortfolios.renameBtn}
            </button>
          ) : null}
          {!isAllPortfolios && hasClearPortfolio && hasScopedHoldings ? (
            <button
              type="button"
              role="menuitem"
              data-testid="portfolio-menu-clear-btn"
              onClick={() => fireAction("clear")}
              className="kr-touch-btn flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-semibold text-amber-800 hover:bg-amber-50"
            >
              {tr.customPortfolios.clearBtn}
            </button>
          ) : null}
          {!isAllPortfolios && hasDeletePortfolio && canDeleteActive ? (
            <button
              type="button"
              role="menuitem"
              data-testid="portfolio-menu-delete-btn"
              onClick={() => fireAction("delete")}
              className="kr-touch-btn flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              {tr.customPortfolios.deleteBtn}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
