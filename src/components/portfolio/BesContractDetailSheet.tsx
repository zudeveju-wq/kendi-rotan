"use client";

import React, { useState } from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { RecordEditSheet } from "@/components/records/recordUi";
import { InlineConfirmButton } from "@/components/ui/InlineConfirmButton";
import { tr } from "@/content/tr";
import {
  calculateBesContractReturn,
  calculateContractVesting,
  toDecimal,
  type BesContract,
  type BesPendingContribution,
} from "@/core/finance";
import { visibleBesContractFunds } from "./BesContractCard";
import {
  collectUnitPricesForSymbols,
  formatIsoToTrDate,
  summarizePendingContributionTry,
} from "./besUiHelpers";

export interface BesContractDetailSheetProps {
  contract: BesContract;
  asOfDate: string;
  balances: { participantTry: string; stateTry: string; totalTry: string };
  pendingItems: readonly BesPendingContribution[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onTogglePause: () => void;
  onOpenOpening: () => void;
  onOpenStateUpdate?: () => void;
  onOpenExtra: () => void;
  onOpenAllocation: () => void;
  onSettlePending: (pendingId: string, unitPricesBySymbol: Record<string, string>) => void;
}

/**
 * BES Sözleşmesi Detay Çekmecesi:
 * Bakiyeler, blokaj/hak ediş bilgisi kutusu, fon dağılımı (%0 gizli),
 * düzenli ödeme planı, bekleyen katkılar ve sözleşme aksiyonları.
 */
export function BesContractDetailSheet({
  contract,
  asOfDate,
  balances,
  pendingItems,
  onClose,
  onEdit,
  onDelete,
  onTogglePause,
  onOpenOpening,
  onOpenStateUpdate,
  onOpenExtra,
  onOpenAllocation,
  onSettlePending,
}: BesContractDetailSheetProps) {
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const participantReturn = calculateBesContractReturn(
    balances.participantTry,
    contract.participantPrincipalTry,
  );
  const stateReturn = calculateBesContractReturn(
    balances.stateTry,
    contract.statePrincipalTry,
  );
  const pendingTotalTry = summarizePendingContributionTry(contract, pendingItems);
  const hasPendingAmount = toDecimal(pendingTotalTry).gt(0);

  const vesting = calculateContractVesting({
    startDate: contract.startDate,
    asOfDate,
    retirementEligible: contract.retirementEligible,
  });

  const vestingRateDec = toDecimal(vesting.vestingRatePct);
  const stateDec = toDecimal(balances.stateTry);
  const vestedStateTry = stateDec.mul(vestingRateDec).div(100).toDecimalPlaces(2).toFixed(2);
  const unvestedStateTry = stateDec.minus(toDecimal(vestedStateTry)).toDecimalPlaces(2).toFixed(2);
  const vestingPctLabel = `%${vestingRateDec.toDecimalPlaces(0).toFixed(0)}`;
  const nextTierText = vesting.retirementEligible
    ? tr.bes.retirementEligibleBadge
    : vesting.nextTierMonths !== null
      ? `${tr.bes.nextTierPrefix} ${vesting.monthsToNextTier} ${tr.bes.nextTierMonthsSuffix} (%${toDecimal(vesting.nextTierRatePct ?? "0").toDecimalPlaces(0).toFixed(0)})`
      : tr.bes.topTenureReached;

  const plan = contract.recurringPlan;
  const methodLabel =
    plan.paymentMethod === "CREDIT_CARD" ? tr.bes.methodCard : tr.bes.methodBank;
  const dayUnit =
    plan.paymentMethod === "CREDIT_CARD" ? tr.bes.calendarDaysSuffix : tr.bes.businessDaysSuffix;
  const activeFunds = visibleBesContractFunds(contract.funds);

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
    <RecordEditSheet
      title={`${contract.provider} · ${contract.label}`}
      testId="bes-contract-detail-sheet"
      closeButtonVariant="icon"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-md border border-slate-200 kr-surface-subtle p-2.5">
            <p className="text-[11px] text-slate-500">{tr.bes.participantBalanceLabel}</p>
            <p className="kr-tabular text-sm font-semibold text-slate-900">
              <MaskedAmount amount={balances.participantTry} currency="TRY" />
            </p>
          </div>
          <div className="rounded-md border border-slate-200 kr-surface-subtle p-2.5">
            <p className="text-[11px] text-slate-500">{tr.bes.stateBalanceLabel}</p>
            <p className="kr-tabular text-sm font-semibold text-slate-900">
              <MaskedAmount amount={balances.stateTry} currency="TRY" />
            </p>
          </div>
          <div className="rounded-md border border-slate-200 kr-surface-subtle p-2.5">
            <p className="text-[11px] text-slate-500">{tr.bes.totalBalanceLabel}</p>
            <p className="kr-tabular text-sm font-bold text-slate-900">
              <MaskedAmount amount={balances.totalTry} currency="TRY" />
            </p>
          </div>
        </div>

        {(participantReturn || stateReturn) ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs" data-testid="bes-detail-returns">
            {participantReturn ? (
              <div className="rounded-md border border-slate-200 kr-surface-subtle p-2.5 space-y-0.5">
                <p className="text-[11px] text-slate-500">
                  {tr.besExtra.participantPrincipalLabel}:{" "}
                  <MaskedAmount amount={participantReturn.principalTry} currency="TRY" className="font-semibold text-slate-700" />
                </p>
                <p className="kr-tabular font-semibold" data-testid="bes-detail-participant-return">
                  {tr.besExtra.participantReturnLabel}:{" "}
                  <span
                    style={{
                      color: toDecimal(participantReturn.returnTry).gte(0)
                        ? "var(--positive-text)"
                        : "var(--negative-text)",
                    }}
                  >
                    {toDecimal(participantReturn.returnTry).gt(0) ? "+" : ""}
                    <MaskedAmount amount={participantReturn.returnTry} currency="TRY" />{" "}
                    (%{participantReturn.returnPct})
                  </span>
                </p>
              </div>
            ) : null}
            {stateReturn ? (
              <div className="rounded-md border border-slate-200 kr-surface-subtle p-2.5 space-y-0.5">
                <p className="text-[11px] text-slate-500">
                  {tr.besExtra.statePrincipalLabel}:{" "}
                  <MaskedAmount amount={stateReturn.principalTry} currency="TRY" className="font-semibold text-slate-700" />
                </p>
                <p className="kr-tabular font-semibold" data-testid="bes-detail-state-return">
                  {tr.besExtra.stateReturnLabel}:{" "}
                  <span
                    style={{
                      color: toDecimal(stateReturn.returnTry).gte(0)
                        ? "var(--positive-text)"
                        : "var(--negative-text)",
                    }}
                  >
                    {toDecimal(stateReturn.returnTry).gt(0) ? "+" : ""}
                    <MaskedAmount amount={stateReturn.returnTry} currency="TRY" />{" "}
                    (%{stateReturn.returnPct})
                  </span>
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        {hasPendingAmount ? (
          <div
            data-testid={`bes-detail-pending-amount-${contract.id}`}
            className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs font-medium kr-tone-gold"
          >
            <span>{tr.besExtra.pendingContributionRowLabel}</span>
            <MaskedAmount amount={pendingTotalTry} currency="TRY" className="kr-tabular font-bold" />
          </div>
        ) : null}

        {/* Blokaj & Hak Ediş Bilgisi Kutusu — mobil ve masaüstü taşma korumalı */}
        <section
          aria-label="Blokaj ve hak ediş bilgisi"
          data-testid="bes-vesting-block-box"
          className="rounded-lg border border-slate-200 kr-surface-subtle p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">
              Blokaj &amp; Hak Ediş Bilgisi
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                className="kr-badge-neutral kr-tabular shrink-0"
                data-testid={`bes-detail-tenure-${contract.id}`}
              >
                {vesting.tenureMonths} {tr.bes.tenureSuffix}
              </span>
              <span
                className="kr-badge-emerald kr-tabular shrink-0"
                data-testid={`bes-detail-vesting-${contract.id}`}
              >
                {tr.bes.vestingLabel} {vestingPctLabel}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
            <div className="min-w-0 rounded-md border border-slate-200 kr-surface px-2.5 py-2">
              <p className="text-[11px] text-slate-500">Hak Edilen Devlet Katkısı</p>
              <p className="kr-tabular font-semibold text-slate-900" data-testid="bes-detail-vested-state">
                <MaskedAmount amount={vestedStateTry} currency="TRY" />
              </p>
            </div>
            <div className="min-w-0 rounded-md border border-slate-200 kr-surface px-2.5 py-2">
              <p className="text-[11px] text-slate-500">Blokajda (Hak Edilmemiş)</p>
              <p className="kr-tabular font-semibold text-slate-900" data-testid="bes-detail-unvested-state">
                <MaskedAmount amount={unvestedStateTry} currency="TRY" />
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-600 break-words">{nextTierText}</p>
        </section>

        {/* Fon Dağılımı (%0 fonlar gizli) */}
        <div className="space-y-1.5" data-testid="bes-detail-funds">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Fon Dağılımı
          </p>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {activeFunds.map((fund) => (
              <span key={fund.symbol} className="kr-badge-neutral kr-tabular">
                {fund.symbol} %{toDecimal(fund.weightPercent).toDecimalPlaces(0).toFixed(0)}
              </span>
            ))}
          </div>
        </div>

        {/* Düzenli Ödeme Planı */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 kr-surface-subtle p-3 text-xs">
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-slate-800">
              {tr.bes.recurringLabel}{" "}
              {plan.enabled && plan.paused ? (
                <span className="kr-badge-amber ml-2">{tr.bes.recurringPaused}</span>
              ) : null}
            </p>
            {plan.enabled ? (
              <p className="text-slate-600 break-words">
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
              className={
                plan.paused ? "kr-btn-secondary kr-touch-btn" : "kr-btn-warning-soft kr-touch-btn"
              }
            >
              {plan.paused ? tr.bes.resumeRecurringBtn : tr.bes.pauseRecurringBtn}
            </button>
          ) : null}
        </div>

        {/* Bekleyen Katkılar */}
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
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 kr-surface p-2 text-xs text-slate-800"
                  >
                    <span className="min-w-0 break-words">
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
                      className="kr-btn-positive-soft kr-touch-btn shrink-0 disabled:opacity-50"
                    >
                      {busy ? tr.bes.settlingBtn : tr.bes.settleNowBtn}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {/* Katkı & Fon Aksiyonları */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            data-testid={`bes-action-opening-${contract.id}`}
            onClick={onOpenOpening}
            className="kr-btn-secondary kr-touch-btn text-xs"
          >
            {tr.bes.actionOpeningBtn}
          </button>
          {onOpenStateUpdate ? (
            <button
              type="button"
              data-testid={`bes-action-state-update-${contract.id}`}
              onClick={onOpenStateUpdate}
              className="kr-btn-secondary kr-touch-btn text-xs"
            >
              {tr.besExtra.actionStateUpdateBtn}
            </button>
          ) : null}
          <button
            type="button"
            data-testid={`bes-action-extra-${contract.id}`}
            onClick={onOpenExtra}
            className="kr-btn-positive-soft kr-touch-btn text-xs"
          >
            {tr.bes.actionExtraBtn}
          </button>
          <button
            type="button"
            data-testid={`bes-action-allocation-${contract.id}`}
            onClick={onOpenAllocation}
            className="kr-btn-secondary kr-touch-btn text-xs"
          >
            {tr.bes.actionAllocationBtn}
          </button>
        </div>

        {/* Düzenle & Sil */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <button
            type="button"
            data-testid={`bes-edit-${contract.id}`}
            onClick={onEdit}
            className="kr-btn-secondary kr-touch-btn text-xs"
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
            onConfirm={() => {
              onDelete();
              onClose();
            }}
          />
        </div>
      </div>
    </RecordEditSheet>
  );
}
