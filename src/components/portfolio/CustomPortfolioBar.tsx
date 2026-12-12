"use client";

import React, { useEffect, useMemo, useState } from "react";
import Decimal from "decimal.js";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { tr } from "@/content/tr";
import { CreatePortfolioSheet } from "./CreatePortfolioSheet";
import { PortfolioActionPanels } from "./PortfolioActionPanels";
import {
  PORTFOLIO_GROUPING_OPTIONS,
  PortfolioSelectorSheet,
  type PortfolioGroupingMode,
} from "./PortfolioSelectorSheet";
import {
  ASSET_CLASS_LABELS,
  filterHoldingsByPortfolio,
  PORTFOLIO_FILTER_ALL,
  summarizeCustomPortfolios,
  toDecimal,
  type AssetClass,
  type BesNetWorthBreakdown,
  type CustomPortfolio,
  type PortfolioFilterId,
  type PortfolioTaggedHolding,
} from "@/core/finance";

export type PortfolioBarActionMode = "idle" | "create" | "rename" | "delete" | "clear";

export interface CustomPortfolioBarProps {
  portfolios: readonly CustomPortfolio[];
  holdings: readonly PortfolioTaggedHolding[];
  activePortfolioId: PortfolioFilterId;
  onSelectPortfolio: (id: PortfolioFilterId) => void;
  groupingMode?: PortfolioGroupingMode;
  onGroupingModeChange?: (mode: PortfolioGroupingMode) => void;
  categoryFilter?: AssetClass | "ALL";
  onCategoryFilterChange?: (cat: AssetClass | "ALL") => void;
  externalAction?: { mode: Exclude<PortfolioBarActionMode, "idle">; nonce: number } | null;
  onCreatePortfolio?: (name: string) => CustomPortfolio | void;
  onRenamePortfolio?: (portfolioId: string, nextName: string) => void;
  onDeletePortfolio?: (
    portfolioId: string,
    targetPortfolioId?: string,
    options?: { deleteHoldings?: boolean },
  ) => void;
  onClearPortfolio?: (portfolioId: string) => void;
  summaryOverride?: { totalTry: string; pnlTry: string; pnlPct: string } | null;
  besBreakdown?: BesNetWorthBreakdown | null;
  positionCount?: number;
}

