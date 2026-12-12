"use client";

import React, { useMemo } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { tr } from "@/content/tr";
import {
  calculatePortfolioDailyPerformance,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type AssetClass,
  type BesContract,
  type CustomPortfolio,
  type DailyDisplayCurrency,
  type PortfolioDailyPerformanceReport,
  type PortfolioHoldingGroup,
  type PortfolioSortKey,
} from "@/core/finance";
import { HoldingListRow } from "./HoldingListRow";
import { PortfolioCategoryGroup } from "./PortfolioCategoryGroup";
import type { PortfolioGroupingMode } from "./PortfolioSelectorSheet";
import { PortfolioViewSwitch } from "./PortfolioViewSwitch";
import type { PortfolioViewMode } from "./portfolioPresentation";
import type { CategoryPortfolioSelection } from "./allocationChartHelpers";
import { EMPTY_DAILY_CHANGE_INDEX, type DailyChangeIndex } from "./useDailyMarketChanges";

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
  groupingMode?: PortfolioGroupingMode;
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
  rawScopedHoldings?: ReadonlyArray<HoldingRecord>;
  isAllPortfolios?: boolean;
  onCategoryPortfolioChange?: (assetClass: AssetClass, selection: CategoryPortfolioSelection | null) => void;
  suppressHeaderValue?: boolean;
}

export function HoldingsMarketList({
  allGroups,
  visibleGroups,
  openCount,
  groupingMode = "category",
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
  dailyChanges = EMPTY_DAILY_CHANGE_INDEX,
  displayCurrency = "TRY",
  dailyPerformance,
  portfolios,
  onMoveHoldingPortfolio,
  rawScopedHoldings,
  isAllPortfolios = false,
  onCategoryPortfolioChange,
  suppressHeaderValue = false,
}: HoldingsMarketListProps) {
  const safePortfolios = useMemo(
    () => (portfolios && portfolios.length > 1 ? sanitizeCustomPortfolios(portfolios) : []),
    [portfolios],
  );
  const fallbackPortfolioId =
    safePortfolios.length > 0 ? resolveFallbackPortfolioId(safePortfolios) : "";

  const resolvedTotalPortfolioTry =
    totalPortfolioTry ??
    allGroups
      .reduce((acc, item) => acc.plus(toDecimal(item.totalValueTry)), toDecimal("0"))
      .toFixed(2);

  const flatHoldings = useMemo(() => {
    if (groupingMode === "category") return [];
    const items = visibleGroups.flatMap((group) =>
      group.holdings.map((holding) => ({ holding, groupLabel: group.label })),
    );
    return items.sort((a, b) => {
      if (groupingMode === "alpha") {
        return a.holding.symbol.localeCompare(b.holding.symbol, "tr");
      }
      const diff = toDecimal(b.holding.marketValueTry).minus(toDecimal(a.holding.marketValueTry));
      if (!diff.isZero()) return diff.gt(0) ? 1 : -1;
      return a.holding.symbol.localeCompare(b.holding.symbol, "tr");
    });
  }, [groupingMode, visibleGroups]);

  const flatDailyReport = useMemo(() => {
    if (groupingMode === "category") return null;
    return (
      dailyPerformance ??
      calculatePortfolioDailyPerformance(
        flatHoldings.map((item) => item.holding),
        dailyChanges,
        { displayCurrency, usdTryRate },
      )
    );
  }, [dailyChanges, dailyPerformance, displayCurrency, flatHoldings, groupingMode, usdTryRate]);

  if (openCount === 0) return null;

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
    <div className="kr-market-board" data-testid="holdings-market-list" data-grouping-mode={groupingMode}>
      <div className="kr-market-toolbar">
        {groupingMode === "category" ? (
          allGroups.length > 1 ? (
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
          ) : (
            <div aria-hidden="true" />
          )
        ) : (
          <div className="text-xs font-semibold text-slate-600" data-testid="portfolio-flat-list-caption">
            {groupingMode === "alpha"
              ? "A–Z Sıralı Liste"
              : groupingMode === "share"
                ? "Portföy Payı (%) Sıralı Liste"
                : "Güncel Değere Göre Sıralı Liste"}
          </div>
        )}
        <div className="kr-market-controls flex flex-wrap items-center gap-2">
          {onViewModeChange ? (
            <PortfolioViewSwitch mode={viewMode} onChange={onViewModeChange} />
          ) : null}
          {groupingMode === "category" ? (
            <label className="kr-sort-select-wrap flex items-center gap-2 text-xs font-medium text-slate-600">
              <span className="sr-only">Sıralama</span>
              <select
                data-testid="portfolio-sort-select"
                aria-label="Sıralama ölçütü"
                value={sortBy}
                onChange={(event) => onSort(event.target.value as PortfolioSortKey)}
                className="kr-sort-select input-field min-h-[48px] w-full min-w-[12rem] max-w-full pr-8 text-xs font-semibold"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>

      <div
        role="group"
        aria-label="Sıralama başlıkları"
        data-testid="portfolio-column-header"
        className="kr-sort-strip"
      >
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

      {groupingMode === "category" ? (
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
              rawScopedHoldings={rawScopedHoldings}
              isAllPortfolios={isAllPortfolios}
              sortBy={sortBy}
              onCategoryPortfolioChange={onCategoryPortfolioChange}
              suppressHeaderValue={suppressHeaderValue}
            />
          ))}
        </div>
      ) : (
        <section
          data-testid="portfolio-flat-holdings-list"
          className="kr-market-group overflow-hidden"
        >
          <ul className="kr-holding-list">
            {flatHoldings.map(({ holding, groupLabel }) => (
              <HoldingListRow
                key={holding.id}
                holding={holding}
                groupLabel={groupLabel}
                isSingleInCategory
                totalPortfolioTry={resolvedTotalPortfolioTry}
                usdTryRate={usdTryRate}
                viewMode={viewMode}
                dailyCurrency={flatDailyReport?.currency ?? displayCurrency}
                holdingDaily={flatDailyReport?.byHoldingId.get(holding.id) ?? null}
                safePortfolios={safePortfolios}
                fallbackPortfolioId={fallbackPortfolioId}
                onSelectDetail={onSelectDetail}
                onMoveHoldingPortfolio={onMoveHoldingPortfolio}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
