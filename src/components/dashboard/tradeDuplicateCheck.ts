import {
  normalizeMatchSymbol,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type AssetClass,
  type AssetSubType,
  type CustomPortfolio,
  type PortfolioTradeRecord,
  type TradeSide,
} from "@/core/finance";
import type { HoldingRecord } from "./recordTypes";

export interface DuplicateTradeCandidate {
  symbol: string;
  assetClass?: AssetClass;
  subType?: AssetSubType;
  side: TradeSide;
  quantity: string;
  unitPrice: string;
  tradeDate: string;
}

export interface DuplicateTradeMatch {
  holdingId: string;
  portfolioId?: string;
  portfolioName?: string;
  symbol: string;
  tradeDate: string;
  side: TradeSide;
  quantity: string;
  unitPrice: string;
  existingTrade?: PortfolioTradeRecord;
}

function resolveMatchPortfolio(
  holding: HoldingRecord,
  safePortfolios: readonly CustomPortfolio[],
): { portfolioId?: string; portfolioName?: string } {
  if (safePortfolios.length === 0) {
    return holding.portfolioId ? { portfolioId: holding.portfolioId } : {};
  }
  const fallbackId = resolveFallbackPortfolioId(safePortfolios);
  const effectiveId =
    holding.portfolioId && safePortfolios.some((p) => p.id === holding.portfolioId)
      ? holding.portfolioId
      : fallbackId;
  const portfolioName = safePortfolios.find((p) => p.id === effectiveId)?.name;
  return { portfolioId: effectiveId, portfolioName };
}

/**
 * Aynı sembol, yön (ALIM/SATIM), adet, birim fiyat ve işlem tarihine sahip
 * mevcut bir işlem kaydı olup olmadığını decimal.js hassasiyetiyle denetler.
 */
export function findDuplicateManualTrade(
  holdings: ReadonlyArray<HoldingRecord>,
  candidate: DuplicateTradeCandidate,
  portfolios?: readonly CustomPortfolio[],
): DuplicateTradeMatch | null {
  const safePortfolios = portfolios && portfolios.length > 0 ? sanitizeCustomPortfolios(portfolios) : [];
  const cleanSymbol = candidate.symbol.trim().toUpperCase();
  const cleanDate = candidate.tradeDate.trim();
  if (!cleanSymbol || !cleanDate) return null;

  let candQty: ReturnType<typeof toDecimal>;
  let candPrice: ReturnType<typeof toDecimal>;
  try {
    candQty = toDecimal(candidate.quantity);
    candPrice = toDecimal(candidate.unitPrice);
  } catch {
    return null;
  }
  if (!candQty.gt(0) || !candPrice.gt(0)) return null;

  const targetNorm = candidate.assetClass
    ? normalizeMatchSymbol(cleanSymbol, candidate.assetClass, candidate.subType)
    : cleanSymbol;

  for (const holding of holdings) {
    const holdingNorm = normalizeMatchSymbol(holding.symbol, holding.assetClass, holding.subType);
    const symbolMatches =
      holdingNorm === targetNorm || holding.symbol.trim().toUpperCase() === cleanSymbol;
    if (!symbolMatches) continue;

    if (Array.isArray(holding.trades) && holding.trades.length > 0) {
      for (const trade of holding.trades) {
        if (trade.side !== candidate.side || trade.tradeDate !== cleanDate) continue;
        try {
          if (toDecimal(trade.quantity).eq(candQty) && toDecimal(trade.unitPrice).eq(candPrice)) {
            return {
              holdingId: holding.id,
              ...resolveMatchPortfolio(holding, safePortfolios),
              symbol: holding.symbol,
              tradeDate: trade.tradeDate,
              side: trade.side,
              quantity: trade.quantity,
              unitPrice: trade.unitPrice,
              existingTrade: trade,
            };
          }
        } catch {
          // Gecersiz eski kayit atlanir
        }
      }
      continue;
    }

    if (
      candidate.side === "buy" &&
      holding.tradeDate === cleanDate &&
      holding.unitPrice
    ) {
      try {
        if (toDecimal(holding.quantity).eq(candQty) && toDecimal(holding.unitPrice).eq(candPrice)) {
          return {
            holdingId: holding.id,
            ...resolveMatchPortfolio(holding, safePortfolios),
            symbol: holding.symbol,
            tradeDate: holding.tradeDate,
            side: "buy",
            quantity: holding.quantity,
            unitPrice: holding.unitPrice,
          };
        }
      } catch {
        // Gecersiz kayit atlanir
      }
    }
  }

  return null;
}
