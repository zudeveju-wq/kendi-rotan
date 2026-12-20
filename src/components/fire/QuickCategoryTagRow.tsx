"use client";

import React, { useRef, useState } from "react";
import { VERSION_STALE_BLOCK_MESSAGE } from "@/components/pwa/versionStaleSignal";
import type { QuickCashflowTag } from "./cashflowLabels";
import {
  MAX_CUSTOM_CATEGORY_NAME_LEN,
  type CustomCashflowCategory,
  type CustomCategoryFlow,
} from "./customCashflowCategories";

export interface QuickCategoryTagRowProps {
  flow: CustomCategoryFlow;
  builtInTags: ReadonlyArray<QuickCashflowTag>;
  customCategories: ReadonlyArray<CustomCashflowCategory>;
  selectedTagId: string | null;
  selectedCategory: string;
  onSelectBuiltInTag: (tag: QuickCashflowTag) => void;
  onSelectCustomCategory: (category: CustomCashflowCategory) => void;
  onAddCustomCategory?: (name: string, flow: CustomCategoryFlow) => CustomCashflowCategory | undefined;
}

/**
 * Hızlı kategori etiketleri + kullanıcı özel kategorileri + satır-içi "+ Yeni" ekleme çipi.
 */
export function QuickCategoryTagRow({
  flow,
  builtInTags,
  customCategories,
  selectedTagId,
  selectedCategory,
  onSelectBuiltInTag,
  onSelectCustomCategory,
  onAddCustomCategory,
}: QuickCategoryTagRowProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const flowCustomCategories = customCategories.filter((item) => item.flow === flow);

  const openInlineForm = () => {
    setIsAdding(true);
    setDraftName("");
    setInlineError(null);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const closeInlineForm = () => {
    setIsAdding(false);
    setDraftName("");
    setInlineError(null);
  };

  const commitNewCategory = () => {
    if (!onAddCustomCategory) return;
    setInlineError(null);
    try {
      const created = onAddCustomCategory(draftName, flow);
      if (!created) {
        setInlineError(VERSION_STALE_BLOCK_MESSAGE);
        return;
      }
      onSelectCustomCategory(created);
      closeInlineForm();
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Kategori eklenemedi.");
    }
  };

  return (
    <div className="space-y-1.5 sm:col-span-2">
      <span className="block text-xs text-slate-600">Hızlı Kategori Etiketleri</span>
      <div
        role="group"
        aria-label="Hızlı kategori etiketleri"
        data-testid="cashflow-quick-tags"
        className="flex flex-wrap gap-1.5"
      >
        {builtInTags.map((tag) => {
          const active = selectedTagId === tag.id;
          return (
            <button
              key={tag.id}
              type="button"
              data-testid={`cashflow-tag-${tag.id}`}
              aria-pressed={active}
              onClick={() => onSelectBuiltInTag(tag)}
              className={`kr-filter-chip ${active ? "is-selected" : ""}`}
            >
              {tag.label}
            </button>
          );
        })}

        {flowCustomCategories.map((cat) => {
          const active = selectedCategory === cat.id || selectedCategory === cat.name;
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`cashflow-custom-tag-${cat.id}`}
              aria-pressed={active}
              onClick={() => onSelectCustomCategory(cat)}
              className={`kr-filter-chip inline-flex items-center gap-1.5 ${active ? "is-selected" : ""}`}
            >
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: cat.color }}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">{cat.name}</span>
            </button>
          );
        })}

        {onAddCustomCategory ? (
          <button
            type="button"
            data-testid="add-custom-category-chip"
            aria-expanded={isAdding}
            onClick={() => (isAdding ? closeInlineForm() : openInlineForm())}
            className="kr-filter-chip whitespace-nowrap font-semibold"
          >
            + Yeni
          </button>
        ) : null}
      </div>

      {isAdding && onAddCustomCategory ? (
        <div
          data-testid="custom-category-inline-form"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2"
        >
          <input
            ref={inputRef}
            type="text"
            maxLength={MAX_CUSTOM_CATEGORY_NAME_LEN}
            placeholder={flow === "INCOME" ? "Örn: Prim, Telif" : "Örn: Evcil Hayvan, Spor"}
            aria-label="Yeni kategori adı"
            data-testid="custom-category-name-input"
            value={draftName}
            onChange={(e) => {
              setDraftName(e.target.value);
              if (inlineError) setInlineError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitNewCategory();
              } else if (e.key === "Escape") {
                e.preventDefault();
                closeInlineForm();
              }
            }}
            className="input-field min-h-[44px] min-w-[140px] flex-1 text-xs"
          />
          <button
            type="button"
            data-testid="custom-category-save-btn"
            onClick={commitNewCategory}
            className="kr-btn-primary min-h-[44px] shrink-0 whitespace-nowrap px-3 text-xs"
          >
            Ekle
          </button>
          <button
            type="button"
            data-testid="custom-category-cancel-btn"
            onClick={closeInlineForm}
            className="kr-btn-secondary min-h-[44px] shrink-0 whitespace-nowrap px-3 text-xs"
          >
            İptal
          </button>
          {inlineError ? (
            <p className="w-full text-xs font-medium" style={{ color: "var(--negative-text)" }} data-testid="custom-category-inline-error">
              {inlineError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
