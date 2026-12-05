import type {
  BesAllocationFundInput,
  BesExistingFundPosition,
  BesMonthlyContributionPlan,
  BesRebalancePlan,
} from "@/core/finance/besAllocationBasket";
import {
  calculateBesRebalance,
  calculateMonthlyBesContribution,
  summarizeBesWeights,
} from "@/core/finance/besAllocationBasket";
import type { BesBasketTemplate } from "@/components/dashboard/portfolioStoreDefaults";
import {
  canonicalLocaleDecimal,
  sanitizeBesBasketTemplate,
} from "@/components/dashboard/recordSanitizers";

export interface BesFundDraft {
  key: string;
  symbol: string;
  weightPercent: string;
  unitPrice: string;
}

type FundSeed = { symbol: string; weightPercent: string; unitPrice?: string };

export function seedBesFundDrafts(initial?: ReadonlyArray<FundSeed>): BesFundDraft[] {
  if (!initial || initial.length === 0) {
    return [{ key: "bes-fund-1", symbol: "", weightPercent: "", unitPrice: "" }];
  }
  return initial.map((row, index) => ({
    key: `bes-fund-${index + 1}`,
    symbol: row.symbol,
    weightPercent: row.weightPercent,
    unitPrice: row.unitPrice ?? "",
  }));
}

export function isBlankBesDraft(rows: ReadonlyArray<BesFundDraft>): boolean {
  return (
    rows.length === 1 &&
    !rows[0]?.symbol.trim() &&
    !rows[0]?.weightPercent.trim() &&
    !rows[0]?.unitPrice.trim()
  );
}

export function collectBesFundInputs(
  rows: ReadonlyArray<BesFundDraft>,
  priceDate: string,
): BesAllocationFundInput[] | null {
  const active = rows.filter((row) => row.symbol.trim() || row.weightPercent.trim() || row.unitPrice.trim());
  if (active.length === 0) {
    return [];
  }
  if (active.some((row) => !row.symbol.trim() || !row.weightPercent.trim() || !row.unitPrice.trim())) {
    return null;
  }
  return active.map((row) => ({
    symbol: row.symbol,
    weightPercent: canonicalLocaleDecimal(row.weightPercent),
    unitPrice: canonicalLocaleDecimal(row.unitPrice),
    ...(priceDate ? { priceDate } : {}),
  }));
}

/** Yüzde toplamı 100 olan dağılımı kasaya yazılacak şablona çevirir. Fiyat dahil edilmez. */
export function besTemplateFromDrafts(
  rows: ReadonlyArray<BesFundDraft>,
  includeStateContribution: boolean,
  stateSymbol: string,
): BesBasketTemplate | null {
  const active = rows.filter((row) => row.symbol.trim() || row.weightPercent.trim() || row.unitPrice.trim());
  if (active.length === 0 || active.some((row) => !row.symbol.trim() || !row.weightPercent.trim())) {
    return null;
  }
  try {
    const summary = summarizeBesWeights(active.map((row) => canonicalLocaleDecimal(row.weightPercent)));
    if (!summary.isHundred) {
      return null;
    }
  } catch {
    return null;
  }
  return sanitizeBesBasketTemplate({
    funds: active.map((row) => ({ symbol: row.symbol, weightPercent: row.weightPercent })),
    includeStateContribution,
    stateSymbol,
  });
}

export function summarizeBesDraftWeights(rows: readonly BesFundDraft[]): {
  totalPercent: string;
  isHundred: boolean;
  error: string | null;
} {
  const active = rows.filter((row) => row.symbol.trim() || row.weightPercent.trim() || row.unitPrice.trim());
  const weights = active
    .map((row) => row.weightPercent.trim())
    .filter((value) => value.length > 0)
    .map((value) => canonicalLocaleDecimal(value));
  const complete =
    active.length > 0 && active.every((row) => row.symbol.trim() && row.weightPercent.trim() && row.unitPrice.trim());
  if (weights.length === 0) {
    return { totalPercent: "0.00", isHundred: false, error: null };
  }
  try {
    const summary = summarizeBesWeights(weights);
    return { ...summary, isHundred: summary.isHundred && complete, error: null };
  } catch (err) {
    return { totalPercent: "0.00", isHundred: false, error: err instanceof Error ? err.message : "Yüzde okunamadı." };
  }
}

export function buildBesBasketPreview(input: {
  funds: readonly BesFundDraft[];
  tradeDate: string;
  katkiTL: string;
  balanceTL: string;
  includeState: boolean;
  stateSymbol: string;
  statePrice: string;
  action: "contribution" | "rebalance";
  isHundred: boolean;
  existingPositions: readonly BesExistingFundPosition[];
}): {
  error: string | null;
  contribution: BesMonthlyContributionPlan | null;
  rebalance: BesRebalancePlan | null;
} {
  const rows = collectBesFundInputs(input.funds, input.tradeDate);
  if (rows === null) {
    return { error: "Her fon için sembol, yüzde ve BEFAS birim fiyatı girin.", contribution: null, rebalance: null };
  }
  if (rows.length === 0 || !input.isHundred) {
    return { error: null, contribution: null, rebalance: null };
  }
  let contribution: BesMonthlyContributionPlan | null = null;
  let rebalance: BesRebalancePlan | null = null;
  let contributionError: string | null = null;
  let rebalanceError: string | null = null;
  if (input.katkiTL.trim()) {
    try {
      contribution = calculateMonthlyBesContribution({
        contributionDate: input.tradeDate,
        katkiTL: canonicalLocaleDecimal(input.katkiTL),
        funds: rows,
        includeStateContribution: input.includeState,
        ...(input.includeState
          ? {
              stateContribution: {
                symbol: input.stateSymbol,
                unitPrice: canonicalLocaleDecimal(input.statePrice),
                priceDate: input.tradeDate,
                name: "Devlet Katkısı",
              },
            }
          : {}),
      });
    } catch (err) {
      contributionError = err instanceof Error ? err.message : "BES planı hesaplanamadı.";
    }
  }
  if (input.balanceTL.trim()) {
    try {
      rebalance = calculateBesRebalance({
        tradeDate: input.tradeDate,
        toplamMevcutBirikimTL: canonicalLocaleDecimal(input.balanceTL),
        funds: rows,
        existingPositions: input.existingPositions,
      });
    } catch (err) {
      rebalanceError = err instanceof Error ? err.message : "BES planı hesaplanamadı.";
    }
  }
  return {
    error: input.action === "rebalance" ? rebalanceError : contributionError,
    contribution,
    rebalance,
  };
}
