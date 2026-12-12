"use client";

import React from "react";
import { tr } from "@/content/tr";
import { SymbolAutocomplete } from "./SymbolAutocomplete";
import { getStateFundSuggestionsForProvider, isBlockedTefasFreeFund } from "./besStateFundSuggestions";

export interface BesStateContributionFieldsProps {
  provider: string;
  stateAmountTry: string;
  onStateAmountChange: (val: string) => void;
  statePrincipalTry: string;
  onStatePrincipalChange: (val: string) => void;
  trackWithBefas: boolean;
  onTrackWithBefasChange: (checked: boolean) => void;
  stateSymbol: string;
  onStateSymbolChange: (nextSymbol: string) => void;
  statePrice: string;
  onStatePriceChange: (val: string) => void;
  testIdPrefix?: string;
}

export function BesStateContributionFields({
  provider,
  stateAmountTry,
  onStateAmountChange,
  statePrincipalTry,
  onStatePrincipalChange,
  trackWithBefas,
  onTrackWithBefasChange,
  stateSymbol,
  onStateSymbolChange,
  statePrice,
  onStatePriceChange,
  testIdPrefix = "bes-opening",
}: BesStateContributionFieldsProps) {
  const suggestions = getStateFundSuggestionsForProvider(provider);

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          {tr.besExtra.openingStateCurrentLabel}
          <input
            type="text"
            inputMode="decimal"
            value={stateAmountTry}
            onChange={(e) => onStateAmountChange(e.target.value)}
            placeholder="0"
            data-testid={`${testIdPrefix}-state-amount`}
            className="input-field kr-tabular mt-1 min-h-[48px] w-full"
          />
        </label>
        <label className="block text-xs text-slate-600">
          {tr.besExtra.openingStatePrincipalLabel}
          <input
            type="text"
            inputMode="decimal"
            value={statePrincipalTry}
            onChange={(e) => onStatePrincipalChange(e.target.value)}
            placeholder="0"
            data-testid={`${testIdPrefix}-state-principal`}
            className="input-field kr-tabular mt-1 min-h-[48px] w-full"
          />
        </label>
      </div>

      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
        <input
          type="checkbox"
          checked={trackWithBefas}
          onChange={(e) => onTrackWithBefasChange(e.target.checked)}
          data-testid={`${testIdPrefix}-include-state`}
          className="h-5 w-5 shrink-0"
        />
        {tr.besExtra.trackStateWithBefasLabel}
      </label>

      {trackWithBefas ? (
        <div className="space-y-2">
          {suggestions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500">{tr.besExtra.stateSuggestionsLabel}</span>
              {suggestions.filter((code) => !isBlockedTefasFreeFund(code)).map((code) => {
                const selected = stateSymbol.trim().toUpperCase() === code;
                return (
                  <button
                    key={code}
                    type="button"
                    data-testid={`${testIdPrefix}-state-suggestion-${code}`}
                    onClick={() => onStateSymbolChange(code)}
                    className={`min-h-[36px] rounded-md border px-2.5 text-xs font-semibold ${
                      selected
                        ? "kr-chip-active"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {code}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-600">
              {tr.bes.openingStateSymbolLabel}
              <SymbolAutocomplete
                ariaLabel={tr.bes.openingStateSymbolLabel}
                value={stateSymbol}
                placeholder={tr.bes.openingStateSymbolPlaceholder}
                inputTestId={`${testIdPrefix}-state-symbol`}
                assetClass="FUND"
                category="BES"
                inputClassName="input-field min-h-[48px] w-full"
                wrapperClassName="relative mt-1"
                onChange={onStateSymbolChange}
                onSelect={(item) => onStateSymbolChange(item.symbol)}
              />
            </label>
            <label className="block text-xs text-slate-600">
              {tr.bes.openingStatePriceLabel}
              <input
                type="text"
                inputMode="decimal"
                value={statePrice}
                onChange={(e) => onStatePriceChange(e.target.value)}
                placeholder={tr.bes.fundPricePlaceholder}
                data-testid={`${testIdPrefix}-state-price`}
                className="input-field kr-tabular mt-1 min-h-[48px] w-full"
              />
            </label>
          </div>
        </div>
      ) : null}
    </div>
  );
}
