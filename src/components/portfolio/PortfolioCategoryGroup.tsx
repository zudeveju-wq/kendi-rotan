"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  isBefasStateContributionFund,
  toDecimal,
  type BesContract,
  type PortfolioHoldingGroup,
} from "@/core/finance";
import {
  buildFundFilterBuckets,
  FundContractFilterBar,
  type FundFilterKey,
} from "./FundContractFilterBar";
import {
  holdingDisplaySymbol,
  holdingQuoteSuffix,
  portfolioHoldingTitle,
  tryToUsd,
  unitPriceTry,
  unrealizedPnl,
  type PortfolioViewMode,
} from "./portfolioPresentation";

export interface PortfolioCategoryGroupProps {
  group: PortfolioHoldingGroup<HoldingRecord>;
  isExpanded: boolean;
  onToggle: () => void;
  sparklines?: Record<string, number[]>;
  onSelectDetail: (id: string) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  onOpenChart?: (symbol: string) => void;
  viewMode?: PortfolioViewMode;
  usdTryRate?: string;
  besContracts?: readonly BesContract[];
}

function formatQty(raw: string): string {
  try {
    return toDecimal(raw).toDecimalPlaces(4).toString();
  } catch {
    return raw;
  }
}

function signedPctLabel(raw: string): string {
  const dec = toDecimal(raw);
  const body = dec.abs().toDecimalPlaces(2).toFixed(2).replace(".", ",");
  if (dec.isZero()) return `${body}%`;
  return `${dec.gt(0) ? "+" : "-"}${body}%`;
}

function pnlTone(raw: string): "positive" | "negative" | "flat" {
  const dec = toDecimal(raw);
  if (dec.isZero()) return "flat";
  return dec.gt(0) ? "positive" : "negative";
}

