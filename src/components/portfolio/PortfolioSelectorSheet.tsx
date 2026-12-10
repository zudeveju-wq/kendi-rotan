"use client";

import React from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import {
  PORTFOLIO_FILTER_ALL,
  type AssetClass,
  type CustomPortfolioSummary,
  type PortfolioFilterId,
} from "@/core/finance";

export type PortfolioGroupingMode = "category" | "value" | "share" | "alpha";

export const PORTFOLIO_GROUPING_OPTIONS: ReadonlyArray<{
  id: PortfolioGroupingMode;
  label: string;
}> = [
  { id: "category", label: "Kategoriye Göre" },
  { id: "value", label: "Değere Göre" },
  { id: "share", label: "Pay %" },
  { id: "alpha", label: "A–Z" },
];

const QUICK_CATEGORY_CHIPS: ReadonlyArray<{ id: AssetClass | "ALL"; label: string }> = [
  { id: "ALL", label: "Tümü" },
  { id: "CRYPTO", label: "Kripto" },
  { id: "BIST", label: "BIST" },
  { id: "FUND", label: "Fon & BES" },
  { id: "COMMODITY", label: "Emtia" },
  { id: "US_EQUITY", label: "ABD" },
];

export interface PortfolioSelectorSheetProps {
  summaries: readonly CustomPortfolioSummary[];
  grandTotalTry: string;
  activePortfolioId: PortfolioFilterId;
  canManageActive: boolean;
  canClearActive: boolean;
  canDeleteActive: boolean;
  groupingMode: PortfolioGroupingMode;
  categoryFilter: AssetClass | "ALL";
  onSelectPortfolio: (id: PortfolioFilterId) => void;
  onGroupingModeChange: (mode: PortfolioGroupingMode) => void;
  onCategoryFilterChange: (cat: AssetClass | "ALL") => void;
  onOpenCreate?: () => void;
  onOpenRename?: () => void;
  onOpenClear?: () => void;
  onOpenDelete?: () => void;
  onClose: () => void;
}

export function PortfolioSelectorSheet({
  summaries,
  grandTotalTry,
  activePortfolioId,
  canManageActive,
  canClearActive,
  canDeleteActive,
  groupingMode,
  categoryFilter,
  onSelectPortfolio,
  onGroupingModeChange,
  onCategoryFilterChange,
  onOpenCreate,
  onOpenRename,
  onOpenClear,
  onOpenDelete,
  onClose,
}: PortfolioSelectorSheetProps) {
  return (
    <RecordEditSheet
      title="Portföy & Görünüm"
      testId="portfolio-selector-sheet"
      closeButtonVariant="icon"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Portföy Seçimi
          </p>
          <div
            role="group"
            aria-label={tr.customPortfolios.filterAria}
            data-testid="custom-portfolio-chips"
            className="space-y-1.5"
          >
            <button
              type="button"
              data-testid="portfolio-filter-ALL"
              aria-pressed={activePortfolioId === PORTFOLIO_FILTER_ALL}
              onClick={() => {
                onSelectPortfolio(PORTFOLIO_FILTER_ALL);
                onClose();
              }}
              className={`kr-touch-btn flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-semibold ${
                activePortfolioId === PORTFOLIO_FILTER_ALL ? "kr-chip-active" : "kr-btn-secondary"
              }`}
            >
              <span className="min-w-0 truncate">{tr.customPortfolios.allLabel}</span>
              <span className="kr-tabular shrink-0">
                <MaskedAmount amount={grandTotalTry} currency="TRY" />
              </span>
            </button>

            {summaries.map((item) => {
              const selected = activePortfolioId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`portfolio-filter-${item.id}`}
                  aria-pressed={selected}
                  onClick={() => {
                    onSelectPortfolio(item.id);
                    onClose();
                  }}
                  className={`kr-touch-btn flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-semibold ${
                    selected ? "kr-chip-active" : "kr-btn-secondary"
                  }`}
                >
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="kr-tabular shrink-0" data-testid={`portfolio-total-${item.id}`}>
                    <MaskedAmount amount={item.totalValueTry} currency="TRY" />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {onOpenCreate ? (
              <button
                type="button"
                data-testid="portfolio-create-open-btn"
                onClick={() => {
                  onClose();
                  onOpenCreate();
                }}
                className="kr-btn-secondary kr-touch-btn text-xs"
              >
                {tr.customPortfolios.newPortfolioBtn}
              </button>
            ) : null}
            {canManageActive && onOpenRename ? (
              <button
                type="button"
                data-testid="portfolio-rename-open-btn"
                onClick={() => {
                  onClose();
                  onOpenRename();
                }}
                className="kr-btn-secondary kr-touch-btn text-xs"
              >
                {tr.customPortfolios.renameBtn}
              </button>
            ) : null}
            {canClearActive && onOpenClear ? (
              <button
                type="button"
                data-testid="portfolio-clear-open-btn"
                onClick={() => {
                  onClose();
                  onOpenClear();
                }}
                className="kr-btn-warning-soft kr-touch-btn text-xs"
              >
                {tr.customPortfolios.clearBtn}
              </button>
            ) : null}
            {canDeleteActive && onOpenDelete ? (
              <button
                type="button"
                data-testid="portfolio-delete-open-btn"
                onClick={() => {
                  onClose();
                  onOpenDelete();
                }}
                className="kr-btn-danger-soft kr-touch-btn text-xs"
              >
                {tr.customPortfolios.deleteBtn}
              </button>
            ) : null}
          </div>
        </div>

        <div className="space-y-2 border-t border-slate-200 pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Sıralama &amp; Gruplama
          </p>
          <div
            role="group"
            aria-label="Sıralama ve gruplama seçenekleri"
            data-testid="portfolio-grouping-mode"
            className="grid grid-cols-2 gap-2"
          >
            {PORTFOLIO_GROUPING_OPTIONS.map((opt) => {
              const active = groupingMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`portfolio-group-mode-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => onGroupingModeChange(opt.id)}
                  className={`kr-touch-btn rounded-lg border px-3 py-2 text-xs font-semibold ${
                    active ? "kr-chip-active" : "kr-btn-secondary"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {groupingMode === "category" ? (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] font-medium text-slate-500">Alt Kategori Filtresi</p>
              <div
                role="group"
                aria-label="Alt kategori filtresi"
                data-testid="portfolio-sheet-category-chips"
                className="flex flex-wrap gap-1.5"
              >
                {QUICK_CATEGORY_CHIPS.map((chip) => {
                  const active = categoryFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      data-testid={`portfolio-sheet-category-${chip.id}`}
                      aria-pressed={active}
                      onClick={() => {
                        onCategoryFilterChange(chip.id);
                        onClose();
                      }}
                      className={`kr-touch-btn rounded-full border px-3 py-1.5 text-xs font-semibold ${
                        active ? "kr-chip-active" : "kr-btn-secondary"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </RecordEditSheet>
  );
}
