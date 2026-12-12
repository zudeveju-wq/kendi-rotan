"use client";

import React, { useState } from "react";
import Decimal from "decimal.js";
import { tr } from "@/content/tr";
import { summarizeBesWeights, type BesWeightSummary } from "@/core/finance/besAllocationBasket";
import { quoteUnitPrice } from "./besFundPrice";
import { SymbolAutocomplete } from "./SymbolAutocomplete";

const ZERO_WEIGHT_SUMMARY: BesWeightSummary = { totalPercent: "0.00", isHundred: false };
const NON_NEGATIVE_DECIMAL_RE = /^\d+(?:\.\d+)?$/;

function normalizeWeightInput(raw: string): string {
  return raw.trim().replace(",", ".");
}

export interface BesFundRowDraft {
  key: string;
  symbol: string;
  weightPercent: string;
  unitPrice: string;
}

export interface BesFundRowsEditorProps {
  rows: readonly BesFundRowDraft[];
  onChange: (next: BesFundRowDraft[]) => void;
  showUnitPrice?: boolean;
  testIdPrefix?: string;
  emphasizeGap?: boolean;
  onInteract?: () => void;
}

export function safeSummarizeFundRowWeights(
  rows: readonly BesFundRowDraft[],
): BesWeightSummary {
  const validWeights: string[] = [];
  let allRowsPositive = rows.length > 0;

  for (const row of rows) {
    const clean = normalizeWeightInput(row.weightPercent);
    if (!NON_NEGATIVE_DECIMAL_RE.test(clean)) {
      allRowsPositive = false;
      continue;
    }
    if (!/[1-9]/.test(clean)) {
      allRowsPositive = false;
    }
    validWeights.push(clean);
  }

  if (validWeights.length === 0) {
    return ZERO_WEIGHT_SUMMARY;
  }

  try {
    const summary = summarizeBesWeights(validWeights);
    return {
      totalPercent: summary.totalPercent,
      isHundred: allRowsPositive && summary.isHundred,
    };
  } catch {
    return ZERO_WEIGHT_SUMMARY;
  }
}

export function isValidFundRows(rows: readonly BesFundRowDraft[]): boolean {
  if (rows.length === 0) return false;
  const seen = new Set<string>();
  const normalizedWeights: string[] = [];
  for (const row of rows) {
    const sym = row.symbol.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.-]{1,14}$/.test(sym) || seen.has(sym)) {
      return false;
    }
    seen.add(sym);
    const weightClean = normalizeWeightInput(row.weightPercent);
    if (!NON_NEGATIVE_DECIMAL_RE.test(weightClean) || !/[1-9]/.test(weightClean)) {
      return false;
    }
    normalizedWeights.push(weightClean);
  }
  try {
    return summarizeBesWeights(normalizedWeights).isHundred;
  } catch {
    return false;
  }
}

