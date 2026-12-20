"use client";

import React, { useMemo, useState } from "react";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { tr } from "@/content/tr";
import type { BesAllocationChangeMode, BesContract, BesContractFundInput } from "@/core/finance";
import { BesFundRowsEditor, isValidFundRows, type BesFundRowDraft } from "./BesFundRowsEditor";
import { quoteUnitPrice, useBesFundPriceAutofill } from "./besFundPrice";
import { getTodayIso, parsePositiveAmount } from "./besUiHelpers";
import { useBesFormGate } from "./useBesFormGate";

export interface BesAllocationChangeFormProps {
  contract: BesContract;
  currentParticipantBalanceTry: string;
  onSubmitAllocation: (input: {
    contractId: string;
    nextFunds: BesContractFundInput[];
    mode: BesAllocationChangeMode;
    tradeDate?: string;
    totalBalanceTry?: string;
    unitPricesBySymbol?: Record<string, string>;
  }) => boolean | void;
  onCancel?: () => void;
}

export function BesAllocationChangeForm({
  contract,
  currentParticipantBalanceTry,
  onSubmitAllocation,
  onCancel,
}: BesAllocationChangeFormProps) {
  const [mode, setMode] = useState<BesAllocationChangeMode>("FUTURE_ONLY");
  const [tradeDate, setTradeDate] = useState(getTodayIso);
  const [balanceTry, setBalanceTry] = useState(
    Number(currentParticipantBalanceTry) > 0 ? currentParticipantBalanceTry : "",
  );
  const [rows, setRows] = useState<BesFundRowDraft[]>(() =>
    contract.funds.map((f, idx) => ({
      key: `alloc-${idx}`,
      symbol: f.symbol,
      weightPercent: f.weightPercent,
      unitPrice: "",
    })),
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useActionToast();
  const { showValidation, markTouched, markSubmitted } = useBesFormGate();

  useBesFundPriceAutofill({
    funds: rows,
    setFunds: setRows,
  });

  const validationHint = useMemo(() => {
    if (!isValidFundRows(rows)) return tr.bes.hintInvalidFunds;
    if (mode === "REBALANCE_CONTRACT" && !parsePositiveAmount(balanceTry)) {
      return tr.bes.hintMissingBalance;
    }
    return null;
  }, [balanceTry, mode, rows]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (validationHint || submitting) {
      markSubmitted();
      return;
    }
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const unitPricesBySymbol: Record<string, string> = {};
      for (const row of rows) {
        const price = quoteUnitPrice(row.unitPrice);
        if (price) {
          unitPricesBySymbol[row.symbol.trim().toUpperCase()] = price;
        }
      }
      const gate = evaluateVersionWriteGate();
      if (gate.blocked) {
        const msg = gate.message ?? VERSION_STALE_BLOCK_MESSAGE;
        setError(msg);
        showToast(msg, "info");
        setSubmitting(false);
        return;
      }
      const saved = onSubmitAllocation({
        contractId: contract.id,
        nextFunds: rows.map((row) => ({
          symbol: row.symbol.trim().toUpperCase(),
          weightPercent: row.weightPercent.trim().replace(",", "."),
        })),
        mode,
        tradeDate: mode === "REBALANCE_CONTRACT" ? tradeDate : undefined,
        totalBalanceTry:
          mode === "REBALANCE_CONTRACT" ? parsePositiveAmount(balanceTry)?.toFixed(2) : undefined,
        unitPricesBySymbol: mode === "REBALANCE_CONTRACT" ? unitPricesBySymbol : undefined,
      });
      if (saved === false) {
        setError(VERSION_STALE_BLOCK_MESSAGE);
        setSubmitting(false);
        return;
      }
      setFeedback(tr.bes.successAllocationUpdated);
      window.setTimeout(() => setSubmitting(false), 350);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr.bes.hintInvalidFunds);
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} onChange={markTouched} data-testid="bes-allocation-form" className="space-y-3">
      <div
        className="space-y-2"
        role="radiogroup"
        aria-label={tr.bes.allocationModeAria}
      >
        {(
          [
            {
              value: "FUTURE_ONLY" as const,
              title: tr.bes.allocationFutureTitle,
              desc: tr.bes.allocationFutureDesc,
            },
            {
              value: "REBALANCE_CONTRACT" as const,
              title: tr.bes.allocationRebalanceTitle,
              desc: tr.bes.allocationRebalanceDesc,
            },
          ] as const
        ).map((opt) => {
          const active = mode === opt.value;
          return (
            <label
              key={opt.value}
              data-testid={`bes-allocation-mode-${opt.value.toLowerCase()}`}
              className={`flex min-h-[48px] cursor-pointer items-start gap-2.5 rounded-md border p-3 text-xs ${active ? "kr-tone-accent" : "bg-slate-50"}`}
            >
              <input
                type="radio"
                name="bes-allocation-mode"
                checked={active}
                onChange={() => setMode(opt.value)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="space-y-0.5">
                <span className="block font-semibold text-slate-900">{opt.title}</span>
                <span className="block text-slate-600">{opt.desc}</span>
              </span>
            </label>
          );
        })}
      </div>

      <BesFundRowsEditor
        rows={rows}
        onChange={(next) => {
          setFeedback(null);
          setRows(next);
        }}
        showUnitPrice={mode === "REBALANCE_CONTRACT"}
        testIdPrefix="bes-alloc-fund"
        emphasizeGap={showValidation}
        onInteract={markTouched}
      />

      {mode === "REBALANCE_CONTRACT" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-600">
            {tr.bes.allocationBalanceLabel}
            <input
              type="text"
              inputMode="decimal"
              value={balanceTry}
              onChange={(e) => setBalanceTry(e.target.value)}
              placeholder="50000"
              data-testid="bes-allocation-balance"
              className="input-field kr-tabular mt-1 min-h-[48px] w-full"
            />
          </label>
          <label className="block text-xs text-slate-600">
            {tr.bes.allocationDateLabel}
            <input
              type="date"
              value={tradeDate}
              onChange={(e) => setTradeDate(e.target.value)}
              data-testid="bes-allocation-date"
              className="input-field kr-tabular mt-1 min-h-[48px] w-full"
            />
          </label>
        </div>
      ) : null}

      {feedback ? (
        <p className="kr-alert-success" data-testid="bes-allocation-success">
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
            data-testid="bes-allocation-submit"
            className="kr-btn-primary disabled:opacity-50"
          >
            {tr.bes.saveAllocationBtn}
          </button>
        </div>
        {showValidation && validationHint ? (
          <p className="text-right text-xs text-slate-500" data-testid="bes-allocation-validation-hint">
            {validationHint}
          </p>
        ) : null}
      </div>
    </form>
  );
}
