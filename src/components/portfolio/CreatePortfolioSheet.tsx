"use client";

import React, { useEffect, useRef, useState } from "react";
import { RecordEditSheet } from "@/components/records/recordUi";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { tr } from "@/content/tr";
import type { CustomPortfolio } from "@/core/finance";

export interface CreatePortfolioSheetProps {
  onClose: () => void;
  onCreatePortfolio: (name: string) => CustomPortfolio | void;
  onCreated?: (portfolio: CustomPortfolio) => void;
}

export function CreatePortfolioSheet({
  onClose,
  onCreatePortfolio,
  onCreated,
}: CreatePortfolioSheetProps) {
  const [nameDraft, setNameDraft] = useState("");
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
        const created = onCreatePortfolio(nameDraft);
        if (created && typeof created === "object" && "id" in created) {
          onCreated?.(created);
        }
        onClose();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Portföy oluşturulamadı.");
    }
  };

  return (
    <RecordEditSheet
      title={tr.customPortfolios.newPortfolioSheetTitle}
      testId="create-portfolio-sheet"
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
                className="kr-btn-secondary kr-touch-btn rounded-full px-3 text-xs"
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

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="kr-btn-secondary kr-touch-btn px-4 text-sm"
          >
            {tr.common.cancel}
          </button>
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
