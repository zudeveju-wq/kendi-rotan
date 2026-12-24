"use client";

import React, { useMemo, useState } from "react";
import { EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, getExternalAdoptionSeq, runIfNotAdopted } from "@/components/dashboard/externalAdoptionSignal";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";
import { tr } from "@/content/tr";
import type { BesContract } from "@/core/finance";
import { quoteUnitPrice, useBesFundPriceAutofill } from "./besFundPrice";
import { BesStateContributionFields } from "./BesStateContributionFields";
import { collectUnitPricesForSymbols, getTodayIso, parseNonNegativeAmount } from "./besUiHelpers";

export interface BesStateContributionUpdateFormProps {
  contract: BesContract;
  currentStateTry: string;
  onSaveStateUpdate: (input: {
    asOfDate: string;
    stateContributionBalanceTry: string;
    statePrincipalTry?: string | null;
    trackWithBefas: boolean;
    stateSymbol?: string | null;
    unitPricesBySymbol?: Record<string, string>;
  }) => boolean | void;
  onCancel?: () => void;
}

export function BesStateContributionUpdateForm({
  contract,
  currentStateTry,
  onSaveStateUpdate,
  onCancel,
}: BesStateContributionUpdateFormProps) {
  useRegisterOpenUi(true);
  const [asOfDate, setAsOfDate] = useState(getTodayIso);
  const [stateAmountTry, setStateAmountTry] = useState(() =>
    currentStateTry && Number(currentStateTry) > 0 ? currentStateTry : "0",
  );
  const [statePrincipalTry, setStatePrincipalTry] = useState(contract.statePrincipalTry ?? "");
  const [trackWithBefas, setTrackWithBefas] = useState(false);
  const [stateSymbol, setStateSymbol] = useState(contract.stateSymbol ?? "");
  const [statePrice, setStatePrice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useActionToast();

  const emptyFunds = useMemo(() => [], []);
  useBesFundPriceAutofill({
    funds: emptyFunds,
    setFunds: () => {},
    includeState: trackWithBefas,
    stateSymbol,
    statePrice,
    setStatePrice,
  });

  const parsedStateAmount = parseNonNegativeAmount(stateAmountTry);
  const validationHint = useMemo(() => {
    if (!parsedStateAmount) return tr.besExtra.hintInvalidStateAmount;
    return null;
  }, [parsedStateAmount]);

  const handleSymbolChange = (nextSymbol: string) => {
    if (nextSymbol.trim().toUpperCase() !== stateSymbol.trim().toUpperCase()) {
      setStatePrice("");
    }
    setStateSymbol(nextSymbol);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (validationHint || submitting || !parsedStateAmount) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    const startSeq = getExternalAdoptionSeq();
    try {
      const unitPricesBySymbol: Record<string, string> = {};
      const normalizedSymbol =
        trackWithBefas && stateSymbol.trim() ? stateSymbol.trim().toUpperCase() : null;
      if (normalizedSymbol) {
        const cleanPrice = quoteUnitPrice(statePrice);
        if (cleanPrice) {
          unitPricesBySymbol[normalizedSymbol] = cleanPrice;
        } else {
          const fetched = await collectUnitPricesForSymbols([normalizedSymbol]);
          if (fetched[normalizedSymbol]) {
            unitPricesBySymbol[normalizedSymbol] = fetched[normalizedSymbol];
            setStatePrice((prev) => (prev.trim() ? prev : fetched[normalizedSymbol]));
          }
        }
      }
      const parsedPrincipal = statePrincipalTry.trim()
        ? parseNonNegativeAmount(statePrincipalTry)
        : null;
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
        saved = onSaveStateUpdate({
          asOfDate,
          stateContributionBalanceTry: parsedStateAmount.toFixed(2),
          statePrincipalTry:
            parsedPrincipal && parsedPrincipal.gt(0) ? parsedPrincipal.toFixed(2) : null,
          trackWithBefas,
          stateSymbol: normalizedSymbol,
          unitPricesBySymbol,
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
      setFeedback(tr.besExtra.successStateUpdated);
      window.setTimeout(() => setSubmitting(false), 350);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr.besExtra.hintInvalidStateAmount);
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} data-testid="bes-state-update-form" className="space-y-3">
      <label className="block text-xs text-slate-600">
        {tr.bes.openingDateLabel}
        <input
          type="date"
          value={asOfDate}
          onChange={(e) => setAsOfDate(e.target.value)}
          data-testid="bes-state-update-date"
          className="input-field kr-tabular mt-1 min-h-[48px] w-full"
        />
      </label>

      <BesStateContributionFields
        provider={contract.provider}
        stateAmountTry={stateAmountTry}
        onStateAmountChange={(val) => {
          setFeedback(null);
          setStateAmountTry(val);
        }}
        statePrincipalTry={statePrincipalTry}
        onStatePrincipalChange={setStatePrincipalTry}
        trackWithBefas={trackWithBefas}
        onTrackWithBefasChange={setTrackWithBefas}
        stateSymbol={stateSymbol}
        onStateSymbolChange={handleSymbolChange}
        statePrice={statePrice}
        onStatePriceChange={setStatePrice}
        testIdPrefix="bes-state-update"
      />

      {feedback ? (
        <p className="kr-alert-success" data-testid="bes-state-update-success">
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
            data-testid="bes-state-update-submit"
            className="kr-btn-primary disabled:opacity-50"
          >
            {tr.besExtra.saveStateUpdateBtn}
          </button>
        </div>
        {validationHint ? (
          <p className="text-right text-xs text-slate-500">{validationHint}</p>
        ) : null}
      </div>
    </form>
  );
}
