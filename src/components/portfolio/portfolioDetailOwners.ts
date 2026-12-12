import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { resolveFallbackPortfolioId, type CustomPortfolio } from "@/core/finance";

export function buildConsolidatedTradeIndex(
  detailBreakdown: readonly HoldingRecord[] | undefined,
  safePortfolios: readonly CustomPortfolio[],
): { tradeOwnerMap: Map<string, string>; tradePortfolioNames: Record<string, string> } {
  const tradeOwnerMap = new Map<string, string>();
  const tradePortfolioNames: Record<string, string> = {};
  if (!detailBreakdown || detailBreakdown.length <= 1) {
    return { tradeOwnerMap, tradePortfolioNames };
  }
  const fallbackId = safePortfolios.length > 0 ? resolveFallbackPortfolioId(safePortfolios) : undefined;
  for (const item of detailBreakdown) {
    const rawId = item.portfolioId;
    const pfId = rawId && safePortfolios.some((p) => p.id === rawId) ? rawId : fallbackId;
    const pfName = pfId ? safePortfolios.find((p) => p.id === pfId)?.name : undefined;
    for (const trade of item.trades ?? []) {
      tradeOwnerMap.set(trade.id, item.id);
      if (pfName) tradePortfolioNames[trade.id] = pfName;
    }
  }
  return { tradeOwnerMap, tradePortfolioNames };
}
