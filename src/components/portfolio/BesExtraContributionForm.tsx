"use client";

import React, { useMemo, useState } from "react";
import { EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, getExternalAdoptionSeq, runIfNotAdopted } from "@/components/dashboard/externalAdoptionSignal";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";
import { tr } from "@/content/tr";
import {
  calculateBesSettlementDate,
  DEFAULT_BANK_SETTLEMENT_DAYS,
  DEFAULT_CARD_SETTLEMENT_DAYS,
  type BesContract,
  type BesPaymentMethod,
} from "@/core/finance";
import {
  collectUnitPricesForSymbols,
  formatIsoToTrDate,
  getTodayIso,
  parsePositiveAmount,
} from "./besUiHelpers";

export interface BesExtraContributionFormProps {
  contracts: readonly BesContract[];
  lockedContractId?: string;
  onSubmitExtra: (input: {
    contractId: string;
    amountTry: string;
    paymentDate: string;
    paymentMethod: BesPaymentMethod;
    settlementDays: number;
    settleImmediately: boolean;
    unitPricesBySymbol?: Record<string, string>;
    note?: string;
  }) => boolean | void;
  onCancel?: () => void;
}

export function BesExtraContributionForm({
  contracts,
  lockedContractId,
  onSubmitExtra,
  onCancel,
}: BesExtraContributionFormProps) {
  useRegisterOpenUi(true);
  const initialContract =
    contracts.find((c) => c.id === lockedContractId) ?? contracts[0] ?? null;

  const [contractId, setContractId] = useState(initialContract?.id ?? "");
  const [amountTry, setAmountTry] = useState("");
  const [paymentDate, setPaymentDate] = useState(getTodayIso);
  const [paymentMethod, setPaymentMethod] = useState<BesPaymentMethod>(
    initialContract?.recurringPlan.paymentMethod ?? "BANK_ACCOUNT",
  );
  const [settlementDays, setSettlementDays] = useState(
    String(
      initialContract?.recurringPlan.settlementDays ??
        (initialContract?.recurringPlan.paymentMethod === "CREDIT_CARD"
          ? DEFAULT_CARD_SETTLEMENT_DAYS
          : DEFAULT_BANK_SETTLEMENT_DAYS),
    ),
  );
  const [settleImmediately, setSettleImmediately] = useState(false);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useActionToast();

  const selectedContract = contracts.find((c) => c.id === contractId) ?? null;

  const handleContractChange = (nextId: string) => {
    setContractId(nextId);
    const next = contracts.find((c) => c.id === nextId);
    if (next) {
      setPaymentMethod(next.recurringPlan.paymentMethod);
      setSettlementDays(String(next.recurringPlan.settlementDays));
    }
  };

  const handleMethodChange = (method: BesPaymentMethod) => {
    setPaymentMethod(method);
    setSettlementDays(
      String(method === "CREDIT_CARD" ? DEFAULT_CARD_SETTLEMENT_DAYS : DEFAULT_BANK_SETTLEMENT_DAYS),
    );
  };

  const estimatedSettlement = useMemo(() => {
    if (settleImmediately) return paymentDate;
    const days = Number(settlementDays);
    if (!Number.isInteger(days) || days < 0 || days > 90) return null;
    try {
      return calculateBesSettlementDate(paymentDate, paymentMethod, days);
    } catch {
      return null;
    }
  }, [paymentDate, paymentMethod, settleImmediately, settlementDays]);

  const validationHint = useMemo(() => {
    if (!selectedContract) return tr.bes.hintMissingContract;
    if (!parsePositiveAmount(amountTry)) return tr.bes.hintMissingAmount;
    const days = Number(settlementDays);
    if (!settleImmediately && (!Number.isInteger(days) || days < 0 || days > 90)) {
      return tr.bes.hintInvalidRecurring;
    }
    return null;
  }, [amountTry, selectedContract, settleImmediately, settlementDays]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (validationHint || submitting || !selectedContract) return;
    const parsedAmount = parsePositiveAmount(amountTry);
    if (!parsedAmount) return;

    setSubmitting(true);
    setError(null);
    setFeedback(null);
    const startSeq = getExternalAdoptionSeq();
    try {
      const unitPricesBySymbol = settleImmediately
        ? await collectUnitPricesForSymbols([
            ...selectedContract.funds.map((f) => f.symbol),
            ...(selectedContract.stateSymbol ? [selectedContract.stateSymbol] : []),
          ])
        : undefined;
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
        saved = onSubmitExtra({
          contractId: selectedContract.id,
          amountTry: parsedAmount.toFixed(2),
          paymentDate,
          paymentMethod,
          settlementDays: settleImmediately ? 0 : Number(settlementDays),
          settleImmediately,
          unitPricesBySymbol,
          note: note.trim() || undefined,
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
      setAmountTry("");
      setNote("");
      setFeedback(settleImmediately ? tr.bes.successExtraSettled : tr.bes.successExtraPending);
      window.setTimeout(() => setSubmitting(false), 350);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr.bes.hintMissingAmount);
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} data-testid="bes-extra-form" className="space-y-3">
      {!lockedContractId ? (
        <label className="block text-xs text-slate-600">
          {tr.bes.extraContractLabel}
          <select
            value={contractId}
            onChange={(e) => handleContractChange(e.target.value)}
            data-testid="bes-extra-contract-select"
            className="input-field mt-1 min-h-[48px] w-full"
          >
            {contracts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.provider} · {item.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">
          {tr.bes.extraAmountLabel}
          <input
            type="text"
            inputMode="decimal"
            value={amountTry}
            onChange={(e) => {
              setFeedback(null);
              setAmountTry(e.target.value);
            }}
            placeholder="5000"
            data-testid="bes-extra-amount"
            className="input-field kr-tabular mt-1 min-h-[48px] w-full"
          />
        </label>

        <label className="block text-xs text-slate-600">
          {tr.bes.extraDateLabel}
          <input
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            data-testid="bes-extra-date"
            className="input-field kr-tabular mt-1 min-h-[48px] w-full"
          />
        </label>

        <label className="block text-xs text-slate-600">
          {tr.bes.paymentMethodLabel}
          <select
            value={paymentMethod}
            disabled={settleImmediately}
            onChange={(e) => handleMethodChange(e.target.value as BesPaymentMethod)}
            data-testid="bes-extra-method"
            className={`input-field mt-1 min-h-[48px] w-full ${settleImmediately ? "kr-input-readonly" : ""}`}
          >
            <option value="BANK_ACCOUNT">{tr.bes.methodBank}</option>
            <option value="CREDIT_CARD">{tr.bes.methodCard}</option>
          </select>
        </label>

        <label className="block text-xs text-slate-600">
          {tr.bes.settlementDaysLabel}
          <input
            type="text"
            inputMode="numeric"
            disabled={settleImmediately}
            value={settlementDays}
            onChange={(e) => setSettlementDays(e.target.value)}
            data-testid="bes-extra-settlement-days"
            className={`input-field kr-tabular mt-1 min-h-[48px] w-full ${settleImmediately ? "kr-input-readonly" : ""}`}
          />
        </label>
      </div>

      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={settleImmediately}
          onChange={(e) => setSettleImmediately(e.target.checked)}
          data-testid="bes-extra-settle-now"
          className="h-5 w-5 shrink-0"
        />
        {tr.bes.extraSettleNowLabel}
      </label>

      {estimatedSettlement ? (
        <p className="kr-tabular text-xs text-slate-500" data-testid="bes-extra-estimated-date">
          {tr.bes.extraEstimatedPrefix} <strong>{formatIsoToTrDate(estimatedSettlement)}</strong>
        </p>
      ) : null}

      <label className="block text-xs text-slate-600">
        {tr.bes.extraNoteLabel}
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={tr.bes.extraNotePlaceholder}
          data-testid="bes-extra-note"
          className="input-field mt-1 min-h-[48px] w-full"
        />
      </label>

      {feedback ? (
        <p className="kr-alert-success" data-testid="bes-extra-success">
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
            data-testid="bes-extra-submit"
            className="kr-btn-primary disabled:opacity-50"
          >
            {tr.bes.saveExtraBtn}
          </button>
        </div>
        {validationHint ? (
          <p className="text-right text-xs text-slate-500" data-testid="bes-extra-validation-hint">
            {validationHint}
          </p>
        ) : null}
      </div>
    </form>
  );
}
