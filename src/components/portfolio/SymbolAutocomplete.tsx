"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  ASSET_CLASS_LABELS,
  displayAssetCode,
  formatQuotePrice,
  lockedQuoteCurrency,
  type AssetClass,
  type AssetSubType,
} from "@/core/finance";
import { formatBesFundLabel } from "./besUiHelpers";

export interface SymbolSuggestionItem {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  market: string;
  currency: "TRY" | "USD" | "EUR";
  lastPrice?: string | null;
}

export interface SymbolAutocompleteProps {
  value: string;
  onChange: (nextValue: string) => void;
  onSelect: (item: SymbolSuggestionItem) => void;
  placeholder?: string;
  ariaLabel?: string;
  inputTestId?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  inputClassName?: string;
  wrapperClassName?: string;
  assetClass?: string;
  category?: string;
  searchActive?: boolean;
  onSearchActivate?: () => void;
}

/**
 * Erişilebilir (ARIA combobox + klavye navigasyonu) canlı sembol arama bileşeni.
 * Yalnızca dahili /api/market-prices/search ucunu çağırır (Zero-Knowledge).
 */
export function SymbolAutocomplete({
  value,
  onChange,
  onSelect,
  placeholder = "Örn: THYAO.IS, VOO, ALTIN, AFT",
  ariaLabel,
  inputTestId = "symbol-autocomplete-input",
  inputRef,
  inputClassName = "input-field",
  wrapperClassName = "relative mt-1",
  assetClass,
  category,
  searchActive,
  onSearchActivate,
}: SymbolAutocompleteProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<SymbolSuggestionItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const skipNextFetchRef = useRef(false);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const query = value.trim();
    if (query.length < 2) {
      setSuggestions([]);
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ q: query });
        if (assetClass) params.set("assetClass", assetClass);
        if (category) params.set("category", category);
        const res = await fetch(`/api/market-prices/search?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) {
          setSuggestions([]);
          setOpen(false);
          return;
        }
        const payload = (await res.json()) as { results?: SymbolSuggestionItem[] };
        const items = Array.isArray(payload.results) ? payload.results : [];
        setSuggestions(items);
        setOpen(items.length > 0);
        setActiveIndex(items.length > 0 ? 0 : -1);
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setOpen(false);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [assetClass, category, value]);

  useEffect(() => {
    if (searchActive === false) setOpen(false);
  }, [searchActive]);

  const handleChoose = (item: SymbolSuggestionItem) => {
    skipNextFetchRef.current = true;
    setOpen(false);
    setActiveIndex(-1);
    onSelect(item);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (event.key === "Enter" && activeIndex >= 0 && activeIndex < suggestions.length) {
      event.preventDefault();
      handleChoose(suggestions[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={wrapperClassName}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        data-testid={inputTestId}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => {
          onSearchActivate?.();
          if (suggestions.length > 0) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        className={inputClassName}
      />
      {loading ? (
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-500">
          Aranıyor...
        </span>
      ) : null}

      {open && searchActive !== false && suggestions.length > 0 ? (
        <ul
          id={listboxId}
          role="listbox"
          data-testid="symbol-autocomplete-listbox"
          className="absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-slate-300 bg-white"
        >
          {suggestions.map((item, idx) => {
            const isActive = idx === activeIndex;
            const symbolMarket =
              item.assetClass === "CRYPTO"
                ? "CRYPTO"
                : item.assetClass === "US_EQUITY"
                  ? "US"
                  : item.assetClass === "EUROBOND"
                    ? "EUROBOND"
                    : item.market;
            const visibleSymbol = displayAssetCode(item.symbol, symbolMarket);
            const quoteCurrency = lockedQuoteCurrency(symbolMarket);
            return (
              <li
                key={`${item.market}::${item.symbol}`}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isActive}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleChoose(item);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`flex min-h-[48px] cursor-pointer items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left last:border-b-0 ${
                  isActive ? "bg-slate-100" : "hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-900">{visibleSymbol}</span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {ASSET_CLASS_LABELS[item.assetClass]}
                    </span>
                  </div>
                  <p className="truncate text-xs text-slate-500">
                    {category === "BES"
                      ? formatBesFundLabel(item.symbol, item.name).replace(new RegExp(`^${visibleSymbol}\\s*[·\\-–—:]\\s*`, "i"), "")
                      : item.name}
                  </p>
                </div>
                {item.lastPrice ? (
                  <span className="kr-tabular shrink-0 text-xs font-semibold text-slate-800">
                    {formatQuotePrice(item.lastPrice, quoteCurrency)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
