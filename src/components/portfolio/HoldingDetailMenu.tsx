"use client";

import React, { useState } from "react";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { tr } from "@/content/tr";
import type { CustomPortfolio } from "@/core/finance";

export interface HoldingDetailMenuProps {
  hasTrades: boolean;
  refreshingHistoricalFx?: boolean;
  portfolios: readonly CustomPortfolio[];
  currentPortfolioId: string;
  isConsolidated?: boolean;
  onEditHolding?: () => void;
  onCorporateAction?: () => void;
  onMovePortfolio?: (targetPortfolioId: string) => void;
  onRefreshHistoricalFx?: () => Promise<unknown> | void;
  onDeleteHolding?: () => void;
  onCloseSheet: () => void;
}

/**
 * Varlık Detayı sağ üst `⋮` menüsü:
 * Düzenle, Portföy Değiştir, Kurları Güncelle ve Sil aksiyonlarını toplar.
 */
export function HoldingDetailMenu({
  hasTrades,
  refreshingHistoricalFx = false,
  portfolios,
  currentPortfolioId,
  isConsolidated = false,
  onEditHolding,
  onCorporateAction,
  onMovePortfolio,
  onRefreshHistoricalFx,
  onDeleteHolding,
  onCloseSheet,
}: HoldingDetailMenuProps) {
  const [open, setOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [localRefreshing, setLocalRefreshing] = useState(false);
  const isRefreshing = refreshingHistoricalFx || localRefreshing;

  const canMove = Boolean(onMovePortfolio && portfolios.length > 1);
  const hasAnyItem = Boolean(
    isConsolidated || onEditHolding || onCorporateAction || canMove || (onRefreshHistoricalFx && hasTrades) || onDeleteHolding,
  );
  if (!hasAnyItem) return null;

  const handleRefreshFx = () => {
    if (!onRefreshHistoricalFx || isRefreshing || !hasTrades) return;
    setLocalRefreshing(true);
    setOpen(false);
    void Promise.resolve(onRefreshHistoricalFx()).finally(() => setLocalRefreshing(false));
  };

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="holding-detail-more-btn"
        aria-label="Varlık işlemleri menüsü"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev);
          setMoveOpen(false);
        }}
        className="kr-touch-btn inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-slate-300 text-base font-bold text-slate-800 hover:bg-slate-100"
      >
        ⋮
      </button>

      {open ? (
        <div
          role="menu"
          data-testid="holding-detail-more-menu"
          className="absolute right-0 z-30 mt-1.5 w-60 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg space-y-1"
        >
          {onEditHolding ? (
            <button
              type="button"
              role="menuitem"
              data-testid="holding-detail-menu-edit"
              onClick={() => {
                setOpen(false);
                onEditHolding();
              }}
              className="kr-touch-btn flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Düzenle
            </button>
          ) : null}

          {onCorporateAction ? (
            <button
              type="button"
              role="menuitem"
              data-testid="holding-detail-menu-corporate-action"
              onClick={() => {
                setOpen(false);
                onCorporateAction();
              }}
              className="kr-touch-btn flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Bölünme / Bedelli-Bedelsiz
            </button>
          ) : null}

          {isConsolidated ? (
            <p
              data-testid="holding-detail-menu-consolidated-note"
              className="rounded-md bg-slate-50 px-2.5 py-2 text-[11px] leading-snug text-slate-600"
            >
              Tekil düzenleme/silme için Portföy Kırılımı&apos;ndan ilgili portföyü açın.
            </p>
          ) : null}

          {canMove && onMovePortfolio ? (
            <div className="rounded-md">
              <button
                type="button"
                role="menuitem"
                data-testid="holding-detail-menu-move"
                aria-expanded={moveOpen}
                onClick={() => setMoveOpen((prev) => !prev)}
                className="kr-touch-btn flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <span>Portföy Değiştir</span>
                <span aria-hidden="true" className="text-[11px] opacity-70">
                  {moveOpen ? "▴" : "▾"}
                </span>
              </button>
              {moveOpen ? (
                <div className="px-2 pb-2 pt-1">
                  <select
                    aria-label={tr.customPortfolios.moveAria}
                    data-testid="detail-move-portfolio-select"
                    value={currentPortfolioId}
                    onChange={(e) => {
                      onMovePortfolio(e.target.value);
                      setOpen(false);
                      setMoveOpen(false);
                    }}
                    className="input-field min-h-[44px] w-full text-xs"
                  >
                    {portfolios.map((pf) => (
                      <option key={pf.id} value={pf.id}>
                        {pf.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          ) : null}

          {onRefreshHistoricalFx && hasTrades ? (
            <button
              type="button"
              role="menuitem"
              data-testid="holding-refresh-historical-fx-btn"
              aria-busy={isRefreshing}
              disabled={isRefreshing}
              onClick={handleRefreshFx}
              className="kr-touch-btn flex w-full items-center rounded-md px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRefreshing ? "Kurlar Güncelleniyor..." : "Kurları Güncelle"}
            </button>
          ) : null}

          {onDeleteHolding ? (
            <div className="border-t border-slate-100 pt-1">
              <InlineConfirmButton
                label="Sil"
                confirmLabel="Emin misin? Sil"
                cancelLabel="Vazgeç"
                testId="holding-delete-btn"
                confirmTestId="holding-delete-confirm-btn"
                cancelTestId="holding-delete-cancel-btn"
                onConfirm={() => {
                  setOpen(false);
                  onDeleteHolding();
                  onCloseSheet();
                }}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
