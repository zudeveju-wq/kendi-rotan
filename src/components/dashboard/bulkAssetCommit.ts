import Decimal from "decimal.js";
import {
  buildCsvAssetGroupKey,
  createCustomPortfolio,
  extractExistingImportFingerprints,
  inferImportAssetMeta,
  normalizeMatchSymbol,
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type BulkAssetDraftItem,
  type CustomPortfolio,
  type ImportedTransaction,
  type ProvenanceIssue,
  type TradeSide,
} from "@/core/finance";
import {
  applyPricedBucket,
  applyUnpricedBucket,
  parsePositiveUnitPrice,
  type GroupedCommitBucket,
} from "./bulkAssetCommitHelpers";
import type { StoredAppState } from "./portfolioStoreDefaults";
import type { HoldingRecord } from "./recordTypes";

export interface BulkHoldingCommitInput {
  symbol: string;
  quantity: string;
  unitPrice: string | null;
  currency: "TRY" | "USD" | "EUR";
  tradeDate: string;
  market?: ImportedTransaction["market"];
  txType?: ImportedTransaction["txType"];
  side?: TradeSide;
  feeAmount?: string;
  fxAtTradeDate?: string;
  externalId?: string | null;
  notes?: string;
  fingerprint?: string;
  fileRowNumber?: number;
  quantityColumnIndex?: number;
  quantityColumnHeader?: string;
  quantityRawValue?: string;
  portfolioId: string | null;
  portfolioName: string;
  willCreatePortfolio?: boolean;
}

export interface BulkCommitResult {
  state: StoredAppState;
  createdHoldings: HoldingRecord[];
  updatedHoldings: HoldingRecord[];
  createdPortfolios: CustomPortfolio[];
  warnings: ProvenanceIssue[];
  skippedDuplicateCount: number;
  importedTradeCount: number;
}

export function bulkDraftToCommitInput(item: BulkAssetDraftItem): BulkHoldingCommitInput {
  return {
    symbol: item.symbol,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    currency: item.currency,
    tradeDate: item.tradeDate,
    market: item.market,
    txType: "BUY",
    side: "buy",
    portfolioId: item.portfolioId,
    portfolioName: item.portfolioName,
    willCreatePortfolio: false,
    ...(item.rowNumber !== undefined ? { fileRowNumber: item.rowNumber } : {}),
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
    txType: tx.txType,
    side: tx.txType === "SELL" ? "sell" : "buy",
    feeAmount: tx.feeAmount,
    ...(tx.fxRateExplicit ? { fxAtTradeDate: tx.fxRateUsdTry } : {}),
    externalId: tx.externalId,
    ...(tx.notes ? { notes: tx.notes } : {}),
    fingerprint: tx.fingerprint,
    fileRowNumber: tx.fileRowNumber,
    ...(tx.quantityColumn
      ? {
          quantityColumnIndex: tx.quantityColumn.columnIndex,
          quantityColumnHeader: tx.quantityColumn.columnHeader,
          quantityRawValue: tx.quantityColumn.rawValue,
        }
      : {}),
    portfolioId: tx.portfolioId,
    portfolioName: tx.portfolioName,
    willCreatePortfolio: tx.willCreatePortfolio,
  };
}

/**
 * Toplu varlık veya CSV işlemlerini tek seferde Decimal hassasiyetiyle store durumuna işler.
 * - Aynı (normalize sembol + hedef portföy + varlık sınıfı) satırlarını TEK varlık altında
 *   kronolojik ALIM/SATIM geçmişine (`trades`) birleştirir.
 * - Mevcut portföyde aynı varlık varsa yeni kart açmaz, mevcut varlığın `trades` listesine ekler.
 * - CSV başlangıcından önceki bakiye satışı (Poka-Yoke) durumunda çökmeden Satır/Sütun uyarısı üretir.
 */
