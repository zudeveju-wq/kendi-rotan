"use client";

import React from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { tr } from "@/content/tr";
import {
  toDecimal,
  type AssetClass,
  type BesContract,
  type CustomPortfolio,
  type DailyDisplayCurrency,
  type PortfolioDailyPerformanceReport,
  type PortfolioHoldingGroup,
  type PortfolioSortKey,
} from "@/core/finance";
import { PortfolioCategoryGroup } from "./PortfolioCategoryGroup";
import { PortfolioViewSwitch } from "./PortfolioViewSwitch";
import type { PortfolioViewMode } from "./portfolioPresentation";
import type { DailyChangeIndex } from "./useDailyMarketChanges";

const SORT_OPTIONS: ReadonlyArray<{ value: PortfolioSortKey; label: string }> = [
  { value: "value_desc", label: "Güncel Değer (Azalan)" },
  { value: "pnl_pct_desc", label: "Getiri % (Azalan)" },
  { value: "cost_desc", label: "Maliyet (Azalan)" },
  { value: "symbol_asc", label: "Sembol (A-Z)" },
];

export interface HoldingsMarketListProps {
  allGroups: ReadonlyArray<PortfolioHoldingGroup<HoldingRecord>>;
  visibleGroups: ReadonlyArray<PortfolioHoldingGroup<HoldingRecord>>;
  openCount: number;
  categoryFilter: AssetClass | "ALL";
  onCategoryFilter: (value: AssetClass | "ALL") => void;
  sortBy: PortfolioSortKey;
  onSort: (value: PortfolioSortKey) => void;
  isExpanded: (assetClass: AssetClass) => boolean;
  onToggle: (assetClass: AssetClass) => void;
  onSelectDetail: (id: string) => void;
  viewMode?: PortfolioViewMode;
  onViewModeChange?: (mode: PortfolioViewMode) => void;
  usdTryRate?: string;
  totalPortfolioTry?: string;
  besContracts?: readonly BesContract[];
  dailyChanges?: DailyChangeIndex;
  displayCurrency?: DailyDisplayCurrency;
  dailyPerformance?: PortfolioDailyPerformanceReport;
  portfolios?: readonly CustomPortfolio[];
  onMoveHoldingPortfolio?: (holdingId: string, targetPortfolioId: string) => void;
}

export function HoldingsMarketList({
  allGroups,
  visibleGroups,
  openCount,
  categoryFilter,
  onCategoryFilter,
  sortBy,
  onSort,
  isExpanded,
  onToggle,
  onSelectDetail,
  viewMode = "value",
  onViewModeChange,
  usdTryRate,
  totalPortfolioTry,
  besContracts = [],
  dailyChanges,
  displayCurrency = "TRY",
  dailyPerformance,
  portfolios,
  onMoveHoldingPortfolio,
}: HoldingsMarketListProps) {
  if (openCount === 0) return null;

  const resolvedTotalPortfolioTry =
    totalPortfolioTry ??
    allGroups
      .reduce((acc, item) => acc.plus(toDecimal(item.totalValueTry)), toDecimal("0"))
      .toFixed(2);

  const columnSorts: ReadonlyArray<{ key: PortfolioSortKey; label: string; testId: string }> = [
    { key: "symbol_asc", label: "Varlık / Adet", testId: "portfolio-sort-symbol" },
    { key: "value_desc", label: "Değer / Fiyat", testId: "portfolio-sort-value" },
    {
      key: "pnl_pct_desc",
      label: viewMode === "value" ? tr.portfolio.columnTodayLabel : tr.portfolio.columnPnlLabel,
      testId: "portfolio-sort-pnl",
    },
  ];

  return (
    <div className="kr-market-board" data-testid="holdings-market-list">
      <div className="kr-market-toolbar">
        <div
          role="group"
          aria-label="Kategori filtresi"
          data-testid="portfolio-category-tabs"
          className="kr-market-tabs scrollbar-none"
        >
          <button
            type="button"
            data-testid="category-filter-ALL"
            aria-pressed={categoryFilter === "ALL"}
            onClick={() => onCategoryFilter("ALL")}
            className="kr-market-tab"
          >
            Tümü
          </button>
          {allGroups.map((group) => (
            <button
              key={group.assetClass}
              type="button"
              data-testid={`category-filter-${group.assetClass}`}
              aria-pressed={categoryFilter === group.assetClass}
              onClick={() => onCategoryFilter(group.assetClass)}
              className="kr-market-tab"
            >
              {group.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onViewModeChange ? (
            <PortfolioViewSwitch mode={viewMode} onChange={onViewModeChange} />
          ) : null}
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span className="sr-only">Sıralama</span>
            <select
              data-testid="portfolio-sort-select"
              aria-label="Sıralama ölçütü"
              value={sortBy}
              onChange={(event) => onSort(event.target.value as PortfolioSortKey)}
              className="min-h-[48px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div role="group" aria-label="Sıralama başlıkları" data-testid="portfolio-column-header" className="kr-sort-strip">
        {columnSorts.map((column) => (
          <button
            key={column.key}
            type="button"
            data-testid={column.testId}
            aria-pressed={sortBy === column.key}
            onClick={() => onSort(column.key)}
            className="kr-sort-head"
          >
            {column.label}
          </button>
        ))}
      </div>
      <div className="space-y-3">
        {visibleGroups.map((group) => (
          <PortfolioCategoryGroup
            key={group.assetClass}
            group={group}
            isExpanded={isExpanded(group.assetClass)}
            onToggle={() => onToggle(group.assetClass)}
            onSelectDetail={onSelectDetail}
            viewMode={viewMode}
            usdTryRate={usdTryRate}
            totalPortfolioTry={resolvedTotalPortfolioTry}
            besContracts={besContracts}
            dailyChanges={dailyChanges}
            displayCurrency={displayCurrency}
            dailyPerformance={dailyPerformance}
            portfolios={portfolios}
            onMoveHoldingPortfolio={onMoveHoldingPortfolio}
          />
        ))}
      </div>
    </div>
  );
}
