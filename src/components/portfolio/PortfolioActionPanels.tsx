"use client";

import React from "react";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";
import { tr } from "@/content/tr";
import type { CustomPortfolio } from "@/core/finance";

export interface PortfolioActionPanelsProps {
  mode: "idle" | "create" | "rename" | "delete" | "clear";
  activePortfolio: CustomPortfolio | null;
  activeTotalHoldingCount: number;
  activeSummaryHoldingCount: number;
  otherPortfolios: readonly CustomPortfolio[];
  nameDraft: string;
  onNameDraftChange: (value: string) => void;
  deleteMode: "move" | "delete_holdings";
  onDeleteModeChange: (mode: "move" | "delete_holdings") => void;
  deleteTargetId: string;
  onDeleteTargetIdChange: (id: string) => void;
  isSubmitting: boolean;
  onRenameSubmit: (event: React.FormEvent) => void;
  onClearConfirm: () => void;
  onDeleteConfirm: () => void;
  onCancel: () => void;
}

export function PortfolioActionPanels({
  mode,
  activePortfolio,
  activeTotalHoldingCount,
  activeSummaryHoldingCount,
  otherPortfolios,
  nameDraft,
  onNameDraftChange,
  deleteMode,
  onDeleteModeChange,
  deleteTargetId,
  onDeleteTargetIdChange,
  isSubmitting,
  onRenameSubmit,
  onClearConfirm,
  onDeleteConfirm,
  onCancel,
}: PortfolioActionPanelsProps) {
  useRegisterOpenUi(mode !== "idle");
  if (!activePortfolio) return null;

  if (mode === "rename") {
    return (
      <form
        onSubmit={onRenameSubmit}
        data-testid="portfolio-rename-form"
        className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5"
      >
        <input
          type="text"
          value={nameDraft}
          onChange={(e) => onNameDraftChange(e.target.value)}
          placeholder={tr.customPortfolios.renamePlaceholder}
          aria-label={tr.customPortfolios.renameBtn}
          data-testid="portfolio-rename-input"
          className="input-field min-w-[200px] flex-1"
        />
        <button
          type="submit"
          disabled={isSubmitting}
          data-testid="portfolio-rename-submit"
          className="kr-btn-primary"
        >
          {tr.common.save}
        </button>
        <button type="button" onClick={onCancel} className="kr-btn-secondary">
          {tr.common.cancel}
        </button>
      </form>
    );
  }

  if (mode === "clear" && activeTotalHoldingCount > 0) {
    return (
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
          onClick={onClearConfirm}
          className="kr-btn-danger-soft"
        >
          {tr.customPortfolios.clearConfirmBtn}
        </button>
        <button type="button" onClick={onCancel} className="kr-btn-secondary">
          {tr.common.cancel}
        </button>
      </div>
    );
  }

  if (mode === "delete" && otherPortfolios.length > 0) {
    return (
      <div
        data-testid="portfolio-delete-panel"
        className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs"
      >
        <span className="font-semibold text-slate-800">
          &ldquo;{activePortfolio.name}&rdquo; silinecek.
        </span>
        {activeTotalHoldingCount > 0 || activeSummaryHoldingCount > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-600">{tr.customPortfolios.deleteActionLabel}</span>
            <div
              className="inline-flex flex-wrap gap-1.5"
              role="group"
              aria-label={tr.customPortfolios.deleteActionLabel}
            >
              <button
                type="button"
                data-testid="portfolio-delete-mode-move"
                aria-pressed={deleteMode === "move"}
                onClick={() => onDeleteModeChange("move")}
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
                onClick={() => onDeleteModeChange("delete_holdings")}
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
                  onChange={(e) => onDeleteTargetIdChange(e.target.value)}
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
              <span
                className="font-medium text-rose-700"
                data-testid="portfolio-delete-purge-warning"
              >
                İçindeki {activeTotalHoldingCount} varlık ve işlem geçmişi de kalıcı olarak
                silinecek.
              </span>
            )}
          </div>
        ) : null}
        <button
          type="button"
          disabled={isSubmitting}
          data-testid="portfolio-delete-confirm-btn"
          onClick={onDeleteConfirm}
          className="kr-btn-danger-soft"
        >
          {tr.customPortfolios.deleteConfirmBtn}
        </button>
        <button type="button" onClick={onCancel} className="kr-btn-secondary">
          {tr.common.cancel}
        </button>
      </div>
    );
  }

  return null;
}
