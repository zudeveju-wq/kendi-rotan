"use client";

import React, { useEffect, useMemo, useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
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
  filterHoldingsByPortfolio,
  PORTFOLIO_FILTER_ALL,
  summarizeCustomPortfolios,
  toDecimal,
  type AssetClass,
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
}: CustomPortfolioBarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useState<PortfolioBarActionMode>("idle");
  const [nameDraft, setNameDraft] = useState("");
  const [deleteTargetId, setDeleteTargetId] = useState("");
  const [deleteMode, setDeleteMode] = useState<"move" | "delete_holdings">("move");
  const [error, setError] = useState<string | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();

  const summaries = useMemo(
    () => summarizeCustomPortfolios(holdings, portfolios),
    [holdings, portfolios],
  );
  const grandTotalTry = useMemo(
    () =>
      summaries
        .reduce((acc, item) => acc.plus(toDecimal(item.totalValueTry)), toDecimal("0"))
        .toFixed(2),
    [summaries],
  );

  const activePortfolio =
    activePortfolioId === PORTFOLIO_FILTER_ALL
      ? null
      : portfolios.find((item) => item.id === activePortfolioId) ?? null;
  const activeSummary = activePortfolio
    ? summaries.find((item) => item.id === activePortfolio.id) ?? null
    : null;
  const activeTotalHoldingCount = useMemo(
    () =>
      activePortfolio
        ? filterHoldingsByPortfolio(holdings, portfolios, activePortfolio.id).length
        : 0,
    [activePortfolio, holdings, portfolios],
  );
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
    setNameDraft("");
    setDeleteMode("move");
    setError(null);
  };

  const handleRenameSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!activePortfolio) return;
    setError(null);
    try {
      runGuarded(() => {
        onRenamePortfolio?.(activePortfolio.id, nameDraft);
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

  const selectedName = activePortfolio ? activePortfolio.name : tr.customPortfolios.allLabel;
  const selectedTotalTry = activeSummary ? activeSummary.totalValueTry : grandTotalTry;
  const activeGroupingLabel =
    PORTFOLIO_GROUPING_OPTIONS.find((opt) => opt.id === groupingMode)?.label ?? "Kategoriye Göre";

  return (
    <div className="space-y-2.5" data-testid="custom-portfolio-bar">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <button
          type="button"
          data-testid="portfolio-selector-trigger"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
          className="kr-btn-secondary kr-touch-btn flex min-w-0 max-w-full items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold"
        >
          <span aria-hidden="true" className="shrink-0 text-[11px] opacity-80">
            ▾
          </span>
          <span className="min-w-0 truncate">{selectedName}</span>
          <span aria-hidden="true" className="shrink-0 opacity-60">
            ·
          </span>
          <span className="kr-tabular shrink-0" data-testid="portfolio-selector-total">
            <MaskedAmount amount={selectedTotalTry} currency="TRY" />
          </span>
        </button>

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
                  setNameDraft(activePortfolio.name);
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
        activePortfolio={activePortfolio}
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
