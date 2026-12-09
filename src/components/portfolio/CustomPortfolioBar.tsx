"use client";

import React, { useMemo, useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { tr } from "@/content/tr";
import { CreatePortfolioSheet } from "./CreatePortfolioSheet";
import {
  filterHoldingsByPortfolio,
  PORTFOLIO_FILTER_ALL,
  summarizeCustomPortfolios,
  toDecimal,
  type CustomPortfolio,
  type PortfolioFilterId,
  type PortfolioTaggedHolding,
} from "@/core/finance";

export interface CustomPortfolioBarProps {
  portfolios: readonly CustomPortfolio[];
  holdings: readonly PortfolioTaggedHolding[];
  activePortfolioId: PortfolioFilterId;
  onSelectPortfolio: (id: PortfolioFilterId) => void;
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
  onCreatePortfolio,
  onRenamePortfolio,
  onDeletePortfolio,
  onClearPortfolio,
}: CustomPortfolioBarProps) {
  const [mode, setMode] = useState<"idle" | "create" | "rename" | "delete" | "clear">("idle");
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
  const otherPortfolios = activePortfolio
    ? portfolios.filter((item) => item.id !== activePortfolio.id)
    : [];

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

  return (
    <div className="space-y-2.5" data-testid="custom-portfolio-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={tr.customPortfolios.filterAria}
          data-testid="custom-portfolio-chips"
          className="flex min-w-0 flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            data-testid="portfolio-filter-ALL"
            aria-pressed={activePortfolioId === PORTFOLIO_FILTER_ALL}
            onClick={() => {
              onSelectPortfolio(PORTFOLIO_FILTER_ALL);
              resetForm();
            }}
            className={`kr-touch-btn rounded-full border px-3 py-1.5 text-xs font-semibold ${
              activePortfolioId === PORTFOLIO_FILTER_ALL ? "kr-chip-active" : "kr-btn-secondary"
            }`}
          >
            <span>{tr.customPortfolios.allLabel}</span>
            <span className="kr-tabular opacity-85">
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
                  resetForm();
                }}
                className={`kr-touch-btn rounded-full border px-3 py-1.5 text-xs font-semibold ${
                  selected ? "kr-chip-active" : "kr-btn-secondary"
                }`}
              >
                <span>{item.name}</span>
                <span className="kr-tabular opacity-85" data-testid={`portfolio-total-${item.id}`}>
                  <MaskedAmount amount={item.totalValueTry} currency="TRY" />
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onCreatePortfolio ? (
            <button
              type="button"
              data-testid="portfolio-create-open-btn"
              onClick={() => {
                setError(null);
                setNameDraft("");
                setMode(mode === "create" ? "idle" : "create");
              }}
              className="kr-btn-secondary kr-touch-btn text-xs"
            >
              {tr.customPortfolios.newPortfolioBtn}
            </button>
          ) : null}

          {activePortfolio && onRenamePortfolio ? (
            <button
              type="button"
              data-testid="portfolio-rename-open-btn"
              onClick={() => {
                setError(null);
                setNameDraft(activePortfolio.name);
                setMode(mode === "rename" ? "idle" : "rename");
              }}
              className="kr-btn-secondary kr-touch-btn text-xs"
            >
              {tr.customPortfolios.renameBtn}
            </button>
          ) : null}

          {activePortfolio && onClearPortfolio && activeTotalHoldingCount > 0 ? (
            <button
              type="button"
              data-testid="portfolio-clear-open-btn"
              onClick={() => {
                setError(null);
                setMode(mode === "clear" ? "idle" : "clear");
              }}
              className="kr-btn-warning-soft kr-touch-btn text-xs"
            >
              {tr.customPortfolios.clearBtn}
            </button>
          ) : null}

          {activePortfolio && onDeletePortfolio && otherPortfolios.length > 0 ? (
            <button
              type="button"
              data-testid="portfolio-delete-open-btn"
              onClick={() => {
                setError(null);
                setDeleteMode("move");
                setDeleteTargetId(otherPortfolios[0]?.id ?? "");
                setMode(mode === "delete" ? "idle" : "delete");
              }}
              className="kr-btn-danger-soft kr-touch-btn text-xs"
            >
              {tr.customPortfolios.deleteBtn}
            </button>
          ) : null}
        </div>
      </div>

      {mode === "create" && onCreatePortfolio ? (
        <CreatePortfolioSheet
          onClose={resetForm}
          onCreatePortfolio={onCreatePortfolio}
          onCreated={(created) => onSelectPortfolio(created.id)}
        />
      ) : null}

      {mode === "rename" && activePortfolio ? (
        <form
          onSubmit={handleRenameSubmit}
          data-testid="portfolio-rename-form"
          className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5"
        >
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder={tr.customPortfolios.renamePlaceholder}
            aria-label={tr.customPortfolios.renameBtn}
            data-testid="portfolio-rename-input"
            className="input-field min-w-[200px] flex-1"
          />
          <button type="submit" disabled={isSubmitting} data-testid="portfolio-rename-submit" className="kr-btn-primary">
            {tr.common.save}
          </button>
          <button type="button" onClick={resetForm} className="kr-btn-secondary">
            {tr.common.cancel}
          </button>
        </form>
      ) : null}

      {mode === "clear" && activePortfolio && activeTotalHoldingCount > 0 ? (
        <div
          data-testid="portfolio-clear-panel"
          className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs"
        >
          <span className="font-semibold text-slate-800">
            &ldquo;{activePortfolio.name}&rdquo; içindeki {activeTotalHoldingCount} varlık ve işlem
            geçmişi silinecek (portföy sepeti kalacak).
          </span>
          <button
            type="button"
            disabled={isSubmitting}
            data-testid="portfolio-clear-confirm-btn"
            onClick={handleClearConfirm}
            className="kr-btn-danger-soft"
          >
            {tr.customPortfolios.clearConfirmBtn}
          </button>
          <button type="button" onClick={resetForm} className="kr-btn-secondary">
            {tr.common.cancel}
          </button>
        </div>
      ) : null}

      {mode === "delete" && activePortfolio && otherPortfolios.length > 0 ? (
        <div
          data-testid="portfolio-delete-panel"
          className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs"
        >
          <span className="font-semibold text-slate-800">
            &ldquo;{activePortfolio.name}&rdquo; silinecek.
          </span>
          {(activeTotalHoldingCount > 0 || (activeSummary?.holdingCount ?? 0) > 0) ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-600">{tr.customPortfolios.deleteActionLabel}</span>
              <div className="inline-flex flex-wrap gap-1.5" role="group" aria-label={tr.customPortfolios.deleteActionLabel}>
                <button
                  type="button"
                  data-testid="portfolio-delete-mode-move"
                  aria-pressed={deleteMode === "move"}
                  onClick={() => setDeleteMode("move")}
                  className={`kr-touch-btn rounded-md border px-2.5 text-xs font-semibold ${
                    deleteMode === "move" ? "kr-chip-active" : "kr-btn-secondary"
                  }`}
                >
                  {tr.customPortfolios.deleteActionMove}
                </button>
                <button
                  type="button"
                  data-testid="portfolio-delete-mode-purge"
                  aria-pressed={deleteMode === "delete_holdings"}
                  onClick={() => setDeleteMode("delete_holdings")}
                  className={`kr-touch-btn rounded-md border px-2.5 text-xs font-semibold ${
                    deleteMode === "delete_holdings" ? "kr-btn-danger-soft" : "kr-btn-secondary"
                  }`}
                >
                  {tr.customPortfolios.deleteActionPurge} ({activeTotalHoldingCount})
                </button>
              </div>
              {deleteMode === "move" ? (
                <label className="flex flex-wrap items-center gap-1.5 text-slate-700">
                  <span>{tr.customPortfolios.deleteMoveLabel}</span>
                  <select
                    value={deleteTargetId}
                    onChange={(e) => setDeleteTargetId(e.target.value)}
                    data-testid="portfolio-delete-target-select"
                    className="input-field w-auto"
                  >
                    {otherPortfolios.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="font-medium text-rose-700" data-testid="portfolio-delete-purge-warning">
                  İçindeki {activeTotalHoldingCount} varlık ve işlem geçmişi de kalıcı olarak silinecek.
                </span>
              )}
            </div>
          ) : null}
          <button
            type="button"
            disabled={isSubmitting}
            data-testid="portfolio-delete-confirm-btn"
            onClick={handleDeleteConfirm}
            className="kr-btn-danger-soft"
          >
            {tr.customPortfolios.deleteConfirmBtn}
          </button>
          <button type="button" onClick={resetForm} className="kr-btn-secondary">
            {tr.common.cancel}
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="kr-alert-error" data-testid="custom-portfolio-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
