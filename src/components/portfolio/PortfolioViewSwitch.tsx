"use client";

import React from "react";
import { tr } from "@/content/tr";
import type { PortfolioViewMode } from "./portfolioPresentation";

const OPTIONS: ReadonlyArray<{
  id: PortfolioViewMode;
  label: string;
  ariaLabel: string;
  testId: string;
}> = [
  {
    id: "value",
    label: tr.portfolio.viewValueLabel,
    ariaLabel: tr.portfolio.viewValueAria,
    testId: "portfolio-view-value",
  },
  {
    id: "pnl",
    label: tr.portfolio.viewPnlLabel,
    ariaLabel: tr.portfolio.viewPnlAria,
    testId: "portfolio-view-pnl",
  },
];

export function PortfolioViewSwitch({
  mode,
  onChange,
  termDepositActive = false,
  termDepositCount = 0,
  onSelectTermDeposits,
}: {
  mode: PortfolioViewMode;
  onChange: (mode: PortfolioViewMode) => void;
  termDepositActive?: boolean;
  termDepositCount?: number;
  onSelectTermDeposits?: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={tr.portfolio.viewSwitchAria}
      data-testid="portfolio-view-switch"
      className="kr-view-switch inline-flex flex-wrap rounded-lg p-0.5"
    >
      {OPTIONS.map((option) => {
        const active = !termDepositActive && mode === option.id;
        return (
          <button
            key={option.id}
            type="button"
            data-testid={option.testId}
            aria-label={option.ariaLabel}
            aria-pressed={active}
            onClick={() => onChange(option.id)}
            className={`kr-touch-target inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md px-3 text-xs font-semibold ${
              active ? "border text-slate-900" : "border border-transparent bg-transparent text-slate-500 hover:text-slate-800"
            }`}
            style={
              active
                ? { backgroundColor: "var(--bg-surface-1)", borderColor: "var(--border-strong)" }
                : undefined
            }
          >
            {option.label}
          </button>
        );
      })}
      {onSelectTermDeposits ? (
        <button
          type="button"
          data-testid="portfolio-view-term-deposit"
          aria-label="Vadeli mevduat görünümü"
          aria-pressed={termDepositActive}
          onClick={onSelectTermDeposits}
          className={`kr-touch-target inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-md px-3 text-xs font-semibold ${
            termDepositActive
              ? "border text-slate-900"
              : "border border-transparent bg-transparent text-slate-500 hover:text-slate-800"
          }`}
          style={
            termDepositActive
              ? { backgroundColor: "var(--bg-surface-1)", borderColor: "var(--border-strong)" }
              : undefined
          }
        >
          <span>Vadeli</span>
          {termDepositCount > 0 ? (
            <span className="kr-tabular text-[10px] font-bold opacity-80">({termDepositCount})</span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
}
