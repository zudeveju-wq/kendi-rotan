"use client";

import React from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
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
              <span className="kr-badge-amber shrink-0 text-[11px]">
                {pendingItems.length} bekleyen
              </span>
            ) : null}
          </div>

          <div className="kr-tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
            <span className="kr-badge-neutral shrink-0" data-testid={`bes-tenure-${contract.id}`}>
              {vesting.tenureMonths} {tr.bes.tenureSuffix}
            </span>
            <span className="kr-badge-emerald shrink-0" data-testid={`bes-vesting-${contract.id}`}>
              {tr.bes.vestingLabel} {vestingPctLabel}
            </span>
            <span className="min-w-0 truncate text-[11px] text-slate-500">
              Devlet Katkısı: <MaskedAmount amount={vestedStateTry} currency="TRY" /> /{" "}
              <MaskedAmount amount={balances.stateTry} currency="TRY" />
            </span>
          </div>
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
