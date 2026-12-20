"use client";

import React, { useEffect, useRef, useState } from "react";
import { RecordEditSheet } from "@/components/records/recordUi";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { tr } from "@/content/tr";
import {
  DEFAULT_PORTFOLIO_TYPE,
  PORTFOLIO_TYPES,
  type CustomPortfolio,
  type PortfolioType,
} from "@/core/finance";

export interface CreatePortfolioSheetProps {
  onClose: () => void;
  onCreatePortfolio: (name: string, portfolioType?: PortfolioType) => CustomPortfolio | void;
  onCreated?: (portfolio: CustomPortfolio) => void;
}

export function CreatePortfolioSheet({
  onClose,
  onCreatePortfolio,
  onCreated,
}: CreatePortfolioSheetProps) {
  const [nameDraft, setNameDraft] = useState("");
  const [portfolioType, setPortfolioType] = useState<PortfolioType>(DEFAULT_PORTFOLIO_TYPE);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { isSubmitting, runGuarded } = useSubmitGuard();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      runGuarded(() => {
        const created = onCreatePortfolio(nameDraft, portfolioType);
        if (created && typeof created === "object" && "id" in created) {
          onCreated?.(created);
        }
        if (!isVersionWriteBlocked()) onClose();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portföy oluşturulamadı.");
    }
  };

  return (
    <RecordEditSheet
      title={tr.customPortfolios.newPortfolioSheetTitle}
      testId="create-portfolio-sheet"
      closeButtonVariant="icon"
      onClose={onClose}
    >
      <form
        onSubmit={handleSubmit}
        data-testid="portfolio-create-form"
        className="space-y-4"
      >
        <p className="text-xs text-slate-600">{tr.customPortfolios.newPortfolioSheetDesc}</p>

        <div className="space-y-1.5">
          <label
            htmlFor="kr-new-portfolio-name"
            className="block text-xs font-semibold text-slate-800"
          >
            {tr.customPortfolios.newPortfolioNameLabel}
          </label>
          <input
            ref={inputRef}
            id="kr-new-portfolio-name"
            type="text"
            value={nameDraft}
            onChange={(e) => {
              setNameDraft(e.target.value);
              if (error) setError(null);
            }}
            placeholder={tr.customPortfolios.newPortfolioPlaceholder}
            aria-label={tr.customPortfolios.newPortfolioNameLabel}
            data-testid="portfolio-create-input"
            className="input-field min-h-[48px] text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-800">{tr.tools.portfolioTypes.label}</p>
          <div
            role="group"
            aria-label={tr.tools.portfolioTypes.label}
            className="flex flex-wrap gap-2"
          >
            {PORTFOLIO_TYPES.map((type) => {
              const active = portfolioType === type;
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={active}
                  data-testid={`portfolio-type-chip-${type}`}
                  onClick={() => setPortfolioType(type)}
                  className={`kr-touch-btn inline-flex min-h-[48px] items-center justify-center whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-semibold leading-none ${
                    active ? "kr-chip-active" : "kr-btn-secondary"
                  }`}
                >
                  {tr.tools.portfolioTypes[type]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-600">
            {tr.customPortfolios.newPortfolioSuggestionsLabel}
          </p>
          <div className="flex flex-wrap gap-2">
            {tr.customPortfolios.newPortfolioSuggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                data-testid={`portfolio-suggestion-${suggestion}`}
                onClick={() => {
                  setNameDraft(suggestion);
                  setError(null);
                  inputRef.current?.focus();
                }}
                className="kr-btn-secondary kr-touch-btn inline-flex min-h-[48px] items-center justify-center whitespace-nowrap rounded-full px-3.5 py-2 text-xs leading-none"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <p className="kr-alert-error" data-testid="custom-portfolio-error">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end border-t border-slate-100 pt-3">
          <button
            type="submit"
            disabled={isSubmitting || nameDraft.trim().length === 0}
            data-testid="portfolio-create-submit"
            className="kr-btn-primary kr-touch-btn px-5 text-sm"
          >
            {tr.customPortfolios.createSaveBtn}
          </button>
        </div>
      </form>
    </RecordEditSheet>
  );
}
