"use client";

import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/content/tr";

export type QuickAddOptionKind = "quick_asset" | "trade" | "cashflow" | "new_portfolio";

export interface QuickAddDrawerProps {
  open: boolean;
  onClose: () => void;
  onSelectOption: (option: QuickAddOptionKind) => void;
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
  if (kind === "quick_asset") {
    return (
      <svg {...common}>
        <path d="M12 5v14M5 12h14" />
      </svg>
    );
  }
  if (kind === "trade") {
    return (
      <svg {...common}>
        <path d="M3 17l6-6 4 4 8-8" />
        <path d="M17 7h4v4" />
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

const OPTIONS: ReadonlyArray<{
  kind: QuickAddOptionKind;
  testId: string;
  title: string;
  desc: string;
}> = [
  {
    kind: "quick_asset",
    testId: "quick-add-option-asset",
    title: tr.quickAdd.optionQuickAssetTitle,
    desc: tr.quickAdd.optionQuickAssetDesc,
  },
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
  {
    kind: "new_portfolio",
    testId: "quick-add-option-portfolio",
    title: tr.quickAdd.optionNewPortfolioTitle,
    desc: tr.quickAdd.optionNewPortfolioDesc,
  },
];

export function QuickAddDrawer({ open, onClose, onSelectOption }: QuickAddDrawerProps) {
  const titleId = useId();
  const firstOptionRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    firstOptionRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const content = (
    <div
      className="kr-quick-add-backdrop"
      data-testid="quick-add-drawer-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="quick-add-drawer"
        className="kr-quick-add-panel flex flex-col gap-4"
      >
        <div className="kr-sheet-handle" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-slate-900">
              {tr.quickAdd.drawerTitle}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">{tr.quickAdd.drawerSubtitle}</p>
          </div>
          <button
            type="button"
            data-testid="quick-add-drawer-close"
            aria-label={tr.common.close}
            onClick={onClose}
            className="kr-btn-secondary kr-touch-btn px-3.5 text-xs"
          >
            {tr.common.close}
          </button>
        </div>

        <ul className="space-y-3" data-testid="quick-add-options-list">
          {OPTIONS.map((option, index) => (
            <li key={option.kind}>
              <button
                ref={index === 0 ? firstOptionRef : undefined}
                type="button"
                data-testid={option.testId}
                onClick={() => {
                  onClose();
                  onSelectOption(option.kind);
                }}
                className="kr-quick-add-item min-h-[76px] w-full rounded-lg border border-slate-200 bg-white px-4 py-4 text-left"
              >
                <span className="kr-quick-add-icon">
                  <OptionIcon kind={option.kind} />
                </span>
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-base font-semibold text-slate-900">
                    {option.title}
                  </span>
                  <span className="block text-xs text-slate-600">{option.desc}</span>
                </span>
                <ChevronRightIcon />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(content, document.body);
  }
  return content;
}
