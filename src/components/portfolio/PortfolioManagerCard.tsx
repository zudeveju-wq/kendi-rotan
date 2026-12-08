"use client";

import React, { useMemo, useState } from "react";
import { tr } from "@/content/tr";
import { MarketRefreshBadge } from "@/components/dashboard/MarketRefreshBadge";
import type { MarketSyncInfo } from "@/components/dashboard/marketPriceSync";
import type {
  HoldingEditPatch,
  HoldingRecord,
  PortfolioTradeSubmitInput,
} from "@/components/dashboard/recordTypes";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import {
  calculatePortfolioDailyPerformance,
  groupPortfolioHoldings,
  toDecimal,
  type AssetClass,
  type AssetHoldingInput,
  type BesContract,
  type BesPendingContribution,
  type DailyDisplayCurrency,
  type PortfolioAllocationSummary,
  type PortfolioDailyPerformanceReport,
  type PortfolioSortKey,
  type TradeSide,
} from "@/core/finance";
import type { BesSettings } from "@/components/dashboard/portfolioStoreDefaults";
import { BesContractsSection } from "./BesContractsSection";
import { ClosedHoldingsList } from "./ClosedHoldingsList";
import { HoldingDetailSheet } from "./HoldingDetailSheet";
import { HoldingsMarketList } from "./HoldingsMarketList";
import { PortfolioAllocationStrip } from "./PortfolioAllocationStrip";
import { TradeEntrySheet } from "./TradeEntrySheet";
import type { PortfolioViewMode } from "./portfolioPresentation";
import type { BesContractsActions } from "./besUiHelpers";
import { useDailyMarketChanges, type DailyChangeIndex } from "./useDailyMarketChanges";

export interface PortfolioManagerCardProps {
  holdings: HoldingRecord[];
  usdTryRate: string;
  marketSyncInfo?: MarketSyncInfo;
  onRefreshMarketPrices?: () => void | Promise<void>;
  onAddHolding?: (input: Omit<AssetHoldingInput, "id">) => void;
  onRecordTrade?: (input: PortfolioTradeSubmitInput) => void;
  onDeleteTrade?: (holdingId: string, tradeId: string) => void;
  onRemoveHolding: (id: string) => void;
  onUpdateHolding: (id: string, patch: HoldingEditPatch) => void;
  onOpenChart?: (symbol: string) => void;
  allocation?: PortfolioAllocationSummary;
  besContracts?: readonly BesContract[];
  besPendingContributions?: readonly BesPendingContribution[];
  besSettings?: BesSettings;
  besActions?: BesContractsActions;
  displayCurrency?: DailyDisplayCurrency;
  dailyChanges?: DailyChangeIndex;
  dailyPerformance?: PortfolioDailyPerformanceReport;
}

/**
 * Kategoriye gore gruplu portfoy ekrani:
 * yatay kategori filtre cipleri, siralama secici, satir ici SVG mini sparkline
 * ve varlik satirina tiklaninca WAC + Gerceklesen K/Z detay gorunumu.
 */