export function commitBulkAssetsToState(
  state: StoredAppState,
  items: readonly BulkHoldingCommitInput[],
  idFactory: (prefix: string, index: number) => string,
): BulkCommitResult {
  if (items.length === 0) {
    return {
      state,
      createdHoldings: [],
      updatedHoldings: [],
      createdPortfolios: [],
      warnings: [],
      skippedDuplicateCount: 0,
      importedTradeCount: 0,
    };
  }

  let portfolios = sanitizeCustomPortfolios(state.portfolios);
  const fallbackPortfolioId = resolveFallbackPortfolioId(portfolios);
  const createdPortfolios: CustomPortfolio[] = [];
  const createdHoldings: HoldingRecord[] = [];
  const updatedHoldings: HoldingRecord[] = [];
  const warnings: ProvenanceIssue[] = [];
  const holdings = state.holdings.slice();
  const usdTry = new Decimal(state.usdTryRate || "1");
  const safeUsdTry = usdTry.gt(0) ? usdTry : new Decimal(1);
  const nowIso = new Date().toISOString();

  const knownFingerprints = new Set<string>(extractExistingImportFingerprints(holdings));
  let skippedDuplicateCount = 0;
  let importedTradeCount = 0;
  let tradeSeq = 0;
  let holdingSeq = 0;

  const findPortfolioByName = (name: string): CustomPortfolio | undefined => {
    const key = name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
    return portfolios.find(
      (item) => item.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr") === key,
    );
  };

  const buckets = new Map<string, GroupedCommitBucket>();

  items.forEach((item, index) => {
    if (item.txType === "DIVIDEND") return;
    const cleanFp = item.fingerprint?.trim();
    if (cleanFp) {
      if (knownFingerprints.has(cleanFp)) {
        skippedDuplicateCount += 1;
        return;
      }
      knownFingerprints.add(cleanFp);
    }

    let targetPortfolioId: string;
    if (item.portfolioId && portfolios.some((p) => p.id === item.portfolioId)) {
      targetPortfolioId = item.portfolioId;
    } else if (item.willCreatePortfolio && item.portfolioName.trim()) {
      const existingPf = findPortfolioByName(item.portfolioName);
      if (existingPf) {
        targetPortfolioId = existingPf.id;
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
      targetPortfolioId = fallbackPortfolioId;
    }

    const meta = inferImportAssetMeta(item.symbol, item.market, item.currency);
    const groupKey = buildCsvAssetGroupKey({
      symbol: item.symbol,
      assetClass: meta.assetClass,
      subType: meta.subType,
      portfolioKey: targetPortfolioId,
    });

    const existingBucket = buckets.get(groupKey);
    if (existingBucket) {
      existingBucket.items.push({ item, sourceOrder: index });
    } else {
      buckets.set(groupKey, {
        groupKey,
        targetPortfolioId,
        symbol: item.symbol.trim().toUpperCase(),
        meta,
        items: [{ item, sourceOrder: index }],
      });
    }
  });

  for (const bucket of buckets.values()) {
    const targetNorm = normalizeMatchSymbol(
      bucket.symbol,
      bucket.meta.assetClass,
      bucket.meta.subType,
    );
    const existingIndex = holdings.findIndex(
      (h) =>
        h.assetClass === bucket.meta.assetClass &&
        normalizeMatchSymbol(h.symbol, h.assetClass, h.subType) === targetNorm &&
        (h.portfolioId ?? fallbackPortfolioId) === bucket.targetPortfolioId,
    );
    const existing = existingIndex >= 0 ? holdings[existingIndex] : null;
    const pricedEntries = bucket.items.filter(
      ({ item }) => parsePositiveUnitPrice(item.unitPrice) !== null,
    );
    const unpricedEntries = bucket.items.filter(
      ({ item }) => parsePositiveUnitPrice(item.unitPrice) === null,
    );

    if (pricedEntries.length === 0) {
      const res = applyUnpricedBucket({
        bucket,
        existing,
        safeUsdTry,
        nowIso,
        nextHoldingId: () => idFactory("h", holdingSeq++),
      });
      if (!res) continue;
      if (res.isNew) {
        holdings.push(res.holding);
        createdHoldings.push(res.holding);
      } else {
        holdings[existingIndex] = res.holding;
        updatedHoldings.push(res.holding);
      }
      importedTradeCount += res.importedCount;
      continue;
    }

    const res = applyPricedBucket({
      bucket,
      pricedEntries,
      unpricedEntries,
      existing,
      safeUsdTry,
      nowIso,
      nextHoldingId: () => idFactory("h", holdingSeq++),
      nextTradeId: () => idFactory("tr", tradeSeq++),
    });
    warnings.push(...res.warnings);
    importedTradeCount += res.importedCount;
    if (!res.holding) continue;
    if (res.isNew) {
      holdings.push(res.holding);
      createdHoldings.push(res.holding);
    } else {
      holdings[existingIndex] = res.holding;
      updatedHoldings.push(res.holding);
    }
  }

  return {
    state: { ...state, portfolios, holdings },
    createdHoldings,
    updatedHoldings,
    createdPortfolios,
    warnings,
    skippedDuplicateCount,
    importedTradeCount,
  };
}
