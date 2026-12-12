"use client";

import React from "react";

export type PortfolioSectionTab = "all" | "termDeposit";

export interface PortfolioCategoryTabsProps {
  activeTab: PortfolioSectionTab;
  activeTermDepositCount: number;
  onChange: (tab: PortfolioSectionTab) => void;
}

/**
 * Portföy sekmesinde tüm varlıklar ile birinci sınıf "Vadeli Mevduat" odak görünümü arasında
 * Calm Fintech uyumlu, >= 48px dokunma hedefli hızlı geçiş çipleri.
 */
export function PortfolioCategoryTabs({
  activeTab,
  activeTermDepositCount,
  onChange,
}: PortfolioCategoryTabsProps) {
  const isAll = activeTab === "all";
  const isTermDeposit = activeTab === "termDeposit";

  return (
    <div
      role="tablist"
      aria-label="Portföy varlık görünümü"
      data-testid="portfolio-category-tabs"
      className="flex flex-wrap items-center gap-1.5"
    >
      <button
        type="button"
        role="tab"
        aria-selected={isAll}
        data-testid="portfolio-tab-all"
        onClick={() => onChange("all")}
        className={`kr-filter-chip kr-touch-target min-h-[48px] px-3 text-xs font-semibold ${
          isAll ? "is-selected" : ""
        }`}
      >
        Tümü
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={isTermDeposit}
        data-testid="portfolio-tab-term-deposit"
        onClick={() => onChange("termDeposit")}
        className={`kr-filter-chip kr-touch-target inline-flex min-h-[48px] items-center gap-1.5 px-3 text-xs font-semibold ${
          isTermDeposit ? "is-selected" : ""
        }`}
      >
        <span>Vadeli</span>
        {activeTermDepositCount > 0 ? (
          <span
            data-testid="portfolio-tab-term-deposit-count"
            className="kr-tabular rounded-full px-1.5 py-0.5 text-[10px] font-bold"
            style={{
              backgroundColor: isTermDeposit ? "rgba(255,255,255,0.22)" : "var(--bg-elevated)",
              color: isTermDeposit ? "currentColor" : "var(--text-primary)",
            }}
          >
            {activeTermDepositCount}
          </span>
        ) : null}
      </button>
    </div>
  );
}