export function BesFundRowsEditor({
  rows,
  onChange,
  showUnitPrice = false,
  testIdPrefix = "bes-fund",
  emphasizeGap = false,
  onInteract,
}: BesFundRowsEditorProps) {
  const [activeSearchKey, setActiveSearchKey] = useState<string | null>(null);
  const weightSummary = safeSummarizeFundRowWeights(rows);
  const remainingLabel = (() => {
    try {
      const left = new Decimal(100).minus(weightSummary.totalPercent);
      return left.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2).replace(".", ",");
    } catch {
      return "100,00";
    }
  })();
  const showGap = emphasizeGap && !weightSummary.isHundred;

  const patchRow = (key: string, field: keyof Omit<BesFundRowDraft, "key">, value: string) => {
    onInteract?.();
    onChange(
      rows.map((row) => {
        if (row.key !== key) return row;
        if (field === "symbol" && row.symbol !== value) {
          return { ...row, symbol: value, unitPrice: "" };
        }
        return { ...row, [field]: value };
      }),
    );
  };

  const selectSuggestion = (key: string, symbol: string, lastPrice: unknown) => {
    const price = quoteUnitPrice(lastPrice) ?? "";
    onChange(rows.map((row) => (row.key === key ? { ...row, symbol, unitPrice: price } : row)));
  };

  const addRow = () => {
    const key = `fund-${Date.now().toString(36)}-${rows.length + 1}`;
    onChange([...rows, { key, symbol: "", weightPercent: "", unitPrice: "" }]);
  };

  const removeRow = (key: string) => {
    const filtered = rows.filter((row) => row.key !== key);
    onChange(
      filtered.length > 0
        ? filtered
        : [{ key: "fund-0", symbol: "", weightPercent: "", unitPrice: "" }],
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800">{tr.bes.fundsTitle}</span>
        <span
          data-testid={`${testIdPrefix}-weight-total`}
          data-balanced={weightSummary.isHundred ? "true" : "false"}
          className="kr-tabular text-xs font-semibold"
          style={{
            color: weightSummary.isHundred
              ? "var(--positive-text)"
              : showGap
                ? "var(--negative-text)"
                : "var(--text-secondary)",
          }}
        >
          {showGap || weightSummary.isHundred
            ? `${tr.bes.fundsTotalPrefix}${weightSummary.totalPercent}`
            : `Kalan %${remainingLabel} ${weightSummary.totalPercent}`}
        </span>
      </div>

      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li
            key={row.key}
            data-active-search={activeSearchKey === row.key ? "true" : "false"}
            className={`relative grid gap-2 ${activeSearchKey === row.key ? "z-20" : "z-0"} ${showUnitPrice ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
          >
            <SymbolAutocomplete
              ariaLabel={`${index + 1}. ${tr.bes.fundSymbolAria}`}
              value={row.symbol}
              placeholder={tr.bes.fundSymbolPlaceholder}
              inputTestId={`${testIdPrefix}-symbol-${index}`}
              assetClass="FUND"
              category="BES"
              searchActive={activeSearchKey === row.key}
              onSearchActivate={() => setActiveSearchKey(row.key)}
              inputClassName="input-field min-h-[48px] w-full"
              wrapperClassName="relative"
              onChange={(value) => {
                setActiveSearchKey(row.key);
                patchRow(row.key, "symbol", value);
              }}
              onSelect={(item) => {
                setActiveSearchKey(row.key);
                selectSuggestion(row.key, item.symbol, item.lastPrice);
              }}
            />
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
              <input
                type="text"
                inputMode="decimal"
                aria-label={`${index + 1}. ${tr.bes.fundWeightAria}`}
                value={row.weightPercent}
                placeholder={tr.bes.fundWeightPlaceholder}
                data-testid={`${testIdPrefix}-weight-${index}`}
                onChange={(e) => patchRow(row.key, "weightPercent", e.target.value)}
                className="input-field kr-tabular min-h-[48px] w-full pr-7"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 shrink-0 -translate-y-1/2 text-xs font-semibold text-slate-500" aria-hidden="true">%</span>
              </div>
              {!showUnitPrice ? (
                <button
                  type="button"
                  aria-label={`${index + 1}. ${tr.bes.fundRemoveAria}`}
                  data-testid={`${testIdPrefix}-remove-${index}`}
                  onClick={() => removeRow(row.key)}
                  className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-700"
                >
                  {tr.bes.removeFundBtn}
                </button>
              ) : null}
            </div>
            {showUnitPrice ? (
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`${index + 1}. ${tr.bes.fundPriceAria}`}
                  value={row.unitPrice}
                  placeholder={tr.bes.fundPricePlaceholder}
                  data-testid={`${testIdPrefix}-price-${index}`}
                  onChange={(e) => patchRow(row.key, "unitPrice", e.target.value)}
                  className="input-field kr-tabular min-h-[48px] flex-1"
                />
                <button
                  type="button"
                  aria-label={`${index + 1}. ${tr.bes.fundRemoveAria}`}
                  data-testid={`${testIdPrefix}-remove-${index}`}
                  onClick={() => removeRow(row.key)}
                  className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-700"
                >
                  {tr.bes.removeFundBtn}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      <button
        type="button"
        data-testid={`${testIdPrefix}-add-row`}
        onClick={addRow}
        className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800"
      >
        {tr.bes.addFundBtn}
      </button>
    </div>
  );
}
