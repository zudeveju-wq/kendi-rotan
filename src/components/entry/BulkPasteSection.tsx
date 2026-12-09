"use client";

import React from "react";
import { MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import type { BulkPasteParseResult } from "@/core/finance";
import { ImportIssuePanel } from "./ImportIssuePanel";

export interface BulkPasteSectionProps {
  pasteText: string;
  onChangePasteText: (value: string) => void;
  pastePreview: BulkPasteParseResult;
  isSubmitting: boolean;
  onSaveAllPasted: () => void;
}

export function BulkPasteSection({
  pasteText,
  onChangePasteText,
  pastePreview,
  isSubmitting,
  onSaveAllPasted,
}: BulkPasteSectionProps) {
  return (
    <div className="space-y-3" data-testid="bulk-paste-panel">
      <label className="block text-xs text-slate-600">
        {tr.bulkAsset.pasteLabel}
        <textarea
          rows={5}
          value={pasteText}
          onChange={(e) => onChangePasteText(e.target.value)}
          placeholder={tr.bulkAsset.pastePlaceholder}
          data-testid="bulk-paste-textarea"
          className="input-field mt-1 w-full font-mono text-xs"
        />
      </label>
      <p className="text-[11px] text-slate-500">{tr.bulkAsset.pasteHint}</p>

      <ImportIssuePanel issues={pastePreview.issues} testId="bulk-paste-issues" />

      {pastePreview.items.length > 0 ? (
        <div
          className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3"
          data-testid="bulk-paste-preview"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-800">
              {tr.bulkAsset.pastePreviewTitle} ({pastePreview.items.length})
            </h3>
            <button
              type="button"
              onClick={onSaveAllPasted}
              disabled={isSubmitting}
              data-testid="bulk-paste-save-all"
              className="kr-touch-target rounded-md border border-emerald-800 bg-emerald-800 px-3 text-xs font-medium text-white disabled:opacity-50"
            >
              {tr.bulkAsset.saveAllPrefix} ({pastePreview.items.length} varlık)
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table text-xs">
              <thead>
                <tr>
                  <th>Sembol</th>
                  <th>Adet</th>
                  <th>Fiyat</th>
                  <th>Portföy</th>
                </tr>
              </thead>
              <tbody>
                {pastePreview.items.map((item) => (
                  <tr key={item.id}>
                    <td className="font-semibold">{item.symbol}</td>
                    <td className="kr-tabular">{item.quantity.replace(/\.?0+$/, "")}</td>
                    <td className="kr-tabular">
                      {item.unitPrice ? (
                        <MaskedUnitPrice
                          amount={item.unitPrice}
                          currency={item.currency}
                          className="kr-tabular"
                        />
                      ) : (
                        <span className="text-amber-800">{tr.bulkAsset.pricePendingLabel}</span>
                      )}
                    </td>
                    <td>{item.portfolioName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
