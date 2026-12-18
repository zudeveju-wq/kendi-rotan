"use client";

import React from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import { toDecimal } from "@/core/finance";
import type { CategoryValuationSummary } from "@/core/finance/portfolioGrouping";

export function CategoryValuationSummaryStrip({
  valueTry,
  costTry,
  pnlTry,
  pnlPct,
}: Pick<CategoryValuationSummary, "valueTry" | "costTry" | "pnlTry" | "pnlPct">) {
  const positive = toDecimal(pnlTry).gte(0);
  return (
    <p
      data-testid="category-valuation-summary"
      className="kr-tabular mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600"
    >
      <span>
        {tr.overview.valuationSummaryValue} <MaskedAmount amount={valueTry} currency="TRY" />
      </span>
      <span>
        {tr.overview.valuationSummaryCost} <MaskedAmount amount={costTry} currency="TRY" />
      </span>
      <span
        data-testid="category-valuation-pnl"
        className="font-semibold"
        style={{ color: positive ? "var(--positive-text)" : "var(--negative-text)" }}
      >
        {tr.overview.valuationSummaryPnl} <MaskedAmount amount={pnlTry} currency="TRY" /> (
        <MaskedMetric value={pnlPct} isPercentage maskWhenPrivate={false} />)
      </span>
    </p>
  );
}
