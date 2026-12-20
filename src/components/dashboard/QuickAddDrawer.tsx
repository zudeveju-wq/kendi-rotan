"use client";

import React, { useEffect, useRef } from "react";
import { getExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import { tr } from "@/content/tr";

export type QuickAddOptionKind = "trade" | "cashflow" | "termDeposit" | "debt" | "new_portfolio";

export type QuickAddContextTab = "overview" | "portfolio" | "budget" | "tools";

export type QuickAddActiveTab = QuickAddContextTab | "ozet" | "portfoy" | "fire" | "araclar";

export interface QuickAddDrawerProps {
  open: boolean;
  onClose: () => void;
  onSelectOption: (option: QuickAddOptionKind) => void;
  activeTab?: QuickAddActiveTab;
}

function budgetGateFirst(activeTab?: string): boolean {
  return activeTab === "budget" || activeTab === "fire";
}

function OptionIcon({ kind }: { kind: QuickAddOptionKind }) {
  const common = {
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "shrink-0",
  };
  if (kind === "trade") {
    return (
      <svg {...common}>
        <path d="M3 17l6-6 4 4 8-8" />
        <path d="M17 7h4v4" />
      </svg>
    );
  }
  if (kind === "termDeposit") {
    return (
      <svg {...common}>
        <path d="M3 10l9-6 9 6" />
        <path d="M5 10v8M9 10v8M15 10v8M19 10v8M3 18h18" />
      </svg>
    );
  }
  if (kind === "debt") {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 9h10M7 13h6M7 17h4" />
      </svg>
    );
  }
  if (kind === "new_portfolio") {
    return (
      <svg {...common}>
        <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
        <path d="M12 11v4M10 13h4" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-slate-400"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

const GATES: ReadonlyArray<{
  kind: QuickAddOptionKind;
  testId: string;
  title: string;
  desc: string;
}> = [
  {
    kind: "trade",
    testId: "quick-add-option-trade",
    title: tr.quickAdd.optionTradeTitle,
    desc: tr.quickAdd.optionTradeDesc,
  },
  {
    kind: "cashflow",
    testId: "quick-add-option-cashflow",
    title: tr.quickAdd.optionCashflowTitle,
    desc: tr.quickAdd.optionCashflowDesc,
  },
];

export function QuickAddDrawer({ open, onClose, onSelectOption, activeTab }: QuickAddDrawerProps) {
  const openedAdoptionSeqRef = useRef(getExternalAdoptionSeq());
  useEffect(() => {
    if (open) openedAdoptionSeqRef.current = getExternalAdoptionSeq();
  }, [open]);
  const gates = budgetGateFirst(activeTab) ? [GATES[1]!, GATES[0]!] : GATES;
  const choose = (kind: QuickAddOptionKind) => {
    if (getExternalAdoptionSeq() !== openedAdoptionSeqRef.current) {
      onClose();
      return;
    }
    onClose();
    onSelectOption(kind);
  };

  return (
    <BottomSheetShell
      open={open}
      onClose={onClose}
      title={tr.quickAdd.drawerTitle}
      subtitle={tr.quickAdd.drawerSubtitle}
      dataTestId="quick-add-drawer"
    >
      <ul className="space-y-3" data-testid="quick-add-options-list">
        {gates.map((option) => (
          <li key={option.kind}>
            <button
              type="button"
              data-testid={option.testId}
              onClick={() => choose(option.kind)}
              className="kr-quick-add-item kr-surface w-full rounded-xl border px-4 py-3.5 text-left"
            >
              <span className="kr-quick-add-icon">
                <OptionIcon kind={option.kind} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-slate-900">{option.title}</span>
                <span className="mt-1 block text-sm text-slate-600">{option.desc}</span>
              </span>
              <ChevronRightIcon />
            </button>
          </li>
        ))}
      </ul>
      <div className="kr-quick-add-foot" data-testid="quick-add-portfolio-row">
        <button
          type="button"
          data-testid="quick-add-option-portfolio"
          onClick={() => choose("new_portfolio")}
          className="kr-quick-add-secondary"
        >
          {tr.quickAdd.optionNewPortfolioTitle}
        </button>
      </div>
    </BottomSheetShell>
  );
}
