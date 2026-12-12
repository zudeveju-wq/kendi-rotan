"use client";

import React, { useMemo, useState } from "react";
import { tr } from "@/content/tr";
import { MarketRefreshBadge } from "@/components/dashboard/MarketRefreshBadge";
import type { MarketSyncInfo } from "@/components/dashboard/marketPriceSync";
import type {
  HoldingEditPatch, HoldingRecord, PortfolioTradeEditPatch, PortfolioTradeSubmitInput,
} from "@/components/dashboard/recordTypes";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import {
  calculateBesNetWorthBreakdown, calculatePortfolioDailyPerformance, consolidateHoldingsBySymbol,
  createAssetHolding, filterHoldingsByPortfolio, groupPortfolioHoldings, PORTFOLIO_FILTER_ALL,
  resolveFallbackPortfolioId, sanitizeCustomPortfolios, summarizeAssetAllocation, toDecimal,
  type AssetClass, type AssetHoldingInput, type BesContract, type BesPendingContribution,
  type ConsolidatedHolding, type CustomPortfolio, type DailyDisplayCurrency,
  type PortfolioAllocationSummary, type PortfolioDailyPerformanceReport,
  type PortfolioFilterId, type PortfolioSortKey, type TradeSide,
} from "@/core/finance";
import type { BesSettings } from "@/components/dashboard/portfolioStoreDefaults";
import { BesContractsSection } from "./BesContractsSection";
import { ClosedHoldingsList } from "./ClosedHoldingsList";
import { CustomPortfolioBar, type PortfolioBarActionMode } from "./CustomPortfolioBar";
import { HoldingDetailSheet } from "./HoldingDetailSheet";
import { HoldingsMarketList } from "./HoldingsMarketList";
import { PortfolioAllocationStrip } from "./PortfolioAllocationStrip";
import { PortfolioBesGrossBanner } from "./PortfolioBesGrossBanner";
import { PortfolioHeaderMenu } from "./PortfolioHeaderMenu";
import type { PortfolioGroupingMode } from "./PortfolioSelectorSheet";
import { TradeEntrySheet } from "./TradeEntrySheet";
import type { PortfolioViewMode } from "./portfolioPresentation";
import type { BesContractsActions } from "./besUiHelpers";
import { buildAllocationStripModel, type CategoryPortfolioSelection } from "./allocationChartHelpers";
import { useDailyMarketChanges, type DailyChangeIndex } from "./useDailyMarketChanges";

export interface PortfolioManagerCardProps {
  holdings: HoldingRecord[];
  usdTryRate: string;
  marketSyncInfo?: MarketSyncInfo;
  onRefreshMarketPrices?: () => void | Promise<void>;
  onRefreshHistoricalFx?: (holdingId?: string) => void | Promise<unknown>;
  onAddHolding?: (input: Omit<AssetHoldingInput, "id"> & { portfolioId?: string }) => void;
  onRecordTrade?: (input: PortfolioTradeSubmitInput) => void;
  onUpdateTrade?: (holdingId: string, tradeId: string, patch: PortfolioTradeEditPatch) => void;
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
  portfolios?: readonly CustomPortfolio[];
  activePortfolioId?: PortfolioFilterId;
  onSelectPortfolio?: (id: PortfolioFilterId) => void;
  onCreatePortfolio?: (name: string) => CustomPortfolio | void;
  onRenamePortfolio?: (portfolioId: string, nextName: string) => void;
  onDeletePortfolio?: (portfolioId: string, targetPortfolioId?: string, options?: { deleteHoldings?: boolean }) => void;
  onClearPortfolio?: (portfolioId: string) => void;
  onMoveHoldingPortfolio?: (holdingId: string, targetPortfolioId: string) => void;
}

