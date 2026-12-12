"use client";

import React from "react";
import Decimal from "decimal.js";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import {
  calculateBesContractReturn,
  calculateContractVesting,
  toDecimal,
  type BesContract,
  type BesContractFund,
  type BesPendingContribution,
} from "@/core/finance";
import { formatBesFundLabel, summarizePendingContributionTry } from "./besUiHelpers";

/** Yuvarlandığında %0 olan (< %0,5) artık fonları sözleşme görünümünden gizler. */
export function visibleBesContractFunds(
  funds: ReadonlyArray<BesContractFund>,
): BesContractFund[] {
  return funds.filter((fund) => {
    try {
      return toDecimal(fund.weightPercent)
        .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
        .gt(0);
    } catch {
      return false;
    }
  });
}

export interface BesContractCardProps {
  contract: BesContract;
  asOfDate: string;
  balances: { participantTry: string; stateTry: string; totalTry: string };
  pendingItems: readonly BesPendingContribution[];
  onOpenDetail: () => void;
}

/**
 * Kompakt BES sözleşme özet kartı:
 * Sözleşme adı/şirketi, güncel toplam değer, hak edilen/toplam devlet katkısı özeti ve chevron.
 * Dokunulunca BES Detay Çekmecesi açılır.
 */
export function BesContractCard({
  contract,
  asOfDate,
  balances,
  pendingItems,
  onOpenDetail,
}: BesContractCardProps) {
  const vesting = calculateContractVesting({
    startDate: contract.startDate,
    asOfDate,
    retirementEligible: contract.retirementEligible,
  });

  const vestingRateDec = toDecimal(vesting.vestingRatePct);
  const stateDec = toDecimal(balances.stateTry);
  const vestedStateTry = stateDec.mul(vestingRateDec).div(100).toDecimalPlaces(2).toFixed(2);
  const vestingPctLabel = `%${vestingRateDec.toDecimalPlaces(0).toFixed(0)}`;
  const participantReturn = calculateBesContractReturn(
    balances.participantTry,
    contract.participantPrincipalTry,
  );
  const pendingTotalTry = summarizePendingContributionTry(contract, pendingItems);
  const hasPendingAmount = toDecimal(pendingTotalTry).gt(0);

  return (
    <article
      data-testid={`bes-contract-card-${contract.id}`}
      className="rounded-lg border border-slate-200 bg-slate-50 transition-colors hover:bg-slate-100/70"
    >
      <button
        type="button"
        data-testid={`bes-contract-open-${contract.id}`}
        onClick={onOpenDetail}
        className="flex min-h-[64px] w-full items-center justify-between gap-3 p-3 text-left"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="min-w-0 truncate text-sm font-semibold text-slate-900">
              {contract.provider} · {contract.label}
            </h3>
            {pendingItems.length > 0 ? (
              <span
                className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: "var(--gold-soft)", color: "var(--warning-text)" }}
              >
                {pendingItems.length} bekleyen
              </span>
            ) : null}
          </div>

          <div className="kr-tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
            <span className="kr-badge-neutral shrink-0" data-testid={`bes-tenure-${contract.id}`}>
              {vesting.tenureMonths} {tr.bes.tenureSuffix}
            </span>
            <span
              className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={
                vestingRateDec.gt(0)
                  ? { backgroundColor: "var(--positive-soft)", color: "var(--positive-text)" }
                  : { backgroundColor: "var(--bg-elevated)", color: "var(--text-secondary)" }
              }
              data-testid={`bes-vesting-${contract.id}`}
            >
              {tr.bes.vestingLabel} {vestingPctLabel}
            </span>
            <span className="min-w-0 truncate text-[11px] text-slate-500">
              Devlet Katkısı: <MaskedAmount amount={vestedStateTry} currency="TRY" /> /{" "}
              <MaskedAmount amount={balances.stateTry} currency="TRY" />
            </span>
          </div>

          {visibleBesContractFunds(contract.funds).length > 0 ? (
            <p className="truncate text-[11px] text-slate-500" data-testid={`bes-card-funds-${contract.id}`}>
              {visibleBesContractFunds(contract.funds).map((fund) => formatBesFundLabel(fund.symbol)).join(" · ")}
            </p>
          ) : null}

          {participantReturn ? (
            <p
              className="kr-tabular text-[11px] text-slate-600"
              data-testid={`bes-card-return-${contract.id}`}
            >
              {tr.besExtra.participantReturnLabel}:{" "}
              <span
                className="font-semibold"
                style={{
                  color: toDecimal(participantReturn.returnTry).gte(0)
                    ? "var(--positive-text)"
                    : "var(--negative-text)",
                }}
              >
                {toDecimal(participantReturn.returnTry).gt(0) ? "+" : ""}
                <MaskedAmount
                  amount={participantReturn.returnTry}
                  currency="TRY"
                />{" "}
                (%{participantReturn.returnPct})
              </span>
            </p>
          ) : null}

          {hasPendingAmount ? (
            <p
              className="kr-tabular text-[11px] font-medium text-amber-800"
              data-testid={`bes-card-pending-amount-${contract.id}`}
            >
              {tr.besExtra.pendingContributionRowLabel}:{" "}
              <MaskedAmount amount={pendingTotalTry} currency="TRY" />
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="text-right">
            <p className="kr-tabular text-sm font-bold text-slate-900">
              <MaskedAmount amount={balances.totalTry} currency="TRY" />
            </p>
            <p className="text-[11px] text-slate-500">{tr.bes.totalBalanceLabel}</p>
          </div>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="shrink-0 text-slate-400"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </div>
      </button>
    </article>
  );
}
