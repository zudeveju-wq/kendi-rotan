"use client";

import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/content/tr";

export type QuickAddOptionKind = "quick_asset" | "trade" | "cashflow";

export interface QuickAddDrawerProps {
  open: boolean;
  onClose: () => void;
  onSelectOption: (option: QuickAddOptionKind) => void;
}

function OptionIcon({ kind }: { kind: QuickAddOptionKind }) {
  const common = {
    width: 18,
    height: 18,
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
  return (
    <svg {...common}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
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
        className="kr-quick-add-panel space-y-3"
      >
        <div className="kr-sheet-handle" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-slate-900">
              {tr.quickAdd.drawerTitle}
            </h2>
            <p className="text-xs text-slate-600">{tr.quickAdd.drawerSubtitle}</p>
          </div>
          <button
            type="button"
            data-testid="quick-add-drawer-close"
            aria-label={tr.common.close}
            onClick={onClose}
            className="kr-btn-secondary kr-touch-btn px-3 text-xs"
          >
            {tr.common.close}
          </button>
        </div>

        <ul className="space-y-2" data-testid="quick-add-options-list">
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
                className="kr-quick-add-item min-h-[52px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-left"
              >
                <span className="kr-quick-add-icon">
                  <OptionIcon kind={option.kind} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-900">{option.title}</span>
                  <span className="block text-xs text-slate-600">{option.desc}</span>
                </span>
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