export function PortfolioManagerCard({
  holdings, usdTryRate, marketSyncInfo, onRefreshMarketPrices, onRefreshHistoricalFx,
  onAddHolding, onRecordTrade, onUpdateTrade, onDeleteTrade, onRemoveHolding, onUpdateHolding,
  onOpenChart, allocation, besContracts = [], besPendingContributions = [], besSettings, besActions,
  displayCurrency = "TRY", dailyChanges: externalDailyChanges, dailyPerformance: externalDailyPerformance,
  portfolios: rawPortfolios, activePortfolioId: controlledPortfolioId, onSelectPortfolio,
  onCreatePortfolio, onRenamePortfolio, onDeletePortfolio, onClearPortfolio, onMoveHoldingPortfolio,
}: PortfolioManagerCardProps) {
  const [localPortfolioId, setLocalPortfolioId] = useState<PortfolioFilterId>(PORTFOLIO_FILTER_ALL);
  const safePortfolios = useMemo(() => sanitizeCustomPortfolios(rawPortfolios), [rawPortfolios]);
  const rawActiveId = controlledPortfolioId ?? localPortfolioId;
  const activePortfolioId: PortfolioFilterId =
    rawActiveId === PORTFOLIO_FILTER_ALL || safePortfolios.some((p) => p.id === rawActiveId)
      ? rawActiveId
      : PORTFOLIO_FILTER_ALL;
  const handleSelectPortfolio = (next: PortfolioFilterId) => {
    setCategoryPortfolioFilter(null);
    if (onSelectPortfolio) onSelectPortfolio(next);
    else setLocalPortfolioId(next);
  };
  const scopedHoldings = useMemo(
    () => filterHoldingsByPortfolio(holdings, safePortfolios, activePortfolioId),
    [activePortfolioId, holdings, safePortfolios],
  );
  const defaultTradePortfolioId =
    activePortfolioId !== PORTFOLIO_FILTER_ALL
      ? activePortfolioId
      : resolveFallbackPortfolioId(safePortfolios);
  const [tradeSheetState, setTradeSheetState] = useState<{ open: boolean; holdingId?: string; side: TradeSide }>({ open: false, side: "buy" });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailIndividualMode, setDetailIndividualMode] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<AssetClass | "ALL">("ALL");
  const [categoryPortfolioFilter, setCategoryPortfolioFilter] = useState<CategoryPortfolioSelection | null>(null);
  const [sortBy, setSortBy] = useState<PortfolioSortKey>("value_desc");
  const [groupingMode, setGroupingMode] = useState<PortfolioGroupingMode>("category");
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<PortfolioViewMode>("value");
  const [refreshingHistoricalFx, setRefreshingHistoricalFx] = useState(false);
  const [barAction, setBarAction] = useState<{ mode: Exclude<PortfolioBarActionMode, "idle">; nonce: number } | null>(null);

  const triggerBarAction = (mode: Exclude<PortfolioBarActionMode, "idle">) => {
    setBarAction((prev) => ({ mode, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  const hasAnyTrades = useMemo(() => holdings.some((h) => (h.trades?.length ?? 0) > 0), [holdings]);
  const handleRefreshHistoricalFx = (holdingId?: string) => {
    if (!onRefreshHistoricalFx || refreshingHistoricalFx) return;
    setRefreshingHistoricalFx(true);
    return Promise.resolve(onRefreshHistoricalFx(holdingId)).finally(() => setRefreshingHistoricalFx(false));
  };

  const dailyChanges = useDailyMarketChanges(
    holdings,
    marketSyncInfo?.lastUpdatedAt ?? marketSyncInfo?.statusMessage ?? null,
    externalDailyChanges,
  );
  const isAllPortfolios = activePortfolioId === PORTFOLIO_FILTER_ALL;
  const consolidatedHoldings = useMemo(
    () => (isAllPortfolios ? consolidateHoldingsBySymbol(scopedHoldings) : []),
    [isAllPortfolios, scopedHoldings],
  );
  const hasConsolidatedRows = consolidatedHoldings.some((item) => item.isConsolidated);
  const dailyPerformance = useMemo(
    () =>
      isAllPortfolios && !hasConsolidatedRows && externalDailyPerformance
        ? externalDailyPerformance
        : calculatePortfolioDailyPerformance(
            isAllPortfolios ? consolidatedHoldings : scopedHoldings,
            dailyChanges,
            { displayCurrency, usdTryRate },
          ),
    [consolidatedHoldings, dailyChanges, displayCurrency, externalDailyPerformance, hasConsolidatedRows, isAllPortfolios, scopedHoldings, usdTryRate],
  );

  const allGroups = useMemo(
    () => groupPortfolioHoldings(scopedHoldings, { sortBy, categoryFilter: "ALL", consolidateBySymbol: isAllPortfolios }),
    [isAllPortfolios, scopedHoldings, sortBy],
  );

  const visibleGroups = useMemo(() => {
    if (categoryFilter === "ALL") return allGroups;
    const filtered = allGroups.filter((g) => g.assetClass === categoryFilter);
    return filtered.length > 0 ? filtered : allGroups;
  }, [allGroups, categoryFilter]);

  const handleCategoryFilter = (next: AssetClass | "ALL") => {
    setCategoryFilter(next);
    setCategoryPortfolioFilter((prev) => (prev && prev.assetClass === next ? prev : null));
    if (next !== "ALL") setExpandedMap((prev) => ({ ...prev, [next]: true }));
  };
  const handleGroupingModeChange = (next: PortfolioGroupingMode) => {
    setGroupingMode(next);
    if (next === "alpha") setSortBy("symbol_asc");
    else if (next === "value" || next === "share") setSortBy("value_desc");
  };

  const openCount = useMemo(() => allGroups.reduce((acc, g) => acc + g.holdingCount, 0), [allGroups]);
  const scopedAllocation = useMemo(() => {
    if (activePortfolioId === PORTFOLIO_FILTER_ALL) return allocation;
    const openModels = scopedHoldings
      .filter((h) => { try { return toDecimal(h.quantity).gt(0); } catch { return false; } })
      .map((h) => createAssetHolding(h));
    return summarizeAssetAllocation(openModels);
  }, [activePortfolioId, allocation, scopedHoldings]);
  const activePortfolioName = activePortfolioId === PORTFOLIO_FILTER_ALL
    ? null : (safePortfolios.find((p) => p.id === activePortfolioId)?.name ?? null);
  const stripModel = useMemo(() => buildAllocationStripModel({
    summary: scopedAllocation, scopedHoldings, categoryFilter,
    activePortfolioName, categoryPortfolioFilter, portfolios: safePortfolios,
  }), [activePortfolioName, categoryFilter, categoryPortfolioFilter, safePortfolios, scopedAllocation, scopedHoldings]);
  const totalPortfolioTry = useMemo(
    () => scopedAllocation?.totalValueTry ?? allGroups.reduce((acc, g) => acc.plus(toDecimal(g.totalValueTry)), toDecimal("0")).toFixed(2),
    [allGroups, scopedAllocation?.totalValueTry],
  );
  const scopedBesBreakdown = useMemo(
    () => calculateBesNetWorthBreakdown(scopedHoldings, { tenureYears: besSettings?.tenureYears, isRetired: besSettings?.isRetired, besContracts }),
    [besContracts, besSettings?.isRetired, besSettings?.tenureYears, scopedHoldings],
  );
  const toggleGroup = (assetClass: AssetClass) => {
    setExpandedMap((prev) => ({ ...prev, [assetClass]: !Boolean(prev[assetClass]) }));
  };
  const closedHoldings = useMemo(
    () => scopedHoldings.filter((item) => { try { return toDecimal(item.quantity).lte(0); } catch { return false; } }),
    [scopedHoldings],
  );

  const detailConsolidated: ConsolidatedHolding<HoldingRecord> | null =
    isAllPortfolios && !detailIndividualMode && detailId
      ? consolidatedHoldings.find((item) => item.id === detailId) ?? null
      : null;
  const detailHolding = detailConsolidated ?? holdings.find((item) => item.id === detailId) ?? null;
  const detailBreakdown = detailConsolidated?.constituentHoldings;
  const isConsolidatedDetail = Boolean(detailBreakdown && detailBreakdown.length > 1);
  const { tradeOwnerMap, tradePortfolioNames } = useMemo(() => {
    const ownerMap = new Map<string, string>();
    const portfolioNames: Record<string, string> = {};
    if (!detailBreakdown || detailBreakdown.length <= 1) {
      return { tradeOwnerMap: ownerMap, tradePortfolioNames: portfolioNames };
    }
    const fallbackId = safePortfolios.length > 0 ? resolveFallbackPortfolioId(safePortfolios) : undefined;
    for (const item of detailBreakdown) {
      const pfId =
        item.portfolioId && safePortfolios.some((p) => p.id === item.portfolioId)
          ? item.portfolioId
          : fallbackId;
      const pfName = pfId ? safePortfolios.find((p) => p.id === pfId)?.name : undefined;
      for (const t of item.trades ?? []) {
        ownerMap.set(t.id, item.id);
        if (pfName) portfolioNames[t.id] = pfName;
      }
    }
    return { tradeOwnerMap: ownerMap, tradePortfolioNames: portfolioNames };
  }, [detailBreakdown, safePortfolios]);

  const handleRefreshDetailHistoricalFx = () => {
    if (!onRefreshHistoricalFx || refreshingHistoricalFx || !detailHolding) return;
    if (!isConsolidatedDetail || !detailBreakdown) {
      return handleRefreshHistoricalFx(detailHolding.id);
    }
    const targets = detailBreakdown.filter((item) => (item.trades?.length ?? 0) > 0);
    if (targets.length === 0) return;
    setRefreshingHistoricalFx(true);
    return targets
      .reduce<Promise<unknown>>(
        (chain, item) => chain.then(() => Promise.resolve(onRefreshHistoricalFx(item.id))),
        Promise.resolve(),
      )
      .finally(() => setRefreshingHistoricalFx(false));
  };

  const openDetail = (id: string) => { setDetailIndividualMode(false); setDetailId(id); };
  const editingHolding = holdings.find((item) => item.id === editingId) ?? null;
  const presetTradeHolding = tradeSheetState.holdingId
    ? holdings.find((item) => item.id === tradeSheetState.holdingId) ?? null
    : null;

  const handleTradeSubmit = (input: PortfolioTradeSubmitInput) => {
    setActionError(null);
    if (onRecordTrade) { onRecordTrade(input); return; }
    if (onAddHolding && input.side === "buy") {
      const base = toDecimal(input.quantity).mul(toDecimal(input.unitPrice));
      const costTry = (input.currency === "USD" ? base.mul(toDecimal(input.fxAtTradeDate)) : base).toFixed(2);
      onAddHolding({
        symbol: input.symbol, name: input.name || input.symbol, assetClass: input.assetClass,
        subType: input.subType, currency: input.currency, quantity: input.quantity, costTry, marketValueTry: costTry,
      });
    }
  };

  const handleDeleteTrade = (holdingId: string, tradeId: string) => {
    setActionError(null);
    try { onDeleteTrade?.(holdingId, tradeId); } catch (err) {
      setActionError(err instanceof Error ? err.message : tr.errors.tradeDeleteFailed);
    }
  };

  return (
    <>
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">
              {tr.portfolio.titlePrefix} ({openCount})
            </h2>
            <p className="text-xs text-slate-500">{tr.portfolio.subtitle}</p>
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
              className="kr-btn-primary kr-desktop-only hidden min-h-[48px] min-w-[48px] items-center justify-center md:inline-flex"
            >
              {tr.portfolio.addTradeBtn}
            </button>
            <PortfolioHeaderMenu
              isAllPortfolios={isAllPortfolios} hasAnyTrades={hasAnyTrades}
              hasScopedHoldings={scopedHoldings.length > 0} canDeleteActive={safePortfolios.length > 1}
              refreshingHistoricalFx={refreshingHistoricalFx}
              onRefreshHistoricalFx={onRefreshHistoricalFx ? () => void handleRefreshHistoricalFx() : undefined}
              onTriggerPortfolioAction={triggerBarAction}
              hasCreatePortfolio={Boolean(onCreatePortfolio)} hasRenamePortfolio={Boolean(onRenamePortfolio)}
              hasClearPortfolio={Boolean(onClearPortfolio)} hasDeletePortfolio={Boolean(onDeletePortfolio)}
            />
          </div>
        </div>

        <CustomPortfolioBar
          portfolios={safePortfolios}
          holdings={holdings}
          activePortfolioId={activePortfolioId}
          onSelectPortfolio={handleSelectPortfolio}
          groupingMode={groupingMode}
          onGroupingModeChange={handleGroupingModeChange}
          categoryFilter={categoryFilter}
          onCategoryFilterChange={handleCategoryFilter}
          externalAction={barAction}
          onCreatePortfolio={onCreatePortfolio}
          onRenamePortfolio={onRenamePortfolio}
          onDeletePortfolio={onDeletePortfolio}
          onClearPortfolio={onClearPortfolio}
        />

        <PortfolioBesGrossBanner besBreakdown={scopedBesBreakdown} />

        {groupingMode === "category" && stripModel ? <PortfolioAllocationStrip model={stripModel} /> : null}

        {actionError ? <p className="kr-alert-error">{actionError}</p> : null}

        {tradeSheetState.open ? (
          <TradeEntrySheet
            holdings={holdings} usdTryRate={usdTryRate} presetHolding={presetTradeHolding}
            initialSide={tradeSheetState.side} besContracts={besContracts} besActions={besActions}
            portfolios={safePortfolios} defaultPortfolioId={defaultTradePortfolioId}
            onClose={() => setTradeSheetState({ open: false, side: "buy" })}
            onSubmitTrade={handleTradeSubmit}
          />
        ) : null}

        {openCount === 0 ? (
          <EmptyStateCard
            testId="portfolio-empty-state"
            title={activePortfolioId === PORTFOLIO_FILTER_ALL ? tr.emptyStates.portfolioTitle : tr.customPortfolios.emptyPortfolioTitle}
            description={activePortfolioId === PORTFOLIO_FILTER_ALL ? `${tr.emptyStates.portfolioHintPrefix} ${tr.emptyStates.portfolioHintAction} ${tr.emptyStates.portfolioHintSuffix}` : tr.customPortfolios.emptyPortfolioHint}
            actionLabel={tr.emptyStates.portfolioCta}
            onAction={() => setTradeSheetState({ open: true, side: "buy" })}
            actionTestId="portfolio-empty-add-btn"
          />
        ) : (
          <HoldingsMarketList
            allGroups={allGroups} visibleGroups={visibleGroups} openCount={openCount}
            groupingMode={groupingMode} categoryFilter={categoryFilter} onCategoryFilter={handleCategoryFilter}
            sortBy={sortBy} onSort={setSortBy} isExpanded={(assetClass) => Boolean(expandedMap[assetClass])}
            onToggle={toggleGroup} onSelectDetail={openDetail} viewMode={viewMode} onViewModeChange={setViewMode}
            usdTryRate={usdTryRate} totalPortfolioTry={totalPortfolioTry} besContracts={besContracts}
            dailyChanges={dailyChanges} displayCurrency={displayCurrency} dailyPerformance={dailyPerformance}
            portfolios={safePortfolios} onMoveHoldingPortfolio={onMoveHoldingPortfolio}
            rawScopedHoldings={scopedHoldings} isAllPortfolios={isAllPortfolios}
            onCategoryPortfolioChange={(_, sel) => setCategoryPortfolioFilter(sel)}
          />
        )}

        <ClosedHoldingsList holdings={closedHoldings} onSelectDetail={openDetail} onRemove={onRemoveHolding} />

        {detailHolding ? (
          <HoldingDetailSheet
            holding={detailHolding} usdTryRate={usdTryRate} totalPortfolioTry={totalPortfolioTry} holdingDaily={dailyPerformance.byHoldingId.get(detailHolding.id) ?? null} dailyByHoldingId={dailyPerformance.byHoldingId}
            onClose={() => { setDetailId(null); setDetailIndividualMode(false); }}
            onAddTrade={(side) => { const targetId = detailHolding.id; setDetailId(null); setTradeSheetState({ open: true, holdingId: targetId, side }); }}
            onEditHolding={!isConsolidatedDetail ? () => { const targetId = detailHolding.id; setDetailId(null); setEditingId(targetId); } : undefined}
            onDeleteHolding={!isConsolidatedDetail ? () => onRemoveHolding(detailHolding.id) : undefined}
            onUpdateTrade={onUpdateTrade ? (tradeId, patch) => onUpdateTrade(tradeOwnerMap.get(tradeId) ?? detailHolding.id, tradeId, patch) : undefined}
            onDeleteTrade={onDeleteTrade ? (tradeId) => handleDeleteTrade(tradeOwnerMap.get(tradeId) ?? detailHolding.id, tradeId) : undefined}
            onRefreshHistoricalFx={onRefreshHistoricalFx ? handleRefreshDetailHistoricalFx : undefined}
            refreshingHistoricalFx={refreshingHistoricalFx}
            onOpenChart={onOpenChart}
            portfolios={safePortfolios}
            onMovePortfolio={onMoveHoldingPortfolio && !isConsolidatedDetail ? (targetPortfolioId) => onMoveHoldingPortfolio(detailHolding.id, targetPortfolioId) : undefined}
            portfolioBreakdown={detailBreakdown}
            isConsolidated={isConsolidatedDetail}
            tradePortfolioNames={isConsolidatedDetail ? tradePortfolioNames : undefined}
            onSelectBreakdownHolding={(id) => { setDetailIndividualMode(true); setDetailId(id); }}
          />
        ) : null}

        {editingHolding ? (
          <HoldingEditSheet
            holding={editingHolding} usdTryRate={usdTryRate}
            onClose={() => setEditingId(null)} onSave={(patch) => onUpdateHolding(editingHolding.id, patch)}
          />
        ) : null}
      </section>

      {besActions ? (
        <BesContractsSection
          contracts={besContracts} pendingContributions={besPendingContributions}
          holdings={holdings} besSettings={besSettings} actions={besActions}
        />
      ) : null}
    </>
  );
}
