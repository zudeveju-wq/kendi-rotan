"use client";

import React from "react";
import { MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import type { BulkAssetDraftItem, CustomPortfolio } from "@/core/finance";

export interface BulkDraftListSectionProps {
  drafts: readonly BulkAssetDraftItem[];
  portfolios: readonly CustomPortfolio[];
  activePortfolioId: string;
  isSubmitting: boolean;
  onSaveAllDrafts: () => void;
  onChangeDraftPortfolio: (draftId: string, nextPortfolioId: string) => void;
  onRemoveDraft: (draftId: string) => void;
}

export function BulkDraftListSection({
  drafts,
  portfolios,
  activePortfolioId,
  isSubmitting,
  onSaveAllDrafts,
  onChangeDraftPortfolio,
  onRemoveDraft,
}: BulkDraftListSectionProps) {
  if (drafts.length === 0) return null;

  return (
    <div
      className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3"
      data-testid="bulk-draft-list"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-800">
          {tr.bulkAsset.draftListTitle} ({drafts.length})
        </h3>
        <button
          type="button"
          onClick={onSaveAllDrafts}
          disabled={isSubmitting}
          data-testid="bulk-save-all"
          className="kr-touch-target rounded-md border border-emerald-800 bg-emerald-800 px-3 text-xs font-medium text-white disabled:opacity-50"
        >
          {tr.bulkAsset.saveAllPrefix} ({drafts.length} varlık)
        </button>
      </div>
      <ul className="space-y-2">
        {drafts.map((item) => (
          <li
            key={item.id}
            data-testid={`bulk-draft-row-${item.symbol}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-2 text-xs"
          >
            <div className="kr-tabular space-y-0.5">
              <p className="font-semibold text-slate-900">
                {item.symbol} · {item.quantity.replace(/\.?0+$/, "")} adet
              </p>
              <p className="text-slate-600">
                {item.unitPrice ? (
                  <MaskedUnitPrice amount={item.unitPrice} currency={item.currency} className="kr-tabular" />
                ) : (
                  <span>{tr.bulkAsset.pricePendingLabel}</span>
                )}{" "}
                · {item.tradeDate}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label={`${item.symbol} portföyü`}
                value={item.portfolioId ?? activePortfolioId}
                onChange={(e) => onChangeDraftPortfolio(item.id, e.target.value)}
                data-testid={`bulk-draft-portfolio-${item.symbol}`}
                className="input-field py-1 text-xs"
              >
                {portfolios.map((pf) => (
                  <option key={pf.id} value={pf.id}>
                    {pf.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onRemoveDraft(item.id)}
                data-testid={`bulk-draft-remove-${item.symbol}`}
                className="kr-touch-target rounded border border-slate-300 px-2.5 text-xs text-rose-800"
              >
                {tr.bulkAsset.removeRowBtn}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
