"use client";

import React from "react";
import Decimal from "decimal.js";
import { tr } from "@/content/tr";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { isBesHolding, toDecimal, type BesContract } from "@/core/finance";

export type FundFilterKey = "ALL" | "TEFAS" | "BES_OTHER" | `contract:${string}`;

export interface FundFilterBucket {
  key: Exclude<FundFilterKey, "ALL">;
  label: string;
  holdings: HoldingRecord[];
  totalValueTry: string;
}

export function calculateBucketTotalTry(holdings: ReadonlyArray<HoldingRecord>): string {
  return holdings
    .reduce((acc, item) => acc.plus(toDecimal(item.marketValueTry)), new Decimal(0))
    .toFixed(2);
}

/**
 * Yalnızca FUND kategorisindeki varlıkları TEFAS, eşleşen BES sözleşmeleri ve Diğer BES
 * gruplarına ayırır. Yalnızca en az 1 varlık içeren grupları döndürür.
 */
export function buildFundFilterBuckets(
  holdings: ReadonlyArray<HoldingRecord>,
  besContracts: ReadonlyArray<BesContract> = [],
): FundFilterBucket[] {
  const contractMap = new Map<string, BesContract>();
  for (const contract of besContracts) {
    contractMap.set(contract.id, contract);
  }

  const tefas: HoldingRecord[] = [];
  const byContract = new Map<string, HoldingRecord[]>();
  const otherBes: HoldingRecord[] = [];

  for (const item of holdings) {
    if (!isBesHolding(item)) {
      tefas.push(item);
      continue;
    }
    const contractId = item.besContractId;
    if (contractId && contractMap.has(contractId)) {
      const list = byContract.get(contractId);
      if (list) {
        list.push(item);
      } else {
        byContract.set(contractId, [item]);
      }
    } else {
      otherBes.push(item);
    }
  }

  const buckets: FundFilterBucket[] = [];

  if (tefas.length > 0) {
    buckets.push({
      key: "TEFAS",
      label: tr.portfolio.fundFilterTefas,
      holdings: tefas,
      totalValueTry: calculateBucketTotalTry(tefas),
    });
  }

  for (const contract of besContracts) {
    const list = byContract.get(contract.id);
    if (list && list.length > 0) {
      buckets.push({
        key: `contract:${contract.id}`,
        label: `${contract.provider} · ${contract.label}`,
        holdings: list,
        totalValueTry: calculateBucketTotalTry(list),
      });
    }
  }

  if (otherBes.length > 0) {
    buckets.push({
      key: "BES_OTHER",
      label: tr.portfolio.fundFilterOtherBes,
      holdings: otherBes,
      totalValueTry: calculateBucketTotalTry(otherBes),
    });
  }

  return buckets;
}

export interface FundContractFilterBarProps {
  buckets: ReadonlyArray<FundFilterBucket>;
  totalCount: number;
  selectedKey: FundFilterKey;
  onSelect: (key: FundFilterKey) => void;
}

export function FundContractFilterBar({
  buckets,
  totalCount,
  selectedKey,
  onSelect,
}: FundContractFilterBarProps) {
  if (buckets.length < 2) return null;

  const activeBucket =
    selectedKey === "ALL" ? null : buckets.find((bucket) => bucket.key === selectedKey) ?? null;

  return (
    <div
      data-testid="fund-filter-bar"
      className="space-y-2 border-b border-slate-100 bg-white px-3 py-2"
    >
      <div
        role="group"
        aria-label={tr.portfolio.fundFilterAria}
        className="flex items-center gap-2 overflow-x-auto scrollbar-none"
      >
        <button
          type="button"
          data-testid="fund-filter-chip-all"
          aria-pressed={selectedKey === "ALL"}
          onClick={() => onSelect("ALL")}
          className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
            selectedKey === "ALL"
              ? "kr-chip-active"
              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
          }`}
        >
          {tr.common.all} ({totalCount})
        </button>

        {buckets.map((bucket) => {
          const active = selectedKey === bucket.key;
          return (
            <button
              key={bucket.key}
              type="button"
              data-testid={`fund-filter-chip-${bucket.key}`}
              aria-pressed={active}
              onClick={() => onSelect(bucket.key)}
              className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "kr-chip-active"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {bucket.label} ({bucket.holdings.length})
            </button>
          );
        })}
      </div>

      {activeBucket ? (
        <div
          data-testid="fund-filter-subtotal"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600"
        >
          <span className="font-medium text-slate-700">
            {activeBucket.label} · {tr.portfolio.fundFilterSubtotalLabel}
          </span>
          <span className="kr-tabular font-bold text-slate-900">
            <MaskedAmount amount={activeBucket.totalValueTry} currency="TRY" className="kr-tabular" />
          </span>
        </div>
      ) : null}
    </div>
  );
}
