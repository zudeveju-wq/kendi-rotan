import Decimal from "decimal.js";
import {
  createAssetHolding,
  createCustomPortfolio,
  inferImportAssetMeta,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type BulkAssetDraftItem,
  type CustomPortfolio,
  type ImportedTransaction,
} from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";
import type { HoldingRecord } from "./recordTypes";

export interface BulkHoldingCommitInput {
  symbol: string;
  quantity: string;
  unitPrice: string | null;
  currency: "TRY" | "USD" | "EUR";
  tradeDate: string;
  market?: ImportedTransaction["market"];
  portfolioId: string | null;
  portfolioName: string;
  willCreatePortfolio?: boolean;
}

export interface BulkCommitResult {
  state: StoredAppState;
  createdHoldings: HoldingRecord[];
  createdPortfolios: CustomPortfolio[];
}

export function bulkDraftToCommitInput(item: BulkAssetDraftItem): BulkHoldingCommitInput {
  return {
    symbol: item.symbol,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    currency: item.currency,
    tradeDate: item.tradeDate,
    market: item.market,
    portfolioId: item.portfolioId,
    portfolioName: item.portfolioName,
    willCreatePortfolio: false,
  };
}

export function importedTxToCommitInput(tx: ImportedTransaction): BulkHoldingCommitInput {
  return {
    symbol: tx.symbol,
    quantity: tx.quantity,
    unitPrice: tx.unitPrice,
    currency: tx.currency,
    tradeDate: tx.txDate,
    market: tx.market,
    portfolioId: tx.portfolioId,
    portfolioName: tx.portfolioName,
    willCreatePortfolio: tx.willCreatePortfolio,
  };
}

/**
 * Toplu varlık veya Sade CSV kayıtlarını tek seferde Decimal hassasiyetiyle store durumuna işler.
 * Fiyatı belirtilmemiş satırlarda `0` veya `NaN` birim fiyat yazmaz; piyasa senkronu için boş bırakır.
 */
export function commitBulkAssetsToState(
  state: StoredAppState,
  items: readonly BulkHoldingCommitInput[],
  idFactory: (prefix: string, index: number) => string,
): BulkCommitResult {
  if (items.length === 0) {
    return { state, createdHoldings: [], createdPortfolios: [] };
  }

  let portfolios = sanitizeCustomPortfolios(state.portfolios);
  const createdPortfolios: CustomPortfolio[] = [];
  const createdHoldings: HoldingRecord[] = [];
  const usdTry = new Decimal(state.usdTryRate || "1");
  const safeUsdTry = usdTry.gt(0) ? usdTry : new Decimal(1);
  const nowIso = new Date().toISOString();

  const findPortfolioByName = (name: string): CustomPortfolio | undefined => {
    const key = name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
    return portfolios.find(
      (item) => item.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr") === key,
    );
  };

  items.forEach((item, index) => {
    let targetPortfolioId: string;
    if (item.portfolioId && portfolios.some((p) => p.id === item.portfolioId)) {
      targetPortfolioId = item.portfolioId;
    } else if (item.willCreatePortfolio && item.portfolioName.trim()) {
      const existing = findPortfolioByName(item.portfolioName);
      if (existing) {
        targetPortfolioId = existing.id;
      } else {
        const res = createCustomPortfolio(
          portfolios,
          item.portfolioName,
          idFactory("pf", index),
          nowIso,
          nowIso,
        );
        portfolios = res.portfolios;
        createdPortfolios.push(res.created);
        targetPortfolioId = res.created.id;
      }
    } else {
      targetPortfolioId = resolveFallbackPortfolioId(portfolios);
    }

    const meta = inferImportAssetMeta(item.symbol, item.market, item.currency);
    const qtyDec = new Decimal(item.quantity);
    let marketValueTry = "0.00";
    let costTry = "0.00";
    let unitPriceStored: string | undefined;
    let costUsdHistorical: string | undefined;

    if (item.unitPrice !== null) {
      const priceDec = new Decimal(item.unitPrice);
      if (priceDec.gt(0)) {
        const nativeNotional = qtyDec.mul(priceDec);
        const tryNotional =
          meta.currency === "USD" ? nativeNotional.mul(safeUsdTry) : nativeNotional;
        marketValueTry = tryNotional.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
        costTry = marketValueTry;
        unitPriceStored = priceDec.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
        costUsdHistorical = tryNotional
          .div(safeUsdTry)
          .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
          .toFixed(4);
      }
    }

    const validated = createAssetHolding({
      id: idFactory("h", index),
      symbol: item.symbol,
      name: item.symbol,
      assetClass: meta.assetClass,
      subType: meta.subType,
      currency: meta.currency,
      quantity: qtyDec.toFixed(8),
      marketValueTry,
      costTry,
    });

    createdHoldings.push({
      id: validated.id,
      symbol: validated.symbol,
      name: validated.name,
      assetClass: validated.assetClass,
      subType: validated.subType,
      currency: validated.currency,
      quantity: validated.quantity,
      marketValueTry: validated.marketValueTry,
      costTry: validated.costTry,
      tradeDate: item.tradeDate,
      fxAtTradeDate: safeUsdTry.toFixed(6),
      ...(unitPriceStored ? { unitPrice: unitPriceStored } : {}),
      ...(costUsdHistorical ? { costUsdHistorical } : {}),
      portfolioId: targetPortfolioId,
      updatedAt: nowIso,
    });
  });

  return {
    state: {
      ...state,
      portfolios,
      holdings: [...state.holdings, ...createdHoldings],
    },
    createdHoldings,
    createdPortfolios,
  };
}
