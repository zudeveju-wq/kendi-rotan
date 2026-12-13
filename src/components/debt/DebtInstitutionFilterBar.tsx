"use client";

import React from "react";

export interface DebtInstitutionFilterBarProps {
  totalActiveCount: number;
  entries: ReadonlyArray<readonly [string, number]>;
  otherCount: number;
  selected: string;
  onSelect: (value: string) => void;
}

export function DebtInstitutionFilterBar({
  totalActiveCount,
  entries,
  otherCount,
  selected,
  onSelect,
}: DebtInstitutionFilterBarProps) {
  if (entries.length === 0) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      aria-label="Kurum ve kart filtresi"
      data-testid="debt-institution-filters"
    >
      <button
        type="button"
        data-testid="debt-filter-all"
        onClick={() => onSelect("__ALL__")}
        className={`kr-filter-chip ${selected === "__ALL__" ? "is-selected" : ""}`}
      >
        Tümü ({totalActiveCount})
      </button>
      {entries.map(([name, count]) => (
        <button
          key={name}
          type="button"
          data-testid={`debt-filter-${name}`}
          onClick={() => onSelect(name)}
          className={`kr-filter-chip ${selected === name ? "is-selected" : ""}`}
        >
          {name} ({count})
        </button>
      ))}
      {otherCount > 0 ? (
        <button
          type="button"
          data-testid="debt-filter-other"
          onClick={() => onSelect("__OTHER__")}
          className={`kr-filter-chip ${selected === "__OTHER__" ? "is-selected" : ""}`}
        >
          Diğer ({otherCount})
        </button>
      ) : null}
    </div>
  );
}