export function PortfolioManagerCard({
  holdings,
  usdTryRate,
  marketSyncInfo,
  onRefreshMarketPrices,
  onAddHolding,
  onRecordTrade,
  onDeleteTrade,
  onRemoveHolding,
  onUpdateHolding,
  onOpenChart,
  allocation,
  besContracts = [],
  besPendingContributions = [],
  besSettings,
  besActions,
  displayCurrency = "TRY",
  dailyChanges: externalDailyChanges,
  dailyPerformance: externalDailyPerformance,
}: PortfolioManagerCardProps) {
  const [tradeSheetState, setTradeSheetState] = useState<{
    open: boolean;
    holdingId?: string;
    side: TradeSide;
  }>({ open: false, side: "buy" });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<AssetClass | "ALL">("ALL");
  const [sortBy, setSortBy] = useState<PortfolioSortKey>("value_desc");
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<PortfolioViewMode>("value");
  const dailyChanges = useDailyMarketChanges(
    holdings,
    marketSyncInfo?.lastUpdatedAt ?? marketSyncInfo?.statusMessage ?? null,
    externalDailyChanges,
  );
  const dailyPerformance = useMemo(
    () =>
      externalDailyPerformance ??
      calculatePortfolioDailyPerformance(holdings, dailyChanges, { displayCurrency, usdTryRate }),
    [dailyChanges, displayCurrency, externalDailyPerformance, holdings, usdTryRate],
  );

  const allGroups = useMemo(
    () => groupPortfolioHoldings(holdings, { sortBy, categoryFilter: "ALL" }),
    [holdings, sortBy],
  );

  const visibleGroups = useMemo(() => {
    if (categoryFilter === "ALL") return allGroups;
    const filtered = allGroups.filter((g) => g.assetClass === categoryFilter);
    return filtered.length > 0 ? filtered : allGroups;
  }, [allGroups, categoryFilter]);

  const handleCategoryFilter = (next: AssetClass | "ALL") => {
    setCategoryFilter(next);
    if (next !== "ALL") {
      setExpandedMap((prev) => ({ ...prev, [next]: true }));
    }
  };

  const openCount = useMemo(
    () => allGroups.reduce((acc, g) => acc + g.holdingCount, 0),
    [allGroups],
  );

  const totalPortfolioTry = useMemo(
    () =>
      allocation?.totalValueTry ??
      allGroups
        .reduce((acc, g) => acc.plus(toDecimal(g.totalValueTry)), toDecimal("0"))
        .toFixed(2),
    [allGroups, allocation?.totalValueTry],
  );

  const toggleGroup = (assetClass: AssetClass) => {
    setExpandedMap((prev) => ({ ...prev, [assetClass]: !Boolean(prev[assetClass]) }));
  };

  const closedHoldings = useMemo(
    () =>
      holdings.filter((item) => {
        try {
          return toDecimal(item.quantity).lte(0);
        } catch {
          return false;
        }
      }),
    [holdings],
  );

  const detailHolding = holdings.find((item) => item.id === detailId) ?? null;
  const editingHolding = holdings.find((item) => item.id === editingId) ?? null;
  const presetTradeHolding = tradeSheetState.holdingId
    ? holdings.find((item) => item.id === tradeSheetState.holdingId) ?? null
    : null;

  const handleTradeSubmit = (input: PortfolioTradeSubmitInput) => {
    setActionError(null);
    if (onRecordTrade) {
      onRecordTrade(input);
      return;
    }
    if (onAddHolding && input.side === "buy") {
      const qtyDec = toDecimal(input.quantity);
      const priceDec = toDecimal(input.unitPrice);
      const fxDec = toDecimal(input.fxAtTradeDate);
      const costTry = (
        input.currency === "USD" ? qtyDec.mul(priceDec).mul(fxDec) : qtyDec.mul(priceDec)
      ).toFixed(2);
      onAddHolding({
        symbol: input.symbol,
        name: input.name || input.symbol,
        assetClass: input.assetClass,
        subType: input.subType,
        currency: input.currency,
        quantity: input.quantity,
        costTry,
        marketValueTry: costTry,
      });
    }
  };

  const handleDeleteTrade = (holdingId: string, tradeId: string) => {
    setActionError(null);
    try {
      onDeleteTrade?.(holdingId, tradeId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : tr.errors.tradeDeleteFailed);
    }
  };

  return (
    <>
    <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {tr.portfolio.titlePrefix} ({openCount})
          </h2>
          <p className="text-xs text-slate-500">
            {tr.portfolio.subtitle}
          </p>
        </div>

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          {onRefreshMarketPrices ? (
            <MarketRefreshBadge
              statusMessage={marketSyncInfo?.statusMessage ?? null}
              loading={Boolean(marketSyncInfo?.loading)}
              onRefresh={onRefreshMarketPrices}
            />
          ) : null}

          <button
            type="button"
            data-testid="open-trade-entry-button"
            onClick={() => setTradeSheetState({ open: true, side: "buy" })}
            className="kr-btn-primary kr-desktop-only min-h-[48px] min-w-[48px] items-center justify-center hidden md:inline-flex"
          >
            {tr.portfolio.addTradeBtn}
          </button>
        </div>
      </div>

      {allocation && categoryFilter === "ALL" ? (
        <PortfolioAllocationStrip
          summary={allocation}
          selectedAssetClass={null}
          onSelectAssetClass={(assetClass) => handleCategoryFilter(assetClass ?? "ALL")}
        />
      ) : null}

      {actionError ? <p className="kr-alert-error">{actionError}</p> : null}

      {tradeSheetState.open ? (
        <TradeEntrySheet
          holdings={holdings}
          usdTryRate={usdTryRate}
          presetHolding={presetTradeHolding}
          initialSide={tradeSheetState.side}
          besContracts={besContracts}
          besActions={besActions}
          onClose={() => setTradeSheetState({ open: false, side: "buy" })}
          onSubmitTrade={handleTradeSubmit}
        />
      ) : null}

      {openCount === 0 ? (
        <EmptyStateCard
          testId="portfolio-empty-state"
          title={tr.emptyStates.portfolioTitle}
          description={`${tr.emptyStates.portfolioHintPrefix} ${tr.emptyStates.portfolioHintAction} ${tr.emptyStates.portfolioHintSuffix}`}
          actionLabel={tr.emptyStates.portfolioCta}
          onAction={() => setTradeSheetState({ open: true, side: "buy" })}
          actionTestId="portfolio-empty-add-btn"
        />
      ) : (
        <HoldingsMarketList
          allGroups={allGroups}
          visibleGroups={visibleGroups}
          openCount={openCount}
          categoryFilter={categoryFilter}
          onCategoryFilter={handleCategoryFilter}
          sortBy={sortBy}
          onSort={setSortBy}
          isExpanded={(assetClass) => Boolean(expandedMap[assetClass])}
          onToggle={toggleGroup}
          onSelectDetail={setDetailId}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          usdTryRate={usdTryRate}
          totalPortfolioTry={totalPortfolioTry}
          besContracts={besContracts}
          dailyChanges={dailyChanges}
          displayCurrency={displayCurrency}
          dailyPerformance={dailyPerformance}
        />
      )}

      <ClosedHoldingsList
        holdings={closedHoldings}
        onSelectDetail={setDetailId}
        onRemove={onRemoveHolding}
      />

      {detailHolding ? (
        <HoldingDetailSheet
          holding={detailHolding}
          usdTryRate={usdTryRate}
          totalPortfolioTry={totalPortfolioTry}
          onClose={() => setDetailId(null)}
          onAddTrade={(side) => {
            const targetId = detailHolding.id;
            setDetailId(null);
            setTradeSheetState({ open: true, holdingId: targetId, side });
          }}
          onEditHolding={() => {
            const targetId = detailHolding.id;
            setDetailId(null);
            setEditingId(targetId);
          }}
          onDeleteHolding={() => onRemoveHolding(detailHolding.id)}
          onDeleteTrade={
            onDeleteTrade ? (tradeId) => handleDeleteTrade(detailHolding.id, tradeId) : undefined
          }
          onOpenChart={
            onOpenChart
              ? (symbol) => {
                  setDetailId(null);
                  onOpenChart(symbol);
                }
              : undefined
          }
        />
      ) : null}

      {editingHolding ? (
        <HoldingEditSheet
          holding={editingHolding}
          usdTryRate={usdTryRate}
          onClose={() => setEditingId(null)}
          onSave={(patch) => onUpdateHolding(editingHolding.id, patch)}
        />
      ) : null}
    </section>

    {besActions ? (
      <BesContractsSection
        contracts={besContracts}
        pendingContributions={besPendingContributions}
        holdings={holdings}
        besSettings={besSettings}
        actions={besActions}
      />
    ) : null}
    </>
  );
}
