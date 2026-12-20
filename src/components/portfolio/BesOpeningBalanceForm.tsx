"use client";

import React, { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { tr } from "@/content/tr";
import { EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, getExternalAdoptionSeq, runIfNotAdopted } from "@/components/dashboard/externalAdoptionSignal";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import type { BesContract, BesContractFundInput } from "@/core/finance";
import { quoteUnitPrice, useBesFundPriceAutofill } from "./besFundPrice";
import { BesStateContributionFields } from "./BesStateContributionFields";
import { collectUnitPricesForSymbols, getTodayIso, parseNonNegativeAmount, parsePositiveAmount } from "./besUiHelpers";
import { useBesFormGate } from "./useBesFormGate";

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
    participantPrincipalTry?: string | null;
    stateContributionBalanceTry?: string;
    statePrincipalTry?: string | null;
    trackStateWithBefas?: boolean;
    stateSymbol?: string;
    unitPricesBySymbol?: Record<string, string>;
    updatedFunds?: BesContractFundInput[];
  }) => boolean | void;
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
  const [participantPrincipal, setParticipantPrincipal] = useState(
    contract.participantPrincipalTry ?? "",
  );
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
  const [stateAmountTry, setStateAmountTry] = useState("0");
  const [statePrincipalTry, setStatePrincipalTry] = useState(contract.statePrincipalTry ?? "");
  const [stateSymbol, setStateSymbol] = useState(contract.stateSymbol ?? "");
  const [statePrice, setStatePrice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useActionToast();
  const { showValidation, markTouched, markSubmitted } = useBesFormGate();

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
  const parsedStateAmount = parseNonNegativeAmount(stateAmountTry);

  const validationHint = useMemo(() => {
    if (!effectiveParticipantTotal) return tr.bes.hintMissingAmount;
    if (!parsedStateAmount) return tr.besExtra.hintInvalidStateAmount;
    return null;
  }, [effectiveParticipantTotal, parsedStateAmount]);

  const handleStateSymbolChange = (nextSymbol: string) => {
    if (nextSymbol.trim().toUpperCase() !== stateSymbol.trim().toUpperCase()) {
      setStatePrice("");
    }
    setStateSymbol(nextSymbol);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (validationHint || submitting || !effectiveParticipantTotal || !parsedStateAmount) {
      markSubmitted();
      return;
    }
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    const startSeq = getExternalAdoptionSeq();
    try {
      const unitPricesBySymbol: Record<string, string> = {};
      const missingSymbols: string[] = [];
      for (const row of fundRows) {
        const symbol = row.symbol.trim().toUpperCase();
        const cleanPrice = quoteUnitPrice(row.unitPrice);
        if (cleanPrice) unitPricesBySymbol[symbol] = cleanPrice;
        else if (symbol) missingSymbols.push(symbol);
      }
      const normalizedStateSymbol =
        includeState && stateSymbol.trim() ? stateSymbol.trim().toUpperCase() : undefined;
      if (normalizedStateSymbol) {
        const cleanStatePrice = quoteUnitPrice(statePrice);
        if (cleanStatePrice) unitPricesBySymbol[normalizedStateSymbol] = cleanStatePrice;
        else missingSymbols.push(normalizedStateSymbol);
      }
      if (missingSymbols.length > 0) {
        const fetched = await collectUnitPricesForSymbols(missingSymbols);
        for (const [symbol, price] of Object.entries(fetched)) {
          if (!unitPricesBySymbol[symbol]) unitPricesBySymbol[symbol] = price;
        }
        if (normalizedStateSymbol && fetched[normalizedStateSymbol]) {
          setStatePrice((prev) => (prev.trim() ? prev : fetched[normalizedStateSymbol]));
        }
      }
      const updatedFunds = mode === "BY_FUND" ? buildWeightsFromFundRows(fundRows) ?? undefined : undefined;
      const parsedPartPrincipal = participantPrincipal.trim() ? parseNonNegativeAmount(participantPrincipal) : null;
      const parsedStatePrincipal = statePrincipalTry.trim() ? parseNonNegativeAmount(statePrincipalTry) : null;
      const postGate = evaluateVersionWriteGate();
      if (postGate.blocked) {
        const msg = postGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
        setError(msg);
        showToast(msg, "info");
        setSubmitting(false);
        return;
      }
      let saved: unknown = undefined;
      const committed = runIfNotAdopted(startSeq, () => {
        saved = onSaveOpening({
          asOfDate,
          participantBalanceTry: effectiveParticipantTotal.toFixed(2),
          participantPrincipalTry: parsedPartPrincipal && parsedPartPrincipal.gt(0) ? parsedPartPrincipal.toFixed(2) : null,
          stateContributionBalanceTry: parsedStateAmount.toFixed(2),
          statePrincipalTry: parsedStatePrincipal && parsedStatePrincipal.gt(0) ? parsedStatePrincipal.toFixed(2) : null,
          trackStateWithBefas: includeState,
          stateSymbol: normalizedStateSymbol,
          unitPricesBySymbol,
          updatedFunds,
        });
      });
      if (!committed) {
        showToast(EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, "info");
        setSubmitting(false);
        return;
      }
      if (saved === false) {
        setError(VERSION_STALE_BLOCK_MESSAGE);
        setSubmitting(false);
        return;
      }
      setParticipantTotal("");
      setStateAmountTry("0");
      setFundRows((prev) => prev.map((row) => ({ ...row, amountTry: "" })));
      setFeedback(tr.bes.successOpeningSaved);
      window.setTimeout(() => setSubmitting(false), 350);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr.bes.hintMissingAmount);
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} onChange={markTouched} data-testid="bes-opening-form" className="space-y-3">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label={tr.bes.openingModeAria}>
        {(["TOTAL", "BY_FUND"] as const).map((option) => (
          <button
            key={option}
            type="button"
            data-testid={`bes-opening-mode-${option.toLowerCase()}`}
            onClick={() => setMode(option)}
            className={`kr-touch-btn rounded-md border px-2 text-xs font-semibold ${mode === option ? "kr-chip-active" : ""}`}
          >
            {option === "TOTAL" ? tr.bes.openingModeTotal : tr.bes.openingModeByFund}
          </button>
        ))}
      </div>

      {mode === "TOTAL" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs text-slate-600">
            {tr.besExtra.openingParticipantCurrentLabel}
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
            {tr.besExtra.openingParticipantPrincipalLabel}
            <input
              type="text"
              inputMode="decimal"
              value={participantPrincipal}
              onChange={(e) => setParticipantPrincipal(e.target.value)}
              placeholder="35000"
              data-testid="bes-opening-participant-principal"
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
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-600">
              {tr.besExtra.openingParticipantPrincipalLabel}
              <input
                type="text"
                inputMode="decimal"
                value={participantPrincipal}
                onChange={(e) => setParticipantPrincipal(e.target.value)}
                placeholder="35000"
                data-testid="bes-opening-participant-principal"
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
          <ul className="space-y-2">
            {fundRows.map((row, idx) => (
              <li key={row.key} className="grid gap-2 sm:grid-cols-3">
                <div className="flex min-w-0 items-center gap-1">
                <input
                  type="text"
                  readOnly
                  value={row.symbol}
                  className="input-field kr-input-readonly min-h-[48px] min-w-0 flex-1"
                />
                <span className="shrink-0 text-xs font-semibold text-slate-600">%{row.weightPercent}</span>
                </div>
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

      <BesStateContributionFields
        provider={contract.provider}
        stateAmountTry={stateAmountTry}
        onStateAmountChange={(val) => {
          setFeedback(null);
          setStateAmountTry(val);
        }}
        statePrincipalTry={statePrincipalTry}
        onStatePrincipalChange={setStatePrincipalTry}
        trackWithBefas={includeState}
        onTrackWithBefasChange={setIncludeState}
        stateSymbol={stateSymbol}
        onStateSymbolChange={handleStateSymbolChange}
        statePrice={statePrice}
        onStatePriceChange={setStatePrice}
        testIdPrefix="bes-opening"
      />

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
        {showValidation && validationHint ? (
          <p className="text-right text-xs text-slate-500" data-testid="bes-opening-validation-hint">
            {validationHint}
          </p>
        ) : null}
      </div>
    </form>
  );
}
