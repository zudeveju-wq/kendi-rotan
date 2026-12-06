"use client";

import React, { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { tr } from "@/content/tr";
import type { BesContract, BesContractFundInput } from "@/core/finance";
import { quoteUnitPrice, useBesFundPriceAutofill } from "./besFundPrice";
import { collectUnitPricesForSymbols, getTodayIso, parsePositiveAmount } from "./besUiHelpers";

type OpeningInputMode = "TOTAL" | "BY_FUND";

interface FundBalanceRow {
  key: string;
  symbol: string;
  weightPercent: string;
  amountTry: string;
  unitPrice: string;
}

export interface BesOpeningBalanceFormProps {
  contract: BesContract;
  onSaveOpening: (input: {
    asOfDate: string;
    participantBalanceTry: string;
    stateContributionBalanceTry?: string;
    stateSymbol?: string;
    unitPricesBySymbol?: Record<string, string>;
    updatedFunds?: BesContractFundInput[];
  }) => void;
  onCancel?: () => void;
}

function buildWeightsFromFundRows(rows: readonly FundBalanceRow[]): BesContractFundInput[] | null {
  const parsed = rows.map((row) => ({
    symbol: row.symbol.trim().toUpperCase(),
    amount: parsePositiveAmount(row.amountTry),
  }));
  if (parsed.length === 0 || parsed.some((item) => !item.amount)) return null;
  const total = parsed.reduce((sum, item) => sum.plus(item.amount!), new Decimal(0));
  if (total.lte(0)) return null;
  let remaining = new Decimal(100);
  return parsed.map((item, idx) => {
    if (idx === parsed.length - 1) {
      return { symbol: item.symbol, weightPercent: remaining.toFixed(2) };
    }
    const pct = item.amount!.div(total).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    remaining = remaining.minus(pct);
    return { symbol: item.symbol, weightPercent: pct.toFixed(2) };
  });
}

export function BesOpeningBalanceForm({
  contract,
  onSaveOpening,
  onCancel,
}: BesOpeningBalanceFormProps) {
  const [mode, setMode] = useState<OpeningInputMode>("TOTAL");
  const [asOfDate, setAsOfDate] = useState(getTodayIso);
  const [participantTotal, setParticipantTotal] = useState("");
  const [fundRows, setFundRows] = useState<FundBalanceRow[]>(() =>
    contract.funds.map((f, idx) => ({
      key: `open-${idx}`,
      symbol: f.symbol,
      weightPercent: f.weightPercent,
      amountTry: "",
      unitPrice: "",
    })),
  );
  const [includeState, setIncludeState] = useState(false);
  const [stateAmountTry, setStateAmountTry] = useState("");
  const [stateSymbol, setStateSymbol] = useState(contract.stateSymbol ?? "");
  const [statePrice, setStatePrice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useBesFundPriceAutofill({
    funds: fundRows,
    setFunds: setFundRows,
    includeState,
    stateSymbol,
    statePrice,
    setStatePrice,
  });

  const computedTotalFromFunds = useMemo(() => {
    let sum = new Decimal(0);
    for (const row of fundRows) {
      const dec = parsePositiveAmount(row.amountTry);
      if (!dec) return null;
      sum = sum.plus(dec);
    }
    return sum.gt(0) ? sum : null;
  }, [fundRows]);

  const effectiveParticipantTotal =
    mode === "TOTAL" ? parsePositiveAmount(participantTotal) : computedTotalFromFunds;

  const validationHint = useMemo(() => {
    if (!effectiveParticipantTotal) return tr.bes.hintMissingAmount;
    if (includeState && !parsePositiveAmount(stateAmountTry)) {
      return tr.bes.hintMissingStateAmount;
    }
    return null;
  }, [effectiveParticipantTotal, includeState, stateAmountTry]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (validationHint || submitting || !effectiveParticipantTotal) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const unitPricesBySymbol: Record<string, string> = {};
      const missingSymbols: string[] = [];
      for (const row of fundRows) {
        const symbol = row.symbol.trim().toUpperCase();
        const cleanPrice = quoteUnitPrice(row.unitPrice);
        if (cleanPrice) {
          unitPricesBySymbol[symbol] = cleanPrice;
        } else if (symbol) {
          missingSymbols.push(symbol);
        }
      }
      const normalizedStateSymbol =
        includeState && stateSymbol.trim() ? stateSymbol.trim().toUpperCase() : undefined;
      if (normalizedStateSymbol) {
        const cleanStatePrice = quoteUnitPrice(statePrice);
        if (cleanStatePrice) {
          unitPricesBySymbol[normalizedStateSymbol] = cleanStatePrice;
        } else {
          missingSymbols.push(normalizedStateSymbol);
        }
      }
      if (missingSymbols.length > 0) {
        const fetched = await collectUnitPricesForSymbols(missingSymbols);
        for (const [symbol, price] of Object.entries(fetched)) {
          if (!unitPricesBySymbol[symbol]) {
            unitPricesBySymbol[symbol] = price;
          }
        }
        if (normalizedStateSymbol && fetched[normalizedStateSymbol]) {
          setStatePrice((prev) => (prev.trim() ? prev : fetched[normalizedStateSymbol]));
        }
      }
      const updatedFunds = mode === "BY_FUND" ? buildWeightsFromFundRows(fundRows) ?? undefined : undefined;
      onSaveOpening({
        asOfDate,
        participantBalanceTry: effectiveParticipantTotal.toFixed(2),
        stateContributionBalanceTry: includeState
          ? parsePositiveAmount(stateAmountTry)?.toFixed(2)
          : undefined,
        stateSymbol: normalizedStateSymbol,
        unitPricesBySymbol,
        updatedFunds,
      });
      setParticipantTotal("");
      setStateAmountTry("");
      setFundRows((prev) => prev.map((row) => ({ ...row, amountTry: "" })));
      setFeedback(tr.bes.successOpeningSaved);
      window.setTimeout(() => setSubmitting(false), 350);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr.bes.hintMissingAmount);
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} data-testid="bes-opening-form" className="space-y-3">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label={tr.bes.openingModeAria}>
        {(["TOTAL", "BY_FUND"] as const).map((option) => {
          const active = mode === option;
          return (
            <button
              key={option}
              type="button"
              data-testid={`bes-opening-mode-${option.toLowerCase()}`}
              onClick={() => setMode(option)}
              className={`kr-touch-btn rounded-md border px-2 text-xs font-semibold ${active ? "kr-chip-active" : ""}`}
            >
              {option === "TOTAL" ? tr.bes.openingModeTotal : tr.bes.openingModeByFund}
            </button>
          );
        })}
      </div>

      {mode === "TOTAL" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-600">
            {tr.bes.openingParticipantLabel}
            <input
              type="text"
              inputMode="decimal"
              value={participantTotal}
              onChange={(e) => {
                setFeedback(null);
                setParticipantTotal(e.target.value);
              }}
              placeholder="45000"
              data-testid="bes-opening-participant-total"
              className="input-field kr-tabular mt-1 min-h-[48px] w-full"
            />
          </label>
          <label className="block text-xs text-slate-600">
            {tr.bes.openingDateLabel}
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              data-testid="bes-opening-date"
              className="input-field kr-tabular mt-1 min-h-[48px] w-full"
            />
          </label>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-xs text-slate-600">
            {tr.bes.openingDateLabel}
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              data-testid="bes-opening-date"
              className="input-field kr-tabular mt-1 min-h-[48px] w-full"
            />
          </label>
          <ul className="space-y-2">
            {fundRows.map((row, idx) => (
              <li key={row.key} className="grid gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  readOnly
                  value={`${row.symbol} (%${row.weightPercent})`}
                  className="input-field kr-input-readonly min-h-[48px]"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`${row.symbol} ${tr.bes.fundAmountAria}`}
                  placeholder={tr.bes.fundAmountPlaceholder}
                  value={row.amountTry}
                  onChange={(e) =>
                    setFundRows((prev) =>
                      prev.map((item) =>
                        item.key === row.key ? { ...item, amountTry: e.target.value } : item,
                      ),
                    )
                  }
                  data-testid={`bes-opening-fund-amount-${idx}`}
                  className="input-field kr-tabular min-h-[48px]"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`${row.symbol} ${tr.bes.fundPriceAria}`}
                  placeholder={tr.bes.fundPricePlaceholder}
                  value={row.unitPrice}
                  onChange={(e) =>
                    setFundRows((prev) =>
                      prev.map((item) =>
                        item.key === row.key ? { ...item, unitPrice: e.target.value } : item,
                      ),
                    )
                  }
                  data-testid={`bes-opening-fund-price-${idx}`}
                  className="input-field kr-tabular min-h-[48px]"
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-slate-500">{tr.bes.openingPriceHint}</p>

      <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
          <input
            type="checkbox"
            checked={includeState}
            onChange={(e) => setIncludeState(e.target.checked)}
            data-testid="bes-opening-include-state"
            className="h-5 w-5 shrink-0"
          />
          {tr.bes.openingIncludeStateLabel}
        </label>

        {includeState ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs text-slate-600">
              {tr.bes.openingStateAmountLabel}
              <input
                type="text"
                inputMode="decimal"
                value={stateAmountTry}
                onChange={(e) => setStateAmountTry(e.target.value)}
                placeholder="13500"
                data-testid="bes-opening-state-amount"
                className="input-field kr-tabular mt-1 min-h-[48px] w-full"
              />
            </label>
            <label className="block text-xs text-slate-600">
              {tr.bes.openingStateSymbolLabel}
              <input
                type="text"
                value={stateSymbol}
                onChange={(e) => {
                  const nextSymbol = e.target.value;
                  if (nextSymbol.trim().toUpperCase() !== stateSymbol.trim().toUpperCase()) {
                    setStatePrice("");
                  }
                  setStateSymbol(nextSymbol);
                }}
                placeholder={tr.bes.openingStateSymbolPlaceholder}
                data-testid="bes-opening-state-symbol"
                className="input-field mt-1 min-h-[48px] w-full"
              />
            </label>
            <label className="block text-xs text-slate-600">
              {tr.bes.openingStatePriceLabel}
              <input
                type="text"
                inputMode="decimal"
                value={statePrice}
                onChange={(e) => setStatePrice(e.target.value)}
                placeholder={tr.bes.fundPricePlaceholder}
                data-testid="bes-opening-state-price"
                className="input-field kr-tabular mt-1 min-h-[48px] w-full"
              />
            </label>
          </div>
        ) : null}
      </div>

      {feedback ? (
        <p className="kr-alert-success" data-testid="bes-opening-success">
          {feedback}
        </p>
      ) : null}
      {error ? <p className="kr-alert-error">{error}</p> : null}

      <div className="kr-sheet-sticky-action space-y-1.5">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-700"
            >
              {tr.common.close}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={Boolean(validationHint) || submitting}
            data-testid="bes-opening-submit"
            className="kr-btn-primary disabled:opacity-50"
          >
            {tr.bes.saveOpeningBtn}
          </button>
        </div>
        {validationHint ? (
          <p className="text-right text-xs text-slate-500" data-testid="bes-opening-validation-hint">
            {validationHint}
          </p>
        ) : null}
      </div>
    </form>
  );
}
