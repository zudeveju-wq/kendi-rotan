import Decimal from "decimal.js";
import {
  isValidIsoDate,
  replayHoldingTrades,
  type PortfolioTradeInput,
} from "@/core/finance";
import type { ActionToastTone } from "@/components/ui/ActionToastProvider";
import { parsePositiveFxRate } from "./historicalFxClient";
import type { StoredAppState } from "./portfolioStoreDefaults";
import type { HoldingRecord } from "./recordTypes";

export interface HistoricalFxRefreshSummary {
  updatedTradeCount: number;
  updatedHoldingCount: number;
  unchangedTradeCount: number;
  failedDateCount: number;
  totalTradeCount: number;
}

/**
 * Verilen varlıklardaki (veya tek bir varlıktaki) tüm işlemlerin benzersiz geçerli ISO tarihlerini döner.
 */
export function collectUniqueTradeDates(
  holdings: readonly HoldingRecord[],
  holdingId?: string,
): string[] {
  const dates = new Set<string>();
  for (const holding of holdings) {
    if (holdingId && holding.id !== holdingId) {
      continue;
    }
    if (!Array.isArray(holding.trades) || holding.trades.length === 0) {
      continue;
    }
    for (const trade of holding.trades) {
      const clean = typeof trade.tradeDate === "string" ? trade.tradeDate.trim() : "";
      if (isValidIsoDate(clean)) {
        dates.add(clean);
      }
    }
  }
  return Array.from(dates);
}

/**
 * Tek bir varlığın tüm işlemlerini `ratesByDate` içindeki pozitif tarihsel USD/TRY kurlarıyla
 * `replayHoldingTrades` üzerinden Decimal hassasiyetiyle yeniden mühürler.
 * Poka-Yoke: 0, NaN, negatif veya eksik kurlar asla mevcut `fxAtTradeDate` değerini bozmaz.
 */
export function applyHistoricalFxRatesToHolding(
  holding: HoldingRecord,
  ratesByDate: ReadonlyMap<string, string>,
  nowIso: string = new Date().toISOString(),
): {
  holding: HoldingRecord;
  updatedTradeCount: number;
  unchangedTradeCount: number;
} {
  const trades = holding.trades;
  if (!Array.isArray(trades) || trades.length === 0) {
    return { holding, updatedTradeCount: 0, unchangedTradeCount: 0 };
  }

  let updatedTradeCount = 0;
  let unchangedTradeCount = 0;

  const nextTrades: PortfolioTradeInput[] = trades.map((trade) => {
    const candidate = parsePositiveFxRate(ratesByDate.get(trade.tradeDate));
    if (!candidate) {
      unchangedTradeCount += 1;
      return trade;
    }
    let isDifferent = true;
    try {
      const currentDec = new Decimal(trade.fxAtTradeDate);
      const nextDec = new Decimal(candidate);
      if (currentDec.eq(nextDec)) {
        isDifferent = false;
      }
    } catch {
      isDifferent = true;
    }

    if (!isDifferent) {
      unchangedTradeCount += 1;
      return trade;
    }

    updatedTradeCount += 1;
    return {
      id: trade.id,
      side: trade.side,
      tradeDate: trade.tradeDate,
      quantity: trade.quantity,
      unitPrice: trade.unitPrice,
      feeAmount: trade.feeAmount,
      currency: trade.currency,
      fxAtTradeDate: candidate,
      ...(trade.note ? { note: trade.note } : {}),
      ...(trade.externalId ? { externalId: trade.externalId } : {}),
      ...(trade.importFingerprint ? { importFingerprint: trade.importFingerprint } : {}),
      updatedAt: nowIso,
    };
  });

  if (updatedTradeCount === 0) {
    return { holding, updatedTradeCount: 0, unchangedTradeCount };
  }

  const replay = replayHoldingTrades(holding.id, nextTrades);

  const updatedHolding: HoldingRecord = {
    ...holding,
    quantity: replay.openQuantity,
    costTry: replay.openCostTry,
    costUsdHistorical: replay.openCostUsdHistorical,
    averageCostTry: replay.averageCostTry,
    averageCostUsdHistorical: replay.averageCostUsdHistorical,
    realizedPnlTry: replay.totalRealizedPnlTry,
    realizedPnlUsd: replay.totalRealizedPnlUsd,
    tradeDate: replay.lastTradeDate ?? holding.tradeDate,
    unitPrice: replay.lastUnitPrice ?? holding.unitPrice,
    fxAtTradeDate: replay.lastFxAtTradeDate ?? holding.fxAtTradeDate,
    trades: replay.trades,
    updatedAt: nowIso,
  };

  return {
    holding: updatedHolding,
    updatedTradeCount,
    unchangedTradeCount,
  };
}

/**
 * Portföy genelinde veya tek bir varlıkta tarihsel kur güncellemesini durum nesnesine uygular.
 */
export function applyHistoricalFxRatesToState(
  state: StoredAppState,
  ratesByDate: ReadonlyMap<string, string>,
  options: { holdingId?: string; failedDateCount?: number; nowIso?: string } = {},
): {
  state: StoredAppState;
  summary: HistoricalFxRefreshSummary;
} {
  const nowIso = options.nowIso ?? new Date().toISOString();
  let updatedTradeCount = 0;
  let updatedHoldingCount = 0;
  let unchangedTradeCount = 0;
  let totalTradeCount = 0;

  const nextHoldings = state.holdings.map((holding) => {
    if (options.holdingId && holding.id !== options.holdingId) {
      return holding;
    }
    const tradeCount = Array.isArray(holding.trades) ? holding.trades.length : 0;
    totalTradeCount += tradeCount;
    if (tradeCount === 0) {
      return holding;
    }

    const res = applyHistoricalFxRatesToHolding(holding, ratesByDate, nowIso);
    updatedTradeCount += res.updatedTradeCount;
    unchangedTradeCount += res.unchangedTradeCount;
    if (res.updatedTradeCount > 0) {
      updatedHoldingCount += 1;
      return res.holding;
    }
    return holding;
  });

  const summary: HistoricalFxRefreshSummary = {
    updatedTradeCount,
    updatedHoldingCount,
    unchangedTradeCount,
    failedDateCount: options.failedDateCount ?? 0,
    totalTradeCount,
  };

  if (updatedTradeCount === 0) {
    return { state, summary };
  }

  return {
    state: {
      ...state,
      holdings: nextHoldings,
    },
    summary,
  };
}

export function formatHistoricalFxRefreshToast(
  summary: HistoricalFxRefreshSummary,
  scope: "holding" | "portfolio",
): { message: string; tone: ActionToastTone } {
  if (summary.totalTradeCount === 0) {
    return { message: "Güncellenecek tarihli işlem bulunamadı.", tone: "info" };
  }
  if (summary.updatedTradeCount > 0) {
    const base =
      scope === "portfolio"
        ? `${summary.updatedHoldingCount} varlıkta ${summary.updatedTradeCount} işlemin tarihsel kuru güncellendi.`
        : `${summary.updatedTradeCount} işlemin tarihsel kuru güncellendi.`;
    const suffix =
      summary.failedDateCount > 0
        ? ` (${summary.failedDateCount} tarihte mevcut kur korundu.)`
        : "";
    return { message: `${base}${suffix}`, tone: "success" };
  }
  if (summary.failedDateCount > 0) {
    return {
      message: "Tarihsel kurlar alınamadı; mevcut kurlar korundu.",
      tone: "info",
    };
  }
  return {
    message: "Tüm işlemlerin tarihsel kurları zaten güncel.",
    tone: "info",
  };
}
