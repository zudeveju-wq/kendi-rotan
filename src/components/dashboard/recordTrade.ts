import Decimal from "decimal.js";
import {
  buildOpeningSeedTrade,
  createAssetHolding,
  normalizeMatchSymbol,
  replayHoldingTrades,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  toDecimal,
  type AssetClass,
  type AssetSubType,
  type CurrencyCode,
  type PortfolioTradeInput,
} from "@/core/finance";
import type { StoredAppState } from "./portfolioStoreDefaults";
import { markDeletedRecords } from "./recordTombstones";
import type {
  HoldingRecord,
  PortfolioTradeEditPatch,
  PortfolioTradeSubmitInput,
} from "./recordTypes";

export { findDuplicateManualTrade, type DuplicateTradeCandidate, type DuplicateTradeMatch } from "./tradeDuplicateCheck";

function resolveSubType(assetClass: AssetClass, subType?: AssetSubType): AssetSubType | undefined {
  if (assetClass === "FUND") {
    return subType ?? "MENKUL_KIYMET";
  }
  if (assetClass === "TL_CASH") {
    return subType ?? "VADESIZ_MEVDUAT";
  }
  return undefined;
}

function estimateMarketValueTry(
  openQuantity: string,
  openCostTry: string,
  usdTryRate: string,
  options: {
    liveUnitPrice?: string;
    livePriceCurrency?: CurrencyCode;
    existing?: HoldingRecord;
  },
): string {
  const openQtyDec = toDecimal(openQuantity);
  if (openQtyDec.lte(0)) return "0.00";

  if (options.liveUnitPrice) {
    try {
      const livePrice = toDecimal(options.liveUnitPrice);
      if (livePrice.gt(0)) {
        let total = openQtyDec.mul(livePrice);
        if (options.livePriceCurrency === "USD") {
          const fx = toDecimal(usdTryRate);
          if (fx.gt(0)) {
            total = total.mul(fx);
          }
        }
        return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
      }
    } catch {
      // Gecersiz canli fiyat durumunda mevcut/maliyet fallback'i kullanilir
    }
  }

  if (options.existing) {
    try {
      const oldQty = toDecimal(options.existing.quantity);
      const oldVal = toDecimal(options.existing.marketValueTry);
      if (oldQty.gt(0) && oldVal.gt(0)) {
        return oldVal.div(oldQty).mul(openQtyDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
      }
    } catch {
      // Fallback maliyet degerine duser
    }
  }

  return toDecimal(openCostTry).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function findMatchingHoldingIndex(
  holdings: ReadonlyArray<HoldingRecord>,
  input: PortfolioTradeSubmitInput,
  resolvedSubType: AssetSubType | undefined,
  targetPortfolioId?: string,
): number {
  if (input.holdingId) {
    return holdings.findIndex((item) => item.id === input.holdingId);
  }
  const targetNorm = normalizeMatchSymbol(input.symbol, input.assetClass, resolvedSubType);
  if (targetPortfolioId) {
    const exactInPortfolio = holdings.findIndex(
      (item) =>
        item.assetClass === input.assetClass &&
        normalizeMatchSymbol(item.symbol, item.assetClass, item.subType) === targetNorm &&
        item.portfolioId === targetPortfolioId,
    );
    if (exactInPortfolio >= 0) return exactInPortfolio;
    if (input.portfolioId) return -1;
  }
  return holdings.findIndex(
    (item) =>
      item.assetClass === input.assetClass &&
      normalizeMatchSymbol(item.symbol, item.assetClass, item.subType) === targetNorm,
  );
}

/**
 * Portfoye islem tabanli alim veya satim uygular.
 * Ayni varlik varsa kademeli alim/satimda WAC ve Gerceklesen K/Z hesaplar.
 * Yoksa yeni varlik olusturur (manuel Guncel Deger girisi olmadan).
 */
export function applyPortfolioTrade(
  state: StoredAppState,
  input: PortfolioTradeSubmitInput,
  ids: { tradeId: string; holdingId: string },
): { state: StoredAppState; holding: HoldingRecord } {
  const cleanSymbol = input.symbol.trim().toUpperCase();
  if (!cleanSymbol) {
    throw new Error("Sembol veya varlık kısa adı zorunludur (örn. THYAO.IS).");
  }

  const resolvedSubType = resolveSubType(input.assetClass, input.subType);
  const safePortfolios = sanitizeCustomPortfolios(state.portfolios);
  const resolvedPortfolioId =
    input.portfolioId && safePortfolios.some((item) => item.id === input.portfolioId)
      ? input.portfolioId
      : resolveFallbackPortfolioId(safePortfolios);
  const existingIndex = findMatchingHoldingIndex(
    state.holdings,
    input,
    resolvedSubType,
    input.portfolioId ? resolvedPortfolioId : undefined,
  );
  const existing = existingIndex >= 0 ? state.holdings[existingIndex] : null;

  if (!existing && input.side === "sell") {
    throw new Error("Portföyde bulunmayan bir varlık için satım işlemi yapılamaz.");
  }

  const nowIso = new Date().toISOString();
  const tradeCurrency: CurrencyCode = input.currency;
  const newTrade: PortfolioTradeInput = {
    id: ids.tradeId,
    side: input.side,
    tradeDate: input.tradeDate,
    quantity: input.quantity,
    unitPrice: input.unitPrice,
    feeAmount: input.feeAmount?.trim() ? input.feeAmount : "0",
    currency: tradeCurrency,
    fxAtTradeDate: input.fxAtTradeDate,
    note: input.note,
    updatedAt: nowIso,
  };

  if (existing) {
    const baseTrades: PortfolioTradeInput[] =
      Array.isArray(existing.trades) && existing.trades.length > 0
        ? existing.trades
        : toDecimal(existing.quantity).gt(0)
          ? [buildOpeningSeedTrade(existing, state.usdTryRate)]
          : [];

    const replay = replayHoldingTrades(existing.id, [...baseTrades, newTrade]);
    const nextMarketValueTry = estimateMarketValueTry(
      replay.openQuantity,
      replay.openCostTry,
      state.usdTryRate,
      {
        liveUnitPrice: input.liveUnitPrice,
        livePriceCurrency: input.livePriceCurrency,
        existing,
      },
    );

    const hasConfirmedLivePrice = Boolean(input.liveUnitPrice?.trim());
    const updated: HoldingRecord = {
      ...existing,
      quantity: replay.openQuantity,
      costTry: replay.openCostTry,
      costUsdHistorical: replay.openCostUsdHistorical,
      averageCostTry: replay.averageCostTry,
      averageCostUsdHistorical: replay.averageCostUsdHistorical,
      realizedPnlTry: replay.totalRealizedPnlTry,
      realizedPnlUsd: replay.totalRealizedPnlUsd,
      marketValueTry: nextMarketValueTry,
      priceAsOf: hasConfirmedLivePrice ? existing.priceAsOf ?? null : null,
      staleSince: hasConfirmedLivePrice ? existing.staleSince ?? null : null,
      tradeDate: replay.lastTradeDate ?? existing.tradeDate,
      unitPrice: replay.lastUnitPrice ?? existing.unitPrice,
      fxAtTradeDate: replay.lastFxAtTradeDate ?? existing.fxAtTradeDate,
      trades: replay.trades,
      updatedAt: nowIso,
    };

    const holdings = state.holdings.slice();
    holdings[existingIndex] = updated;
    return { state: { ...state, holdings }, holding: updated };
  }

  const replay = replayHoldingTrades(ids.holdingId, [newTrade]);
  const initialMarketValueTry = estimateMarketValueTry(
    replay.openQuantity,
    replay.openCostTry,
    state.usdTryRate,
    {
      liveUnitPrice: input.liveUnitPrice,
      livePriceCurrency: input.livePriceCurrency,
    },
  );

  const validated = createAssetHolding({
    id: ids.holdingId,
    symbol: cleanSymbol,
    name: input.name.trim() || cleanSymbol,
    assetClass: input.assetClass,
    ...(resolvedSubType ? { subType: resolvedSubType } : {}),
    currency: tradeCurrency,
    quantity: replay.openQuantity,
    marketValueTry: initialMarketValueTry,
    costTry: replay.openCostTry,
  });

  const created: HoldingRecord = {
    id: validated.id,
    symbol: validated.symbol,
    name: validated.name,
    assetClass: validated.assetClass,
    subType: validated.subType,
    currency: validated.currency,
    quantity: validated.quantity,
    marketValueTry: validated.marketValueTry,
    priceAsOf: input.liveUnitPrice?.trim() ? undefined : null,
    costTry: validated.costTry,
    costUsdHistorical: replay.openCostUsdHistorical,
    averageCostTry: replay.averageCostTry,
    averageCostUsdHistorical: replay.averageCostUsdHistorical,
    realizedPnlTry: replay.totalRealizedPnlTry,
    realizedPnlUsd: replay.totalRealizedPnlUsd,
    tradeDate: replay.lastTradeDate,
    unitPrice: replay.lastUnitPrice,
    fxAtTradeDate: replay.lastFxAtTradeDate,
    trades: replay.trades,
    portfolioId: resolvedPortfolioId,
    updatedAt: nowIso,
  };

  return {
    state: { ...state, holdings: [...state.holdings, created] },
    holding: created,
  };
}

/**
 * Varlik detayindan tekil bir islemi siler ve WAC/gerceklesen K-Z degerlerini yeniden hesaplar.
 */
export function deleteTradeFromHolding(
  state: StoredAppState,
  holdingId: string,
  tradeId: string,
): { state: StoredAppState; holding: HoldingRecord | null } {
  const index = state.holdings.findIndex((item) => item.id === holdingId);
  if (index < 0) {
    throw new Error("Varlık kaydı bulunamadı.");
  }
  const existing = state.holdings[index];
  const currentTrades = existing.trades ?? [];
  const nextTrades = currentTrades.filter((item) => item.id !== tradeId);
  if (nextTrades.length === currentTrades.length) {
    throw new Error("İşlem kaydı bulunamadı.");
  }
  if (nextTrades.length === 0) {
    return {
      state: {
        ...state,
        holdings: state.holdings.filter((item) => item.id !== holdingId),
        deletedRecords: markDeletedRecords(state.deletedRecords, [
          { kind: "trade", id: tradeId },
          { kind: "holding", id: holdingId },
        ]),
      },
      holding: null,
    };
  }

  const replay = replayHoldingTrades(existing.id, nextTrades);
  const nextMarketValueTry = estimateMarketValueTry(
    replay.openQuantity,
    replay.openCostTry,
    state.usdTryRate,
    { existing },
  );

  const updated: HoldingRecord = {
    ...existing,
    quantity: replay.openQuantity,
    costTry: replay.openCostTry,
    costUsdHistorical: replay.openCostUsdHistorical,
    averageCostTry: replay.averageCostTry,
    averageCostUsdHistorical: replay.averageCostUsdHistorical,
    realizedPnlTry: replay.totalRealizedPnlTry,
    realizedPnlUsd: replay.totalRealizedPnlUsd,
    marketValueTry: nextMarketValueTry,
    priceAsOf: null,
    staleSince: null,
    tradeDate: replay.lastTradeDate,
    unitPrice: replay.lastUnitPrice,
    fxAtTradeDate: replay.lastFxAtTradeDate,
    trades: replay.trades,
    updatedAt: new Date().toISOString(),
  };

  const holdings = state.holdings.slice();
  holdings[index] = updated;
  return {
    state: {
      ...state,
      holdings,
      deletedRecords: markDeletedRecords(state.deletedRecords, [{ kind: "trade", id: tradeId }]),
    },
    holding: updated,
  };
}

/**
 * Mevcut bir varlik altindaki tekil islemi (tarih, adet, fiyat, para birimi, kur, komisyon, not)
 * gunceller ve tum defteri replayHoldingTrades ile yeniden hesaplar.
 */
export function updateTradeInHolding(
  state: StoredAppState,
  holdingId: string,
  tradeId: string,
  patch: PortfolioTradeEditPatch,
): { state: StoredAppState; holding: HoldingRecord } {
  const index = state.holdings.findIndex((item) => item.id === holdingId);
  if (index < 0) {
    throw new Error("Varlık kaydı bulunamadı.");
  }
  const existing = state.holdings[index];
  const currentTrades = existing.trades ?? [];
  const tradeIndex = currentTrades.findIndex((item) => item.id === tradeId);
  if (tradeIndex < 0) {
    throw new Error("İşlem kaydı bulunamadı.");
  }

  const nowIso = new Date().toISOString();
  const target = currentTrades[tradeIndex];
  const updatedTrade: PortfolioTradeInput = {
    id: target.id,
    side: target.side,
    tradeDate: patch.tradeDate ?? target.tradeDate,
    quantity: patch.quantity ?? target.quantity,
    unitPrice: patch.unitPrice ?? target.unitPrice,
    feeAmount:
      patch.feeAmount !== undefined
        ? patch.feeAmount.trim() || "0"
        : target.feeAmount,
    currency: patch.currency ?? target.currency,
    fxAtTradeDate: patch.fxAtTradeDate ?? target.fxAtTradeDate,
    note: patch.note !== undefined ? patch.note.trim() || undefined : target.note,
    updatedAt: nowIso,
  };

  const nextTrades: PortfolioTradeInput[] = currentTrades.map((item, idx) =>
    idx === tradeIndex ? updatedTrade : item,
  );
  const replay = replayHoldingTrades(existing.id, nextTrades);
  const nextMarketValueTry = estimateMarketValueTry(
    replay.openQuantity,
    replay.openCostTry,
    state.usdTryRate,
    { existing },
  );

  const updated: HoldingRecord = {
    ...existing,
    currency: replay.trades.length === 1 ? replay.trades[0].currency : existing.currency,
    quantity: replay.openQuantity,
    costTry: replay.openCostTry,
    costUsdHistorical: replay.openCostUsdHistorical,
    averageCostTry: replay.averageCostTry,
    averageCostUsdHistorical: replay.averageCostUsdHistorical,
    realizedPnlTry: replay.totalRealizedPnlTry,
    realizedPnlUsd: replay.totalRealizedPnlUsd,
    marketValueTry: nextMarketValueTry,
    priceAsOf: null,
    staleSince: null,
    tradeDate: replay.lastTradeDate ?? existing.tradeDate,
    unitPrice: replay.lastUnitPrice ?? existing.unitPrice,
    fxAtTradeDate: replay.lastFxAtTradeDate ?? existing.fxAtTradeDate,
    trades: replay.trades,
    updatedAt: nowIso,
  };

  const holdings = state.holdings.slice();
  holdings[index] = updated;
  return { state: { ...state, holdings }, holding: updated };
}