export function CustomPortfolioBar({
  portfolios,
  holdings,
  activePortfolioId,
  onSelectPortfolio,
  groupingMode = "category",
  onGroupingModeChange,
  categoryFilter = "ALL",
  onCategoryFilterChange,
  externalAction,
  onCreatePortfolio,
  onRenamePortfolio,
  onDeletePortfolio,
  onClearPortfolio,
  summaryOverride = null,
  besBreakdown = null,
  positionCount,
}: CustomPortfolioBarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useState<PortfolioBarActionMode>("idle");
  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [deleteTargetId, setDeleteTargetId] = useState("");
  const [deleteMode, setDeleteMode] = useState<"move" | "delete_holdings">("move");
  const [error, setError] = useState<string | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();

  const summaries = useMemo(() => summarizeCustomPortfolios(holdings, portfolios), [holdings, portfolios]);
  const grandTotalTry = useMemo(
    () => summaries.reduce((acc, item) => acc.plus(toDecimal(item.totalValueTry)), toDecimal("0")).toFixed(2),
    [summaries],
  );
  const grandPnl = useMemo(() => {
    const totalCost = summaries.reduce((acc, item) => acc.plus(toDecimal(item.totalCostTry)), new Decimal(0));
    const totalPnl = summaries.reduce((acc, item) => acc.plus(toDecimal(item.pnlTry)), new Decimal(0));
    const pct = totalCost.gt(0)
      ? totalPnl.div(totalCost).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
      : "0.00";
    return { pnlTry: totalPnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2), pnlPct: pct };
  }, [summaries]);

  const activePortfolio =
    activePortfolioId === PORTFOLIO_FILTER_ALL
      ? null
      : portfolios.find((item) => item.id === activePortfolioId) ?? null;
  const renameTargetPortfolio = renameTargetId
    ? portfolios.find((item) => item.id === renameTargetId) ?? activePortfolio
    : activePortfolio;
  const activeSummary = activePortfolio
    ? summaries.find((item) => item.id === activePortfolio.id) ?? null
    : null;
  const activeTotalHoldingCount = useMemo(() => {
    if (!activePortfolio) return 0;
    return filterHoldingsByPortfolio(holdings, portfolios, activePortfolio.id).filter((item) => {
      try { return toDecimal(item.quantity).gt(0); } catch { return false; }
    }).length;
  }, [activePortfolio, holdings, portfolios]);
  const otherPortfolios = useMemo(
    () => (activePortfolio ? portfolios.filter((item) => item.id !== activePortfolio.id) : []),
    [activePortfolio, portfolios],
  );

  useEffect(() => {
    if (!externalAction) return;
    setError(null);
    if (externalAction.mode === "create") {
      setNameDraft("");
      setMode("create");
    } else if (externalAction.mode === "rename" && activePortfolio) {
      setRenameTargetId(activePortfolio.id);
      setNameDraft(activePortfolio.name);
      setMode("rename");
    } else if (externalAction.mode === "clear" && activePortfolio && activeTotalHoldingCount > 0) {
      setMode("clear");
    } else if (externalAction.mode === "delete" && activePortfolio && otherPortfolios.length > 0) {
      setDeleteMode("move");
      setDeleteTargetId(otherPortfolios[0]?.id ?? "");
      setMode("delete");
    }
  }, [activePortfolio, activeTotalHoldingCount, externalAction, otherPortfolios]);

  const resetForm = () => {
    setMode("idle");
    setRenameTargetId(null);
    setNameDraft("");
    setDeleteMode("move");
    setError(null);
  };

  const handleRenameSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const target = renameTargetPortfolio ?? activePortfolio;
    if (!target) return;
    setError(null);
    try {
      runGuarded(() => {
        onRenamePortfolio?.(target.id, nameDraft);
        resetForm();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portföy adı değiştirilemedi.");
    }
  };

  const handleDeleteConfirm = () => {
    if (!activePortfolio) return;
    setError(null);
    try {
      runGuarded(() => {
        const target =
          deleteTargetId && otherPortfolios.some((item) => item.id === deleteTargetId)
            ? deleteTargetId
            : otherPortfolios[0]?.id;
        onDeletePortfolio?.(
          activePortfolio.id,
          target,
          deleteMode === "delete_holdings" ? { deleteHoldings: true } : undefined,
        );
        onSelectPortfolio(PORTFOLIO_FILTER_ALL);
        resetForm();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portföy silinemedi.");
    }
  };

  const handleClearConfirm = () => {
    if (!activePortfolio) return;
    setError(null);
    try {
      runGuarded(() => {
        onClearPortfolio?.(activePortfolio.id);
        resetForm();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portföy boşaltılamadı.");
    }
  };

  const hasUnvestedBes =
    !summaryOverride && Boolean(besBreakdown && toDecimal(besBreakdown.unvestedStateContributionTry).gt(0));
  const selectedName = activePortfolio ? activePortfolio.name : tr.customPortfolios.allLabel;
  const selectedTotalTry =
    summaryOverride?.totalTry ??
    (hasUnvestedBes && besBreakdown ? besBreakdown.netVestedPortfolioTry : activeSummary?.totalValueTry ?? grandTotalTry);
  const selectedPnlTry = summaryOverride?.pnlTry ?? activeSummary?.pnlTry ?? grandPnl.pnlTry;
  const selectedPnlPct = summaryOverride?.pnlPct ?? activeSummary?.pnlPct ?? grandPnl.pnlPct;
  const isSelectedPnlPositive = toDecimal(selectedPnlTry).gte(0);
  const activeGroupingLabel =
    PORTFOLIO_GROUPING_OPTIONS.find((opt) => opt.id === groupingMode)?.label ?? "Kategoriye Göre";
  const activeCategoryBadge =
    categoryFilter !== "ALL" ? (ASSET_CLASS_LABELS[categoryFilter] ?? categoryFilter) : null;

  return (
    <div className="space-y-2.5" data-testid="custom-portfolio-bar">
      <div className="space-y-2">
        <button
          type="button"
          data-testid="portfolio-selector-trigger"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
          className="kr-btn-secondary kr-touch-btn flex w-full min-w-0 items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left"
        >
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 text-[11px] font-medium text-slate-500">Portföy</span>
              <span className="min-w-0 truncate text-sm font-bold text-slate-900">
                {selectedName}
              </span>
              {activeCategoryBadge ? (
                <span
                  data-testid="portfolio-selector-category-badge"
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-slate-700"
                  style={{ backgroundColor: "var(--bg-elevated)" }}
                >
                  {activeCategoryBadge}
                </span>
              ) : null}
              {positionCount !== undefined ? (
                <span data-testid="portfolio-selector-count" data-count={positionCount} className="kr-tabular shrink-0 whitespace-nowrap text-[11px] font-semibold text-slate-500">
                  {positionCount}
                </span>
              ) : null}
            </span>
            <span className="kr-tabular flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs font-semibold">
              <span className="whitespace-nowrap text-slate-900" data-testid="portfolio-selector-total" data-summary-scope={summaryOverride ? "category" : "portfolio"}>
                {hasUnvestedBes ? <span className="mr-1 font-medium text-slate-500">Net</span> : null}
                {hasUnvestedBes ? " " : null}
                <MaskedAmount amount={selectedTotalTry} currency="TRY" />
              </span>
              <span
                data-testid="portfolio-selector-pnl"
                style={{
                  color: isSelectedPnlPositive ? "var(--positive-text)" : "var(--negative-text)",
                }}
              >
                Net K/Z {toDecimal(selectedPnlTry).gt(0) ? "+" : ""}<MaskedAmount amount={selectedPnlTry} currency="TRY" /> ({toDecimal(selectedPnlPct).gt(0) ? "+" : ""}<MaskedMetric value={selectedPnlPct} isPercentage />)
              </span>
            </span>
          </span>

          <span className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
            Değiştir ▾
          </span>
        </button>

        {(activePortfolio && onRenamePortfolio) || groupingMode !== "category" ? (
          <div className="flex flex-wrap items-center gap-2">
            {activePortfolio && onRenamePortfolio ? (
              <button
                type="button"
                data-testid="portfolio-bar-rename-shortcut"
                onClick={() => {
                  setError(null);
                  setRenameTargetId(activePortfolio.id);
                  setNameDraft(activePortfolio.name);
                  setMode("rename");
                }}
                className="kr-btn-secondary kr-touch-btn min-h-[48px] text-xs"
              >
                {tr.customPortfolios.renameBtn}
              </button>
            ) : null}

            {groupingMode !== "category" ? (
              <button
                type="button"
                data-testid="portfolio-active-grouping-pill"
                onClick={() => setSheetOpen(true)}
                className="kr-badge-neutral kr-touch-btn shrink-0 text-[11px]"
              >
                {activeGroupingLabel}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {sheetOpen ? (
        <PortfolioSelectorSheet
          summaries={summaries}
          grandTotalTry={grandTotalTry}
          activePortfolioId={activePortfolioId}
          canManageActive={Boolean(activePortfolio && onRenamePortfolio)}
          canClearActive={Boolean(activePortfolio && onClearPortfolio && activeTotalHoldingCount > 0)}
          canDeleteActive={Boolean(activePortfolio && onDeletePortfolio && otherPortfolios.length > 0)}
          groupingMode={groupingMode}
          categoryFilter={categoryFilter}
          onSelectPortfolio={(id) => {
            onSelectPortfolio(id);
            resetForm();
          }}
          onGroupingModeChange={(nextMode) => {
            onGroupingModeChange?.(nextMode);
            if (nextMode !== "category") setSheetOpen(false);
          }}
          onCategoryFilterChange={(cat) => onCategoryFilterChange?.(cat)}
          onOpenCreate={
            onCreatePortfolio
              ? () => {
                  setError(null);
                  setNameDraft("");
                  setMode("create");
                }
              : undefined
          }
          onOpenRename={
            activePortfolio && onRenamePortfolio
              ? () => {
                  setError(null);
                  setRenameTargetId(activePortfolio.id);
                  setNameDraft(activePortfolio.name);
                  setMode("rename");
                }
              : undefined
          }
          onOpenRenameForPortfolio={
            onRenamePortfolio
              ? (portfolioId) => {
                  const target = portfolios.find((item) => item.id === portfolioId);
                  if (!target) return;
                  setError(null);
                  setRenameTargetId(target.id);
                  setNameDraft(target.name);
                  setMode("rename");
                }
              : undefined
          }
          onOpenClear={
            activePortfolio && onClearPortfolio && activeTotalHoldingCount > 0
              ? () => {
                  setError(null);
                  setMode("clear");
                }
              : undefined
          }
          onOpenDelete={
            activePortfolio && onDeletePortfolio && otherPortfolios.length > 0
              ? () => {
                  setError(null);
                  setDeleteMode("move");
                  setDeleteTargetId(otherPortfolios[0]?.id ?? "");
                  setMode("delete");
                }
              : undefined
          }
          onClose={() => setSheetOpen(false)}
        />
      ) : null}

      {mode === "create" && onCreatePortfolio ? (
        <CreatePortfolioSheet
          onClose={resetForm}
          onCreatePortfolio={onCreatePortfolio}
          onCreated={(created) => onSelectPortfolio(created.id)}
        />
      ) : null}

      <PortfolioActionPanels
        mode={mode}
        activePortfolio={mode === "rename" ? renameTargetPortfolio : activePortfolio}
        activeTotalHoldingCount={activeTotalHoldingCount}
        activeSummaryHoldingCount={activeSummary?.holdingCount ?? 0}
        otherPortfolios={otherPortfolios}
        nameDraft={nameDraft}
        onNameDraftChange={setNameDraft}
        deleteMode={deleteMode}
        onDeleteModeChange={setDeleteMode}
        deleteTargetId={deleteTargetId}
        onDeleteTargetIdChange={setDeleteTargetId}
        isSubmitting={isSubmitting}
        onRenameSubmit={handleRenameSubmit}
        onClearConfirm={handleClearConfirm}
        onDeleteConfirm={handleDeleteConfirm}
        onCancel={resetForm}
      />

      {error ? (
        <p className="kr-alert-error" data-testid="custom-portfolio-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
