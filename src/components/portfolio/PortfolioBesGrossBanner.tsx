"use client";

import React from "react";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { tr } from "@/content/tr";
import { toDecimal, type BesNetWorthBreakdown } from "@/core/finance";

export interface PortfolioBesGrossBannerProps {
  besBreakdown: BesNetWorthBreakdown | null;
}

/**
 * Hak edilmemiş BES devlet katkısı bulunduğunda Varlıklarım toplamının Brüt olduğunu
 * ve Özet (Net Varlık) ile arasındaki farkı sade Türkçeyle gösterir.
 */
export function PortfolioBesGrossBanner({ besBreakdown }: PortfolioBesGrossBannerProps) {
  if (!besBreakdown || !toDecimal(besBreakdown.unvestedStateContributionTry).gt(0)) {
    return null;
  }

  return (
    <div
      data-testid="portfolio-gross-bes-note"
      className="kr-surface-subtle kr-tabular flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-700"
    >
      <span>
        <strong className="font-semibold text-slate-900">
          {tr.overview.grossTotalIncludingUnvestedBes}:
        </strong>{" "}
        <MaskedAmount amount={besBreakdown.grossPortfolioTry} currency="TRY" />
      </span>
      <span className="text-slate-600">
        {tr.overview.besGrossNetDiffLabel}{" "}
        <strong className="font-semibold text-slate-900">
          <MaskedAmount amount={besBreakdown.unvestedStateContributionTry} currency="TRY" />
        </strong>{" "}
        · Net: <MaskedAmount amount={besBreakdown.netVestedPortfolioTry} currency="TRY" />
      </span>
    </div>
  );
}
