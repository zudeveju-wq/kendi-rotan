import Decimal from "decimal.js";
import {
  buildOpeningSeedTrade,
  createAssetHolding,
  getAssetClassMetadata,
  inferImportAssetMeta,
  replayCsvTradesWithShortfallGuard,
  toDecimal,
  type GuardedCsvTradeInput,
  type ProvenanceIssue,
  type TradeSide,
} from "@/core/finance";
import type { BulkHoldingCommitInput } from "./bulkAssetCommit";
import type { HoldingRecord } from "./recordTypes";

export interface GroupedCommitBucket {
  groupKey: string;
  targetPortfolioId: string;
  symbol: string;
  meta: ReturnType<typeof inferImportAssetMeta>;
  items: Array<{ item: BulkHoldingCommitInput; sourceOrder: number }>;
}

export function resolvePositiveFx(raw: string | undefined, fallback: Decimal): string {
  if (raw && raw.trim()) {
    try {
      const dec = new Decimal(raw.trim().replace(",", "."));
      if (dec.isFinite() && dec.gt(0)) {
        return dec.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
      }
    } catch {
      // Varsayilan kura duser
    }
  }
  return fallback.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
}

export function estimateUpdatedMarketValueTry(
  openQuantity: string,
  openCostTry: string,
  existing?: HoldingRecord,
): string {
  const openQty = toDecimal(openQuantity);
  if (openQty.lte(0)) return "0.00";
  if (existing) {
    try {
      const oldQty = toDecimal(existing.quantity);
      const oldVal = toDecimal(existing.marketValueTry);
      if (oldQty.gt(0) && oldVal.gt(0)) {
        return oldVal.div(oldQty).mul(openQty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
      }
    } catch {
      // Maliyet fallback'i kullanilir
    }
  }
  return toDecimal(openCostTry).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function mergeFingerprints(
  existing: readonly string[] | undefined,
  added: ReadonlyArray<string | undefined>,
): string[] | undefined {
  const set = new Set<string>(existing ?? []);
  for (const fp of added) {
    const clean = fp?.trim();
    if (clean) set.add(clean);
  }
  return set.size > 0 ? Array.from(set) : undefined;
}

export function parsePositiveUnitPrice(raw: string | null): Decimal | null {
  if (raw === null) return null;
  try {
    const dec = new Decimal(raw);
    return dec.isFinite() && dec.gt(0) ? dec : null;
  } catch {
    return null;
  }
}

export function applyUnpricedBucket(params: {
  bucket: GroupedCommitBucket;
  existing: HoldingRecord | null;
  safeUsdTry: Decimal;
  nowIso: string;
  nextHoldingId: () => string;
}): { holding: HoldingRecord; isNew: boolean; importedCount: number } | null {
  const { bucket, existing, safeUsdTry, nowIso, nextHoldingId } = params;
  const buyQty = bucket.items.reduce((acc, { item }) => {
    const side = item.side ?? (item.txType === "SELL" ? "sell" : "buy");
    return side === "sell" ? acc : acc.plus(new Decimal(item.quantity));
  }, new Decimal(0));
  if (buyQty.lte(0)) return null;

  const allBatchFps = bucket.items.map(({ item }) => item.fingerprint);
  if (existing) {
    return {
      holding: {
        ...existing,
        quantity: new Decimal(existing.quantity).plus(buyQty).toFixed(8),
        priceAsOf: null,
        staleSince: null,
        importFingerprints: mergeFingerprints(existing.importFingerprints, allBatchFps),
        updatedAt: nowIso,
      },
      isNew: false,
      importedCount: bucket.items.length,
    };
  }

  const validated = createAssetHolding({
    id: nextHoldingId(),
    symbol: bucket.symbol,
    name: bucket.symbol,
    assetClass: bucket.meta.assetClass,
    subType: bucket.meta.subType,
    currency: bucket.meta.currency,
    quantity: buyQty.toFixed(8),
    marketValueTry: "0.00",
    costTry: "0.00",
  });
  return {
    holding: {
      id: validated.id,
      symbol: validated.symbol,
      name: validated.name,
      assetClass: validated.assetClass,
      subType: validated.subType,
      currency: validated.currency,
      quantity: validated.quantity,
      marketValueTry: validated.marketValueTry,
      costTry: validated.costTry,
      tradeDate: bucket.items[bucket.items.length - 1]?.item.tradeDate,
      fxAtTradeDate: safeUsdTry.toFixed(6),
      portfolioId: bucket.targetPortfolioId,
      importFingerprints: mergeFingerprints(undefined, allBatchFps),
      updatedAt: nowIso,
    },
    isNew: true,
    importedCount: bucket.items.length,
  };
}

export function applyPricedBucket(params: {
  bucket: GroupedCommitBucket;
  pricedEntries: GroupedCommitBucket["items"];
  unpricedEntries: GroupedCommitBucket["items"];
  existing: HoldingRecord | null;
  safeUsdTry: Decimal;
  nowIso: string;
  nextHoldingId: () => string;
  nextTradeId: () => string;
}): {
  holding: HoldingRecord | null;
  isNew: boolean;
  warnings: ProvenanceIssue[];
  importedCount: number;
} {
  const { bucket, pricedEntries, unpricedEntries, existing, safeUsdTry, nowIso, nextHoldingId, nextTradeId } = params;
  const holdingId = existing ? existing.id : nextHoldingId();
  const baseTrades: GuardedCsvTradeInput[] = existing
    ? Array.isArray(existing.trades) && existing.trades.length > 0
      ? existing.trades.map((tr, idx) => ({ ...tr, sourceOrder: -100000 + idx }))
      : toDecimal(existing.quantity).gt(0) && toDecimal(existing.costTry).gt(0)
        ? [{ ...buildOpeningSeedTrade(existing, safeUsdTry.toFixed(6)), sourceOrder: -100000 }]
        : []
    : [];

  const usedIds = new Set(baseTrades.map((t) => t.id));
  const incomingTrades: GuardedCsvTradeInput[] = pricedEntries.map(({ item, sourceOrder }) => {
    let candidateId = nextTradeId();
    while (usedIds.has(candidateId)) candidateId = nextTradeId();
    usedIds.add(candidateId);
    const side: TradeSide = item.side ?? (item.txType === "SELL" ? "sell" : "buy");
    const priceDec = parsePositiveUnitPrice(item.unitPrice)!;
    const feeDec = item.feeAmount ? new Decimal(item.feeAmount) : new Decimal(0);
    return {
      id: candidateId,
      side,
      tradeDate: item.tradeDate,
      quantity: new Decimal(item.quantity).toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8),
      unitPrice: priceDec.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8),
      feeAmount: feeDec.gt(0) ? feeDec.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8) : "0",
      currency: item.currency === "USD" ? "USD" : "TRY",
      fxAtTradeDate: resolvePositiveFx(item.fxAtTradeDate, safeUsdTry),
      ...(item.notes?.trim() ? { note: item.notes.trim() } : {}),
      ...(item.externalId?.trim() ? { externalId: item.externalId.trim() } : {}),
      ...(item.fingerprint?.trim() ? { importFingerprint: item.fingerprint.trim() } : {}),
      ...(item.fileRowNumber !== undefined ? { fileRowNumber: item.fileRowNumber } : {}),
      ...(item.quantityColumnIndex !== undefined ? { quantityColumnIndex: item.quantityColumnIndex } : {}),
      ...(item.quantityColumnHeader ? { quantityColumnHeader: item.quantityColumnHeader } : {}),
      ...(item.quantityRawValue ? { quantityRawValue: item.quantityRawValue } : {}),
      sourceOrder,
      updatedAt: nowIso,
    };
  });

  const guarded = replayCsvTradesWithShortfallGuard(holdingId, [...baseTrades, ...incomingTrades]);
  const allBatchFps = bucket.items.map(({ item }) => item.fingerprint);

  if (!guarded.replay) {
    if (existing && guarded.skippedShortfallFingerprints.length > 0) {
      return {
        holding: {
          ...existing,
          importFingerprints: mergeFingerprints(existing.importFingerprints, guarded.skippedShortfallFingerprints),
          updatedAt: nowIso,
        },
        isNew: false,
        warnings: guarded.warnings,
        importedCount: 0,
      };
    }
    return { holding: null, isNew: false, warnings: guarded.warnings, importedCount: 0 };
  }

  const replay = guarded.replay;
  const extraUnpricedQty = unpricedEntries.reduce((acc, { item }) => {
    const side = item.side ?? (item.txType === "SELL" ? "sell" : "buy");
    return side === "sell" ? acc : acc.plus(new Decimal(item.quantity));
  }, new Decimal(0));
  const finalOpenQty = new Decimal(replay.openQuantity).plus(extraUnpricedQty).toFixed(8);
  const nextMarketValueTry = estimateUpdatedMarketValueTry(finalOpenQty, replay.openCostTry, existing ?? undefined);
  const mergedFps = mergeFingerprints(existing?.importFingerprints, [
    ...allBatchFps,
    ...guarded.skippedShortfallFingerprints,
  ]);
  const appliedIncomingCount = Math.max(0, replay.trades.length - baseTrades.length);

  if (existing) {
    return {
      holding: {
        ...existing,
        quantity: finalOpenQty,
        marketValueTry: nextMarketValueTry,
        priceAsOf: null,
        staleSince: null,
        costTry: replay.openCostTry,
        costUsdHistorical: replay.openCostUsdHistorical,
        averageCostTry: replay.averageCostTry,
        averageCostUsdHistorical: replay.averageCostUsdHistorical,
        realizedPnlTry: replay.totalRealizedPnlTry,
        realizedPnlUsd: replay.totalRealizedPnlUsd,
        tradeDate: replay.lastTradeDate ?? existing.tradeDate,
        unitPrice: replay.lastUnitPrice ?? existing.unitPrice,
        fxAtTradeDate: replay.lastFxAtTradeDate ?? existing.fxAtTradeDate,
        trades: replay.trades,
        importFingerprints: mergedFps,
        updatedAt: nowIso,
      },
      isNew: false,
      warnings: guarded.warnings,
      importedCount: appliedIncomingCount,
    };
  }

  const openQtyDec = new Decimal(finalOpenQty);
  const classMeta = getAssetClassMetadata(bucket.meta.assetClass, bucket.meta.subType);
  const validated = openQtyDec.gt(0)
    ? createAssetHolding({
        id: holdingId,
        symbol: bucket.symbol,
        name: bucket.symbol,
        assetClass: bucket.meta.assetClass,
        subType: bucket.meta.subType,
        currency: bucket.meta.currency,
        quantity: finalOpenQty,
        marketValueTry: nextMarketValueTry,
        priceAsOf: null,
        staleSince: null,
        costTry: replay.openCostTry,
      })
    : null;

  return {
    holding: {
      id: validated?.id ?? holdingId,
      symbol: validated?.symbol ?? bucket.symbol,
      name: validated?.name ?? bucket.symbol,
      assetClass: validated?.assetClass ?? classMeta.assetClass,
      subType: validated?.subType ?? classMeta.subType,
      currency: validated?.currency ?? bucket.meta.currency,
      quantity: validated?.quantity ?? "0.00000000",
      marketValueTry: validated?.marketValueTry ?? "0.00",
      priceAsOf: null,
      costTry: validated?.costTry ?? "0.00",
      costUsdHistorical: replay.openCostUsdHistorical,
      averageCostTry: replay.averageCostTry,
      averageCostUsdHistorical: replay.averageCostUsdHistorical,
      realizedPnlTry: replay.totalRealizedPnlTry,
      realizedPnlUsd: replay.totalRealizedPnlUsd,
      tradeDate: replay.lastTradeDate,
      unitPrice: replay.lastUnitPrice,
      fxAtTradeDate: replay.lastFxAtTradeDate,
      trades: replay.trades,
      portfolioId: bucket.targetPortfolioId,
      importFingerprints: mergedFps,
      updatedAt: nowIso,
    },
    isNew: true,
    warnings: guarded.warnings,
    importedCount: appliedIncomingCount,
  };
}
