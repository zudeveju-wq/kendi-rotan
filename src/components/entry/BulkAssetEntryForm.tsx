"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  bulkDraftToCommitInput,
  type BulkHoldingCommitInput,
} from "@/components/dashboard/bulkAssetCommit";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import {
  SymbolAutocomplete,
  type SymbolSuggestionItem,
} from "@/components/portfolio/SymbolAutocomplete";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { executeBulkEntryCommit, type BulkCommitOptions, type BulkCommitStatus } from "./csvCommitOutcome";
import { tr } from "@/content/tr";
import {
  createBulkAssetDraft,
  inferImportAssetMeta,
  parseBulkAssetPaste,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type BulkAssetDraftItem,
  type CustomPortfolio,
} from "@/core/finance";
import { BulkDraftListSection } from "./BulkDraftListSection";
import { BulkPasteSection } from "./BulkPasteSection";

export type BulkEntryMode = "serial" | "paste";

export interface BulkAssetEntryFormProps {
  portfolios: readonly CustomPortfolio[];
  selectedPortfolioId: string;
  onSelectPortfolio: (portfolioId: string) => void;
  defaultTradeDate?: string;
  initialMode?: BulkEntryMode;
  onCommitAssets: (items: readonly BulkHoldingCommitInput[], options?: BulkCommitOptions) => BulkCommitStatus | unknown;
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
  const [currencyOverride, setCurrencyOverride] = useState<"TRY" | "USD" | null>(null);
  const [tradeDate, setTradeDate] = useState(defaultTradeDate);
  const [drafts, setDrafts] = useState<BulkAssetDraftItem[]>([]);
  const [pasteText, setPasteText] = useState("");
  useRegisterOpenUi(
    drafts.length > 0 ||
      symbol.trim().length > 0 ||
      quantity.trim().length > 0 ||
      unitPrice.trim().length > 0 ||
      pasteText.trim().length > 0,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const { isSubmitting, runGuarded, resetGuard } = useSubmitGuard();
  const nextIdRef = useRef(1);
  const symbolInputRef = useRef<HTMLInputElement | null>(null);

  const inferredCurrency = useMemo<"TRY" | "USD">(() => {
    const trimmed = symbol.trim();
    if (!trimmed) return "TRY";
    return inferImportAssetMeta(trimmed).currency === "USD" ? "USD" : "TRY";
  }, [symbol]);
  const activeCurrency: "TRY" | "USD" = currencyOverride ?? inferredCurrency;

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
      {
        symbol,
        quantity,
        unitPrice,
        tradeDate,
        portfolioId: activePortfolioId,
        ...(currencyOverride ? { currency: currencyOverride } : {}),
      },
      { id, portfolios: safePortfolios, defaultPortfolioId: activePortfolioId, defaultTradeDate },
    );
  };

  const resetInputsAndFocus = () => {
    setSymbol("");
    setQuantity("");
    setUnitPrice("");
    setCurrencyOverride(null);
    setTradeDate(defaultTradeDate);
    setFormError(null);
    symbolInputRef.current?.focus();
  };

  const handleSelectSymbolSuggestion = (item: SymbolSuggestionItem) => {
    setSymbol(item.symbol);
    setCurrencyOverride(item.currency === "USD" ? "USD" : "TRY");
    if (unitPrice.trim() === "" && item.lastPrice && item.lastPrice.trim() !== "") {
      setUnitPrice(item.lastPrice);
    }
  };

  const handleSingleSave = () => {
    setFormError(null);
    try {
      runGuarded(() => {
        const draft = buildCurrentDraft();
        executeBulkEntryCommit((opts) => onCommitAssets([bulkDraftToCommitInput(draft)], opts), {
          setStatus, onResetGuard: resetGuard,
          onSuccess: () => { setStatus(`${draft.symbol} kaydedildi.`); resetInputsAndFocus(); onAfterSingleSave?.(); },
        });
      });
    } catch (err) {
      setStatus(null);
      setFormError(err instanceof Error ? err.message : "Varlık bilgisi doğrulanamadı.");
    }
  };

  const handleAddToList = () => {
    setFormError(null);
    try {
      const draft = buildCurrentDraft();
      setDrafts((prev) => [...prev, draft]);
      setStatus(`${draft.symbol} taslak listeye eklendi.`);
      resetInputsAndFocus();
    } catch (err) {
      setStatus(null);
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
    setFormError(null);
    try {
      runGuarded(() => {
        const count = drafts.length;
        executeBulkEntryCommit((opts) => onCommitAssets(drafts.map(bulkDraftToCommitInput), opts), {
          setStatus, onResetGuard: resetGuard, onSuccess: () => { setDrafts([]); setStatus(`${count} varlık kaydedildi.`); },
        });
      });
    } catch (err) {
      setStatus(null);
      setFormError(err instanceof Error ? err.message : "Varlıklar kaydedilemedi.");
    }
  };

  const handleSaveAllPasted = () => {
    if (pastePreview.items.length === 0) return;
    setFormError(null);
    try {
      runGuarded(() => {
        const count = pastePreview.items.length;
        executeBulkEntryCommit((opts) => onCommitAssets(pastePreview.items.map(bulkDraftToCommitInput), opts), {
          setStatus, onResetGuard: resetGuard, onSuccess: () => { setPasteText(""); setStatus(`${count} yapıştırılan varlık kaydedildi.`); },
        });
      });
    } catch (err) {
      setStatus(null);
      setFormError(err instanceof Error ? err.message : "Yapıştırılan varlıklar kaydedilemedi.");
    }
  };

  const modeBtnClass = (active: boolean) =>
    active
      ? "kr-touch-target rounded-md border border-slate-900 bg-slate-900 px-3 text-xs font-medium text-white"
      : "kr-touch-target rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800";

  return (
    <div className="space-y-3" data-testid="bulk-asset-entry-form">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Toplu varlık ekleme modu">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "serial"}
          data-testid="bulk-mode-serial"
          onClick={() => {
            resetGuard();
            setFormError(null);
            setMode("serial");
          }}
          className={modeBtnClass(mode === "serial")}
        >
          {tr.bulkAsset.tabSerial}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "paste"}
          data-testid="bulk-mode-paste"
          onClick={() => {
            resetGuard();
            setFormError(null);
            setMode("paste");
          }}
          className={modeBtnClass(mode === "paste")}
        >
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
            <div className="text-xs text-slate-600">
              <span>{tr.bulkAsset.symbolLabel}</span>
              <SymbolAutocomplete
                value={symbol}
                onChange={setSymbol}
                onSelect={handleSelectSymbolSuggestion}
                placeholder={tr.bulkAsset.symbolPlaceholder}
                ariaLabel={tr.bulkAsset.symbolLabel}
                inputTestId="bulk-input-symbol"
                inputRef={symbolInputRef}
                inputClassName="input-field w-full uppercase"
                wrapperClassName="relative mt-1"
              />
            </div>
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
            <div className="text-xs text-slate-600">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="bulk-input-price">
                  {tr.bulkAsset.unitPriceLabel} ({activeCurrency})
                </label>
                <span className="inline-flex gap-1" role="group" aria-label="Birim fiyat para birimi">
                  {(["TRY", "USD"] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      data-testid={`bulk-currency-${code.toLowerCase()}`}
                      aria-pressed={activeCurrency === code}
                      onClick={() => setCurrencyOverride(code)}
                      className="kr-touch-btn rounded border px-2 text-[11px] font-semibold"
                      style={{
                        borderColor:
                          activeCurrency === code ? "var(--accent-primary)" : "var(--border-subtle)",
                        color:
                          activeCurrency === code ? "var(--accent-primary)" : "var(--text-secondary)",
                      }}
                    >
                      {code}
                    </button>
                  ))}
                </span>
              </div>
              <input
                id="bulk-input-price"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder={activeCurrency === "USD" ? "Örn: 0.50 (isteğe bağlı)" : tr.bulkAsset.unitPricePlaceholder}
                data-testid="bulk-input-price"
                className="input-field kr-tabular mt-1 w-full"
              />
            </div>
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

          <BulkDraftListSection
            drafts={drafts}
            portfolios={safePortfolios}
            activePortfolioId={activePortfolioId}
            isSubmitting={isSubmitting}
            onSaveAllDrafts={handleSaveAllDrafts}
            onChangeDraftPortfolio={handleChangeDraftPortfolio}
            onRemoveDraft={handleRemoveDraft}
          />
        </div>
      ) : (
        <BulkPasteSection
          pasteText={pasteText}
          onChangePasteText={setPasteText}
          pastePreview={pastePreview}
          isSubmitting={isSubmitting}
          onSaveAllPasted={handleSaveAllPasted}
        />
      )}

      {formError ? (
        <p className="text-xs font-medium text-rose-800" role="alert" data-testid="bulk-form-error">
          {formError}
        </p>
      ) : null}

      {status ? (
        <p className="text-xs font-medium text-emerald-800" data-testid="bulk-entry-status">
          {status}
        </p>
      ) : null}
    </div>
  );
}
