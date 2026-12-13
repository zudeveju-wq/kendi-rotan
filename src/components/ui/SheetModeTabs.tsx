"use client";

import React from "react";

export interface SheetModeTab {
  id: string;
  label: string;
  testId?: string;
}

export interface SheetModeTabsProps {
  ariaLabel: string;
  tabs: readonly SheetModeTab[];
  value: string;
  onChange: (id: string) => void;
}

export function SheetModeTabs({ ariaLabel, tabs, value, onChange }: SheetModeTabsProps) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="kr-sheet-mode-tabs" data-testid="sheet-mode-tabs">
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={tab.testId ?? `sheet-mode-${tab.id}`}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