export function PortfolioCategoryGroup({
  group,
  isExpanded,
  onToggle,
  onSelectDetail,
  viewMode = "value",
  usdTryRate,
  besContracts = [],
}: PortfolioCategoryGroupProps) {
  const { isPrivacyMode } = usePrivacy();
  const [fundFilter, setFundFilter] = useState<FundFilterKey>("ALL");
  const groupPnlDec = toDecimal(group.pnlTry);
  const isGroupPositive = groupPnlDec.gte(0);
  const valueMode = viewMode === "value";

  const fundBuckets = useMemo(
    () => (group.assetClass === "FUND" ? buildFundFilterBuckets(group.holdings, besContracts) : []),
    [besContracts, group.assetClass, group.holdings],
  );

  const effectiveFundFilter: FundFilterKey =
    fundFilter === "ALL" || fundBuckets.length < 2
      ? "ALL"
      : fundBuckets.some((bucket) => bucket.key === fundFilter)
        ? fundFilter
        : "ALL";

  useEffect(() => {
    if (fundFilter !== "ALL" && !fundBuckets.some((bucket) => bucket.key === fundFilter)) {
      setFundFilter("ALL");
    }
  }, [fundBuckets, fundFilter]);

  const displayedHoldings = useMemo(() => {
    if (effectiveFundFilter === "ALL") return group.holdings;
    return fundBuckets.find((bucket) => bucket.key === effectiveFundFilter)?.holdings ?? group.holdings;
  }, [effectiveFundFilter, fundBuckets, group.holdings]);

  return (
    <section
      data-testid={`category-group-${group.assetClass}`}
      data-view-mode={viewMode}
      className="kr-market-group overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        data-testid={`category-group-toggle-${group.assetClass}`}
        onClick={onToggle}
        className="kr-touch-target flex min-h-[48px] w-full flex-wrap items-center justify-between gap-2 border-0 bg-slate-50 px-3 py-2.5 text-left hover:bg-slate-100"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500" aria-hidden="true">
            {isExpanded ? "▾" : "▸"}
          </span>
          <span className="text-sm font-semibold text-slate-900">{group.label}</span>
          <span className="kr-badge-neutral kr-tabular text-[11px]">{group.holdingCount} varlık</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-right">
          {valueMode ? (
            <>
              <span className="kr-tabular text-sm font-bold text-slate-900">
                <MaskedAmount amount={group.totalValueTry} currency="TRY" />
              </span>
              <span
                data-testid={`category-group-pnl-${group.assetClass}`}
                className="kr-tabular flex items-center gap-2 text-xs font-medium text-slate-600"
              >
                <span>Pay %{group.allocationPct}</span>
                <span aria-hidden="true">·</span>
                <span
                  className="font-semibold"
                  style={{ color: isGroupPositive ? "var(--positive-text)" : "var(--negative-text)" }}
                >
                  <MaskedMetric value={group.pnlPct} isPercentage maskWhenPrivate={false} />
                </span>
              </span>
            </>
          ) : (
            <span
              data-testid={`category-group-pnl-${group.assetClass}`}
              className="kr-tabular rounded px-1.5 py-0.5 text-xs font-semibold"
              style={{
                color: isGroupPositive ? "var(--positive-text)" : "var(--negative-text)",
                backgroundColor: isGroupPositive ? "var(--positive-soft)" : "var(--negative-soft)",
              }}
            >
              Net K/Z <MaskedAmount amount={group.pnlTry} currency="TRY" /> (
              <MaskedMetric value={group.pnlPct} isPercentage maskWhenPrivate={false} />)
            </span>
          )}
        </div>
      </button>

      {isExpanded ? (
        <>
          {group.assetClass === "FUND" && fundBuckets.length >= 2 ? (
            <FundContractFilterBar
              buckets={fundBuckets}
              totalCount={group.holdings.length}
              selectedKey={effectiveFundFilter}
              onSelect={setFundFilter}
            />
          ) : null}
          <ul className="kr-holding-list">
            {displayedHoldings.map((holding) => {
            const pnl = unrealizedPnl(String(holding.marketValueTry), String(holding.costTry));
            const unit = unitPriceTry(String(holding.marketValueTry), String(holding.quantity));
            const title = portfolioHoldingTitle(holding.symbol, holding.name);
            const tone = pnlTone(pnl.pnlPct);
            const secondary = usdTryRate
              ? { amount: tryToUsd(String(holding.marketValueTry), usdTryRate), currency: "USD" as const }
              : { amount: unit, currency: "TRY" as const };
            return (
              <li
                key={holding.id}
                data-testid={`holding-row-${holding.id}`}
                data-symbol={holding.symbol}
              >
                <button
                  type="button"
                  data-testid={`holding-detail-trigger-${holding.id}`}
                  onClick={() => onSelectDetail(holding.id)}
                  className="kr-holding-row"
                >
                  <span className="kr-holding-id">
                    <span className="kr-holding-id-text">
                      <span className="kr-holding-symbol-line">
                        <span className="kr-holding-symbol">{holdingDisplaySymbol(title.symbol)}</span>
                        <span className="kr-holding-quote">
                          {holdingQuoteSuffix(holding.assetClass, holding.currency)}
                        </span>
                      </span>
                      <span className="kr-holding-sub">
                        {title.secondaryName ? <span className="ml-2">{title.secondaryName}</span> : null}
                        <span className="kr-tabular">
                          {isPrivacyMode ? PRIVACY_MASK : formatQty(holding.quantity)} adet
                        </span>
                        {isBefasStateContributionFund(holding) ? (
                          <span
                            data-testid={`holding-bes-state-badge-${holding.id}`}
                            className="kr-badge-amber text-[11px]"
                          >
                            Devlet Katkısı (BEFAS)
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </span>
                  <span className="kr-holding-value">
                    <span className="kr-tabular kr-holding-value-main">
                      <MaskedAmount amount={holding.marketValueTry} currency="TRY" className="kr-tabular" />
                    </span>
                    <span className="kr-tabular kr-holding-value-sub">
                      <MaskedAmount amount={secondary.amount} currency={secondary.currency} className="kr-tabular" />
                    </span>
                  </span>
                  <span className="kr-holding-pnl">
                    <span
                      data-testid={`holding-pnl-${holding.id}`}
                      data-tone={tone}
                      className="kr-pnl-pill"
                    >
                      {signedPctLabel(pnl.pnlPct)}
                    </span>
                    <span
                      className="kr-tabular kr-holding-pnl-amt"
                      style={{
                        color:
                          tone === "positive"
                            ? "var(--positive-text)"
                            : tone === "negative"
                              ? "var(--negative-text)"
                              : "var(--text-secondary)",
                      }}
                    >
                      <MaskedAmount amount={pnl.pnlTry} currency="TRY" className="kr-tabular" />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
