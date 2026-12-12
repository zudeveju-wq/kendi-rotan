import Decimal from "decimal.js";
import type { RenewTermDepositPayload } from "@/components/dashboard/termDepositWrites";
import {
  toDecimal,
  type AssetAllocationItem,
  type AssetClass,
  type PortfolioAllocationSummary,
  type TermDepositInput,
  type TermDepositSummary,
} from "@/core/finance";

export const TERM_DEPOSIT_ALLOCATION_KEY = "TERM_DEPOSIT";
export const TERM_DEPOSIT_ALLOCATION_LABEL = "Vadeli Mevduat";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export interface TermDepositActions {
  add: (input: Omit<TermDepositInput, "id">) => void;
  update: (id: string, patch: Partial<Omit<TermDepositInput, "id">>) => void;
  close: (id: string) => void;
  remove: (id: string) => void;
  renew: (id: string, payload: RenewTermDepositPayload) => void;
}

/**
 * Aktif vadeli mevduatların TL karşılığını likit nakitten ayrı olarak
 * "Vadeli Mevduat" dilimiyle dağılım özetine (%100 decimal.js) ekler.
 * Aktif mevduat yoksa veya tutar <= 0 ise mevcut özeti hiç değiştirmeden döndürür.
 */
export function appendTermDepositToAllocation(
  summary: PortfolioAllocationSummary,
  termDepositSummary: TermDepositSummary | null | undefined,
): PortfolioAllocationSummary {
  if (!termDepositSummary || termDepositSummary.activeCount <= 0) {
    return summary;
  }

  const tdValue = toDecimal(termDepositSummary.totalValueTry);
  if (tdValue.lte(ZERO)) {
    return summary;
  }

  const tdPrincipal = toDecimal(termDepositSummary.totalPrincipalTry);
  const totalValue = toDecimal(summary.totalValueTry).plus(tdValue);
  const totalCost = toDecimal(summary.totalCostTry).plus(tdPrincipal);
  const totalPnl = totalValue.minus(totalCost);
  const returnPct = totalCost.gt(ZERO) ? totalPnl.div(totalCost).mul(HUNDRED) : ZERO;

  const existingItems: AssetAllocationItem[] = summary.items.map((item) => {
    const val = toDecimal(item.valueTry);
    const pct = totalValue.gt(ZERO) ? val.div(totalValue).mul(HUNDRED) : ZERO;
    return {
      ...item,
      allocationPct: pct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    };
  });

  const tdPct = totalValue.gt(ZERO) ? tdValue.div(totalValue).mul(HUNDRED) : ZERO;
  const termDepositItem: AssetAllocationItem = {
    assetClass: TERM_DEPOSIT_ALLOCATION_KEY as AssetClass,
    label: TERM_DEPOSIT_ALLOCATION_LABEL,
    valueTry: tdValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    costTry: tdPrincipal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    allocationPct: tdPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    holdingCount: termDepositSummary.activeCount,
    delayedCount: 0,
    staleCount: 0,
    subBreakdowns: [],
  };

  return {
    ...summary,
    totalValueTry: totalValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    totalCostTry: totalCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    totalPnlTry: totalPnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    returnPct: returnPct.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    holdingCount: summary.holdingCount + termDepositSummary.activeCount,
    items: [...existingItems, termDepositItem],
  };
}
