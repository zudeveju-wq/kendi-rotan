"use client";

import React, { useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { tr } from "@/content/tr";
import {
  calculateContractVesting,
  toDecimal,
  type BesContract,
  type BesContractFund,
  type BesPendingContribution,
} from "@/core/finance";

/** Ağırlığı 0 veya negatif olan fonları sözleşme görünümünden gizler. */
export function visibleBesContractFunds(
  funds: ReadonlyArray<BesContractFund>,
): BesContractFund[] {
  return funds.filter((fund) => {
    try {
      return toDecimal(fund.weightPercent).gt(0);
    } catch {
      return false;
    }
  });
}
import { collectUnitPricesForSymbols, formatIsoToTrDate } from "./besUiHelpers";

export interface BesContractCardProps {
  contract: BesContract;
  asOfDate: string;
  balances: { participantTry: string; stateTry: string; totalTry: string };
  pendingItems: readonly BesPendingContribution[];
  onEdit: () => void;
  onDelete: () => void;
  onTogglePause: () => void;
  onOpenOpening: () => void;
  onOpenExtra: () => void;
  onOpenAllocation: () => void;
  onSettlePending: (pendingId: string, unitPricesBySymbol: Record<string, string>) => void;
}

export function BesContractCard({
  contract,
  asOfDate,
  balances,
  pendingItems,
  onEdit,
  onDelete,
  onTogglePause,
  onOpenOpening,
  onOpenExtra,
  onOpenAllocation,
  onSettlePending,
}: BesContractCardProps) {
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const vesting = calculateContractVesting({
    startDate: contract.startDate,
    asOfDate,
    retirementEligible: contract.retirementEligible,
  });

  const vestingPctLabel = `%${Number(vesting.vestingRatePct).toFixed(0)}`;
  const nextTierText = vesting.retirementEligible
    ? tr.bes.retirementEligibleBadge
    : vesting.nextTierMonths !== null
      ? `${tr.bes.nextTierPrefix} ${vesting.monthsToNextTier} ${tr.bes.nextTierMonthsSuffix} (%${Number(vesting.nextTierRatePct ?? "0").toFixed(0)})`
      : tr.bes.topTenureReached;

  const plan = contract.recurringPlan;
  const methodLabel =
    plan.paymentMethod === "CREDIT_CARD" ? tr.bes.methodCard : tr.bes.methodBank;
  const dayUnit =
    plan.paymentMethod === "CREDIT_CARD" ? tr.bes.calendarDaysSuffix : tr.bes.businessDaysSuffix;

  const handleSettle = async (pendingId: string) => {
    if (settlingId === pendingId) return;
    setSettlingId(pendingId);
    try {
      const prices = await collectUnitPricesForSymbols([
        ...contract.funds.map((f) => f.symbol),
        ...(contract.stateSymbol ? [contract.stateSymbol] : []),
      ]);
      onSettlePending(pendingId, prices);
    } finally {
      setSettlingId(null);
    }
  };

  return (
    <article
      data-testid={`bes-contract-card-${contract.id}`}
      className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-semibold text-slate-900">
            {contract.provider} · {contract.label}
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="kr-badge-neutral kr-tabular" data-testid={`bes-tenure-${contract.id}`}>
              {vesting.tenureMonths} {tr.bes.tenureSuffix}
            </span>
            <span className="kr-badge-emerald kr-tabular" data-testid={`bes-vesting-${contract.id}`}>
              {tr.bes.vestingLabel} {vestingPctLabel}
            </span>
            <span className="text-slate-500">{nextTierText}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`bes-edit-${contract.id}`}
            onClick={onEdit}
            className="kr-btn-secondary kr-touch-btn"
          >
            {tr.bes.editContractBtn}
          </button>
          <InlineConfirmButton
            label={tr.bes.deleteContractBtn}
            confirmLabel="Emin misin? Sil"
            cancelLabel="Vazgeç"
            testId={`bes-delete-${contract.id}`}
            confirmTestId={`bes-delete-confirm-${contract.id}`}
            cancelTestId={`bes-delete-cancel-${contract.id}`}
            onConfirm={onDelete}
          />
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-md border border-slate-200 bg-white p-2.5">
          <p className="text-[11px] text-slate-500">{tr.bes.participantBalanceLabel}</p>
          <p className="kr-tabular text-sm font-semibold text-slate-900">
            <MaskedAmount amount={balances.participantTry} currency="TRY" />
          </p>
        </div>
        <div className="rounded-md border border-slate-200 bg-white p-2.5">
          <p className="text-[11px] text-slate-500">{tr.bes.stateBalanceLabel}</p>
          <p className="kr-tabular text-sm font-semibold text-slate-900">
            <MaskedAmount amount={balances.stateTry} currency="TRY" />
          </p>
        </div>
        <div className="rounded-md border border-slate-200 bg-white p-2.5">
          <p className="text-[11px] text-slate-500">{tr.bes.totalBalanceLabel}</p>
          <p className="kr-tabular text-sm font-semibold text-slate-900">
            <MaskedAmount amount={balances.totalTry} currency="TRY" />
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {visibleBesContractFunds(contract.funds).map((fund) => (
          <span key={fund.symbol} className="kr-badge-neutral kr-tabular">
            {fund.symbol} %{toDecimal(fund.weightPercent).toDecimalPlaces(0).toFixed(0)}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-2.5 text-xs">
        <div className="space-y-0.5">
          <p className="font-semibold text-slate-800">
            {tr.bes.recurringLabel}{" "}
            {plan.enabled && plan.paused ? (
              <span className="kr-badge-amber ml-2">{tr.bes.recurringPaused}</span>
            ) : null}
          </p>
          {plan.enabled ? (
            <p className="text-slate-600">
              <MaskedAmount amount={plan.amountTry} currency="TRY" className="font-semibold" /> ·{" "}
              {tr.bes.recurringDayPrefix} {plan.dayOfMonth}
              {tr.bes.recurringDaySuffix} · {methodLabel} ({plan.settlementDays} {dayUnit})
            </p>
          ) : (
            <p className="text-slate-500">{tr.bes.recurringOff}</p>
          )}
        </div>

        {plan.enabled ? (
          <button
            type="button"
            aria-pressed={plan.paused}
            data-testid={`bes-toggle-pause-${contract.id}`}
            onClick={onTogglePause}
            className={plan.paused ? "kr-btn-secondary kr-touch-btn" : "kr-btn-warning-soft kr-touch-btn"}
          >
            {plan.paused ? tr.bes.resumeRecurringBtn : tr.bes.pauseRecurringBtn}
          </button>
        ) : null}
      </div>

      {pendingItems.length > 0 ? (
        <div
          data-testid={`bes-pending-list-${contract.id}`}
          className="rounded-md border p-2.5 space-y-2 kr-tone-gold"
        >
          <p className="text-xs font-semibold">{tr.bes.pendingSectionLabel}</p>
          <ul className="space-y-2">
            {pendingItems.map((item) => {
              const busy = settlingId === item.id;
              return (
                <li
                  key={item.id}
                  data-testid={`bes-pending-item-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-2 text-xs text-slate-800"
                >
                  <span>
                    <MaskedAmount amount={item.amountTry} currency="TRY" className="font-semibold" />{" "}
                    {tr.bes.pendingStatusSuffix} · {tr.bes.pendingEstimatedPrefix}{" "}
                    <strong className="kr-tabular">
                      {formatIsoToTrDate(item.expectedSettlementDate)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    data-testid={`bes-settle-${item.id}`}
                    onClick={() => void handleSettle(item.id)}
                    className="kr-btn-positive-soft kr-touch-btn disabled:opacity-50"
                  >
                    {busy ? tr.bes.settlingBtn : tr.bes.settleNowBtn}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-3">
        <button
          type="button"
          data-testid={`bes-action-opening-${contract.id}`}
          onClick={onOpenOpening}
          className="kr-btn-secondary kr-touch-btn"
        >
          {tr.bes.actionOpeningBtn}
        </button>
        <button
          type="button"
          data-testid={`bes-action-extra-${contract.id}`}
          onClick={onOpenExtra}
          className="kr-btn-positive-soft kr-touch-btn"
        >
          {tr.bes.actionExtraBtn}
        </button>
        <button
          type="button"
          data-testid={`bes-action-allocation-${contract.id}`}
          onClick={onOpenAllocation}
          className="kr-btn-secondary kr-touch-btn"
        >
          {tr.bes.actionAllocationBtn}
        </button>
      </div>
    </article>
  );
}
