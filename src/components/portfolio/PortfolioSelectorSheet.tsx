"use client";

import React from "react";
import Decimal from "decimal.js";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { RecordEditSheet } from "@/components/records/recordUi";
import { tr } from "@/content/tr";
import {
  PORTFOLIO_FILTER_ALL,
  toDecimal,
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
  onOpenRenameForPortfolio?: (portfolioId: string) => void;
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
  onOpenRenameForPortfolio,
  onOpenClear,
  onOpenDelete,
  onClose,
}: PortfolioSelectorSheetProps) {
  const grandCostDec = summaries.reduce(
    (acc, item) => acc.plus(toDecimal(item.totalCostTry)),
    new Decimal(0),
  );
  const grandPnlDec = summaries.reduce(
    (acc, item) => acc.plus(toDecimal(item.pnlTry)),
    new Decimal(0),
  );
  const grandPnlTry = grandPnlDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  const grandPnlPct = grandCostDec.gt(0)
    ? grandPnlDec.div(grandCostDec).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
    : "0.00";
  const isGrandPositive = grandPnlDec.gte(0);
  const isAllSelected = activePortfolioId === PORTFOLIO_FILTER_ALL;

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
              aria-pressed={isAllSelected}
              onClick={() => {
                onSelectPortfolio(PORTFOLIO_FILTER_ALL);
                onClose();
              }}
              className={`kr-touch-btn flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-semibold ${
                isAllSelected ? "kr-chip-active" : "kr-btn-secondary"
              }`}
            >
              <span className="min-w-0 truncate">{tr.customPortfolios.allLabel}</span>
              <span className="kr-tabular flex shrink-0 flex-col items-end">
                <MaskedAmount amount={grandTotalTry} currency="TRY" />
                <span
                  data-testid="portfolio-pnl-ALL"
                  className="text-[11px] font-semibold"
                  style={{
                    color: isAllSelected
                      ? "currentColor"
                      : isGrandPositive
                        ? "var(--positive-text)"
                        : "var(--negative-text)",
                    opacity: isAllSelected ? 0.9 : 1,
                  }}
                >
                  {grandPnlDec.gt(0) ? "+" : ""}
                  <MaskedAmount amount={grandPnlTry} currency="TRY" /> (
                  {toDecimal(grandPnlPct).gt(0) ? "+" : ""}
                  <MaskedMetric value={grandPnlPct} isPercentage maskWhenPrivate={false} />)
                </span>
              </span>
            </button>

            {summaries.map((item) => {
              const selected = activePortfolioId === item.id;
              const isItemPositive = toDecimal(item.pnlTry).gte(0);
              return (
                <div key={item.id} className="flex items-stretch gap-1.5">
                  <button
                    type="button"
                    data-testid={`portfolio-filter-${item.id}`}
                    aria-pressed={selected}
                    onClick={() => {
                      onSelectPortfolio(item.id);
                      onClose();
                    }}
                    className={`kr-touch-btn flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-semibold ${
                      selected ? "kr-chip-active" : "kr-btn-secondary"
                    }`}
                  >
                    <span className="min-w-0 truncate">{item.name}</span>
                    <span
                      className="kr-tabular flex shrink-0 flex-col items-end"
                      data-testid={`portfolio-total-${item.id}`}
                    >
                      <MaskedAmount amount={item.totalValueTry} currency="TRY" />
                      <span
                        data-testid={`portfolio-pnl-${item.id}`}
                        className="text-[11px] font-semibold"
                        style={{
                          color: selected
                            ? "currentColor"
                            : isItemPositive
                              ? "var(--positive-text)"
                              : "var(--negative-text)",
                          opacity: selected ? 0.9 : 1,
                        }}
                      >
                        {toDecimal(item.pnlTry).gt(0) ? "+" : ""}
                        <MaskedAmount amount={item.pnlTry} currency="TRY" /> (
                        {toDecimal(item.pnlPct).gt(0) ? "+" : ""}
                        <MaskedMetric value={item.pnlPct} isPercentage maskWhenPrivate={false} />)
                      </span>
                    </span>
                  </button>
                  {onOpenRenameForPortfolio ? (
                    <button
                      type="button"
                      data-testid={`portfolio-row-rename-${item.id}`}
                      aria-label={`${item.name} adını değiştir`}
                      title="Adı Düzenle"
                      onClick={() => {
                        onClose();
                        onOpenRenameForPortfolio(item.id);
                      }}
                      className="kr-btn-secondary kr-touch-btn inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-lg text-sm font-semibold"
                    >
                      <span aria-hidden="true">✎</span>
                    </button>
                  ) : null}
                </div>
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
