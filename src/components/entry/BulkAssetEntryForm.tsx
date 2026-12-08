"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  bulkDraftToCommitInput,
  type BulkHoldingCommitInput,
} from "@/components/dashboard/bulkAssetCommit";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { tr } from "@/content/tr";
import {
  createBulkAssetDraft,
  parseBulkAssetPaste,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type BulkAssetDraftItem,
  type CustomPortfolio,
} from "@/core/finance";
import { ImportIssuePanel } from "./ImportIssuePanel";

export type BulkEntryMode = "serial" | "paste";

export interface BulkAssetEntryFormProps {
  portfolios: readonly CustomPortfolio[];
  selectedPortfolioId: string;
  onSelectPortfolio: (portfolioId: string) => void;
  defaultTradeDate?: string;
  initialMode?: BulkEntryMode;
  onCommitAssets: (items: readonly BulkHoldingCommitInput[]) => void;
  onAfterSingleSave?: () => void;
}

export function BulkAssetEntryForm({
  portfolios,
  selectedPortfolioId,
  onSelectPortfolio,
  defaultTradeDate = getTodayIsoDate(),
  initialMode = "serial",
  onCommitAssets,
  onAfterSingleSave,
}: BulkAssetEntryFormProps) {
  const safePortfolios = useMemo(() => sanitizeCustomPortfolios(portfolios), [portfolios]);
  const activePortfolioId = safePortfolios.some((p) => p.id === selectedPortfolioId)
    ? selectedPortfolioId
    : resolveFallbackPortfolioId(safePortfolios);

  const [mode, setMode] = useState<BulkEntryMode>(initialMode);
  const [symbol, setSymbol] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [tradeDate, setTradeDate] = useState(defaultTradeDate);
  const [drafts, setDrafts] = useState<BulkAssetDraftItem[]>([]);
  const [pasteText, setPasteText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const { isSubmitting, runGuarded, resetGuard } = useSubmitGuard();
  const nextIdRef = useRef(1);
  const symbolInputRef = useRef<HTMLInputElement | null>(null);

  const pastePreview = useMemo(
    () =>
      parseBulkAssetPaste(pasteText, {
        portfolios: safePortfolios,
        defaultPortfolioId: activePortfolioId,
        defaultTradeDate,
      }),
    [pasteText, safePortfolios, activePortfolioId, defaultTradeDate],
  );

  const buildCurrentDraft = (): BulkAssetDraftItem => {
    const id = `draft-${nextIdRef.current++}`;
    return createBulkAssetDraft(
      { symbol, quantity, unitPrice, tradeDate, portfolioId: activePortfolioId },
      { id, portfolios: safePortfolios, defaultPortfolioId: activePortfolioId, defaultTradeDate },
    );
  };

  const resetInputsAndFocus = () => {
    setSymbol("");
    setQuantity("");
    setUnitPrice("");
    setTradeDate(defaultTradeDate);
    setFormError(null);
    symbolInputRef.current?.focus();
  };

  const handleSingleSave = () => {
    try {
      runGuarded(() => {
        const draft = buildCurrentDraft();
        onCommitAssets([bulkDraftToCommitInput(draft)]);
        setStatus(`${draft.symbol} kaydedildi.`);
        resetInputsAndFocus();
        onAfterSingleSave?.();
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Varlık bilgisi doğrulanamadı.");
    }
  };

  const handleAddToList = () => {
    try {
      const draft = buildCurrentDraft();
      setDrafts((prev) => [...prev, draft]);
      setStatus(`${draft.symbol} taslak listeye eklendi.`);
      resetInputsAndFocus();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Varlık bilgisi doğrulanamadı.");
    }
  };

  const handleChangeDraftPortfolio = (draftId: string, nextPortfolioId: string) => {
    const target = safePortfolios.find((p) => p.id === nextPortfolioId);
    if (!target) return;
    setDrafts((prev) =>
      prev.map((item) =>
        item.id === draftId
          ? { ...item, portfolioId: target.id, portfolioName: target.name }
          : item,
      ),
    );
  };

  const handleRemoveDraft = (draftId: string) => {
    setDrafts((prev) => prev.filter((item) => item.id !== draftId));
  };

  const handleSaveAllDrafts = () => {
    if (drafts.length === 0) return;
    runGuarded(() => {
      const count = drafts.length;
      onCommitAssets(drafts.map(bulkDraftToCommitInput));
      setDrafts([]);
      setStatus(`${count} varlık kaydedildi.`);
    });
  };

  const handleSaveAllPasted = () => {
    if (pastePreview.items.length === 0) return;
    runGuarded(() => {
      const count = pastePreview.items.length;
      onCommitAssets(pastePreview.items.map(bulkDraftToCommitInput));
      setPasteText("");
      setStatus(`${count} yapıştırılan varlık kaydedildi.`);
    });
  };

  const modeBtnClass = (active: boolean) =>
    active
      ? "kr-touch-target rounded-md border border-slate-900 bg-slate-900 px-3 text-xs font-medium text-white"
      : "kr-touch-target rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800";

  return (
    <div className="space-y-3" data-testid="bulk-asset-entry-form">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Toplu varlık ekleme modu">
        <button type="button" role="tab" aria-selected={mode === "serial"} data-testid="bulk-mode-serial" onClick={() => { resetGuard(); setMode("serial"); }} className={modeBtnClass(mode === "serial")}>
          {tr.bulkAsset.tabSerial}
        </button>
        <button type="button" role="tab" aria-selected={mode === "paste"} data-testid="bulk-mode-paste" onClick={() => { resetGuard(); setMode("paste"); }} className={modeBtnClass(mode === "paste")}>
          {tr.bulkAsset.tabPaste}
        </button>
      </div>

      <label className="block text-xs text-slate-600">
        {tr.quickAdd.quickAssetPortfolioLabel}
        <select
          value={activePortfolioId}
          onChange={(e) => onSelectPortfolio(e.target.value)}
          data-testid="quick-asset-portfolio-select"
          className="input-field mt-1 w-full"
        >
          {safePortfolios.map((pf) => (
            <option key={pf.id} value={pf.id}>
              {pf.name}
            </option>
          ))}
        </select>
      </label>

      {mode === "serial" ? (
        <div className="space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="text-xs text-slate-600">
              {tr.bulkAsset.symbolLabel}
              <input
                ref={symbolInputRef}
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder={tr.bulkAsset.symbolPlaceholder}
                data-testid="bulk-input-symbol"
                className="input-field mt-1 w-full uppercase"
              />
            </label>
            <label className="text-xs text-slate-600">
              {tr.bulkAsset.quantityLabel}
              <input
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder={tr.bulkAsset.quantityPlaceholder}
                data-testid="bulk-input-quantity"
                className="input-field kr-tabular mt-1 w-full"
              />
            </label>
            <label className="text-xs text-slate-600">
              {tr.bulkAsset.unitPriceLabel}
              <input
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder={tr.bulkAsset.unitPricePlaceholder}
                data-testid="bulk-input-price"
                className="input-field kr-tabular mt-1 w-full"
              />
            </label>
            <label className="text-xs text-slate-600">
              {tr.bulkAsset.tradeDateLabel}
              <input
                type="date"
                value={tradeDate}
                onChange={(e) => setTradeDate(e.target.value)}
                data-testid="bulk-input-date"
                className="input-field kr-tabular mt-1 w-full"
              />
            </label>
          </div>

          {formError ? (
            <p className="text-xs font-medium text-rose-800" data-testid="bulk-form-error">
              {formError}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSingleSave}
              disabled={isSubmitting}
              data-testid="bulk-single-save"
              className="kr-touch-target rounded-md border border-slate-900 bg-slate-900 px-4 text-xs font-medium text-white disabled:opacity-50"
            >
              {tr.bulkAsset.saveSingleBtn}
            </button>
            <button
              type="button"
              onClick={handleAddToList}
              data-testid="bulk-add-to-list"
              className="kr-touch-target rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-900 hover:bg-slate-50"
            >
              {tr.bulkAsset.addToListBtn}
            </button>
          </div>

          {drafts.length > 0 ? (
            <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3" data-testid="bulk-draft-list">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800">
                  {tr.bulkAsset.draftListTitle} ({drafts.length})
                </h3>
                <button
                  type="button"
                  onClick={handleSaveAllDrafts}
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
                          <MaskedAmount amount={item.unitPrice} currency={item.currency} className="kr-tabular" />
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
                        onChange={(e) => handleChangeDraftPortfolio(item.id, e.target.value)}
                        data-testid={`bulk-draft-portfolio-${item.symbol}`}
                        className="input-field py-1 text-xs"
                      >
                        {safePortfolios.map((pf) => (
                          <option key={pf.id} value={pf.id}>
                            {pf.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraft(item.id)}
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
          ) : null}
        </div>
      ) : (
        <div className="space-y-3" data-testid="bulk-paste-panel">
          <label className="block text-xs text-slate-600">
            {tr.bulkAsset.pasteLabel}
            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={tr.bulkAsset.pastePlaceholder}
              data-testid="bulk-paste-textarea"
              className="input-field mt-1 w-full font-mono text-xs"
            />
          </label>
          <p className="text-[11px] text-slate-500">{tr.bulkAsset.pasteHint}</p>

          <ImportIssuePanel issues={pastePreview.issues} testId="bulk-paste-issues" />

          {pastePreview.items.length > 0 ? (
            <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3" data-testid="bulk-paste-preview">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800">
                  {tr.bulkAsset.pastePreviewTitle} ({pastePreview.items.length})
                </h3>
                <button
                  type="button"
                  onClick={handleSaveAllPasted}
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
                            <MaskedAmount amount={item.unitPrice} currency={item.currency} className="kr-tabular" />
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
      )}

      {status ? (
        <p className="text-xs font-medium text-emerald-800" data-testid="bulk-entry-status">
          {status}
        </p>
      ) : null}
    </div>
  );
}
