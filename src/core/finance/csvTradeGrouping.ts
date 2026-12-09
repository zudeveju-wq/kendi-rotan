import Decimal from "decimal.js";
import type { AssetClass, AssetSubType } from "./assetClasses";
import {
  resolveFallbackPortfolioId,
  sanitizeCustomPortfolios,
  type CustomPortfolio,
} from "./customPortfolios";
import { inferImportAssetMeta } from "./importAssetMeta";
import type { ImportedTransaction } from "./importEngine";
import { makeProvenanceIssue, type ProvenanceIssue } from "./importProvenance";
import { normalizeMatchSymbol } from "./marketValuation";
import {
  replayHoldingTrades,
  type PortfolioTradeInput,
  type PortfolioTradeReplayResult,
} from "./portfolioTradeEngine";
import type { NumericString, TradeSide } from "./types";
import { QUANTITY_SCALE } from "./usdCostEngine";

const ZERO = new Decimal(0);

export interface CsvGroupHoldingLike {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  quantity: NumericString;
  portfolioId?: string;
  trades?: ReadonlyArray<{ importFingerprint?: string; externalId?: string }>;
  importFingerprints?: readonly string[];
}

export interface GuardedCsvTradeInput extends PortfolioTradeInput {
  quantityColumnIndex?: number;
  quantityColumnHeader?: string;
  quantityRawValue?: string;
  sourceOrder?: number;
}

export interface ShortfallGuardedReplayResult {
  replay: PortfolioTradeReplayResult | null;
  warnings: ProvenanceIssue[];
  appliedTradeCount: number;
  skippedShortfallFingerprints: string[];
}

export interface CsvImportGroupSummary {
  groupKey: string;
  symbol: string;
  normalizedSymbol: string;
  assetClass: AssetClass;
  portfolioName: string;
  willCreatePortfolio: boolean;
  matchesExistingHolding: boolean;
  totalCount: number;
  buyCount: number;
  sellCount: number;
}

export interface CsvImportGroupingAnalysis {
  totalTransactions: number;
  uniqueAssetCount: number;
  groups: CsvImportGroupSummary[];
  shortfallWarnings: ProvenanceIssue[];
}

function formatQtyShort(value: Decimal): string {
  return value.toFixed(QUANTITY_SCALE).replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}

/** Mevcut varlıkların işlem geçmişi ve metadata kayıtlarından bilinen CSV parmak izlerini toplar. */
export function extractExistingImportFingerprints(
  holdings?: ReadonlyArray<CsvGroupHoldingLike>,
): string[] {
  if (!holdings || holdings.length === 0) return [];
  const seen = new Set<string>();
  for (const holding of holdings) {
    for (const fp of holding.importFingerprints ?? []) {
      const clean = fp.trim();
      if (clean) seen.add(clean);
    }
    for (const trade of holding.trades ?? []) {
      const clean = trade.importFingerprint?.trim();
      if (clean) seen.add(clean);
    }
  }
  return Array.from(seen);
}

/** Aynı (normalize sembol + hedef portföy + varlık sınıfı) satırları için deterministik grup anahtarı üretir. */
export function buildCsvAssetGroupKey(params: {
  symbol: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  portfolioKey: string;
}): string {
  const normSymbol = normalizeMatchSymbol(params.symbol, params.assetClass, params.subType);
  return `${params.portfolioKey}::${params.assetClass}::${params.subType ?? ""}::${normSymbol}`;
}

export function compareChronologicalCsvItems(
  left: { tradeDate: string; externalId?: string | null; fileRowNumber?: number; side?: TradeSide; sourceOrder?: number },
  right: { tradeDate: string; externalId?: string | null; fileRowNumber?: number; side?: TradeSide; sourceOrder?: number },
): number {
  if (left.tradeDate !== right.tradeDate) return left.tradeDate < right.tradeDate ? -1 : 1;
  const leftExt = left.externalId?.trim() ?? "";
  const rightExt = right.externalId?.trim() ?? "";
  if (leftExt && rightExt && leftExt !== rightExt) return leftExt < rightExt ? -1 : 1;
  if (
    typeof left.fileRowNumber === "number" &&
    typeof right.fileRowNumber === "number" &&
    left.fileRowNumber !== right.fileRowNumber
  ) {
    return left.fileRowNumber - right.fileRowNumber;
  }
  if (left.side && right.side && left.side !== right.side) return left.side === "buy" ? -1 : 1;
  return (left.sourceOrder ?? 0) - (right.sourceOrder ?? 0);
}

function buildShortfallWarning(params: {
  fileRowNumber: number;
  columnIndex?: number;
  columnHeader?: string;
  rawValue: string;
  availableQty: Decimal;
  requestedQty: Decimal;
}): ProvenanceIssue {
  const detail = params.availableQty.lte(ZERO)
    ? "CSV öncesi açılış bakiyesi eksik olduğu için satış yalnızca mevcut/sıfır bakiye sınırında işlendi"
    : `CSV öncesi açılış bakiyesi eksik olduğu için satış mevcut bakiye (${formatQtyShort(params.availableQty)}/${formatQtyShort(params.requestedQty)}) sınırında işlendi`;
  return makeProvenanceIssue(
    {
      rowNumber: params.fileRowNumber,
      columnIndex: params.columnIndex ?? 5,
      columnHeader: params.columnHeader ?? "Adet",
      rawValue: params.rawValue,
      field: "quantity",
    },
    "warning",
    "PRE_CSV_SELL_SHORTFALL",
    detail,
  );
}

/**
 * Kronolojik ALIM/SATIM dizisini Poka-Yoke açılış bakiyesi korumasıyla oynatır:
 * - Negatif adet üretmez ve motoru çökertmez; fazla satışı mevcut/sıfır bakiye sınırında işler.
 */
export function replayCsvTradesWithShortfallGuard(
  assetId: string,
  trades: ReadonlyArray<GuardedCsvTradeInput>,
): ShortfallGuardedReplayResult {
  const indexed = trades.map((trade, index) => ({ ...trade, sourceOrder: trade.sourceOrder ?? index }));
  indexed.sort(compareChronologicalCsvItems);

  let runningOpenQty = ZERO;
  const effectiveTrades: PortfolioTradeInput[] = [];
  const warnings: ProvenanceIssue[] = [];
  const skippedShortfallFingerprints: string[] = [];

  for (const item of indexed) {
    const qtyDec = new Decimal(item.quantity);
    if (item.side === "buy") {
      effectiveTrades.push(item);
      runningOpenQty = runningOpenQty.plus(qtyDec);
      continue;
    }

    if (runningOpenQty.lte(ZERO)) {
      warnings.push(
        buildShortfallWarning({
          fileRowNumber: item.fileRowNumber ?? item.sourceOrder + 1,
          columnIndex: item.quantityColumnIndex,
          columnHeader: item.quantityColumnHeader,
          rawValue: item.quantityRawValue ?? formatQtyShort(qtyDec),
          availableQty: ZERO,
          requestedQty: qtyDec,
        }),
      );
      if (item.importFingerprint) skippedShortfallFingerprints.push(item.importFingerprint);
      continue;
    }

    if (qtyDec.gt(runningOpenQty)) {
      const clampedQty = runningOpenQty;
      const ratio = clampedQty.div(qtyDec);
      const rawFee = new Decimal(item.feeAmount ?? "0");
      const grossMax = clampedQty.mul(new Decimal(item.unitPrice));
      const clampedFee = Decimal.min(grossMax, rawFee.mul(ratio));
      const clampNote = `CSV öncesi bakiye sınırı (${formatQtyShort(qtyDec)} → ${formatQtyShort(clampedQty)})`;
      const mergedNote = item.note?.trim() ? `${item.note.trim()} • ${clampNote}` : clampNote;

      warnings.push(
        buildShortfallWarning({
          fileRowNumber: item.fileRowNumber ?? item.sourceOrder + 1,
          columnIndex: item.quantityColumnIndex,
          columnHeader: item.quantityColumnHeader,
          rawValue: item.quantityRawValue ?? formatQtyShort(qtyDec),
          availableQty: clampedQty,
          requestedQty: qtyDec,
        }),
      );
      effectiveTrades.push({
        ...item,
        quantity: clampedQty.toFixed(QUANTITY_SCALE),
        feeAmount: clampedFee.toFixed(QUANTITY_SCALE),
        note: mergedNote,
      });
      runningOpenQty = ZERO;
      continue;
    }

    effectiveTrades.push(item);
    runningOpenQty = runningOpenQty.minus(qtyDec);
  }

  if (effectiveTrades.length === 0) {
    return { replay: null, warnings, appliedTradeCount: 0, skippedShortfallFingerprints };
  }
  const replay = replayHoldingTrades(assetId, effectiveTrades);
  return { replay, warnings, appliedTradeCount: effectiveTrades.length, skippedShortfallFingerprints };
}

/**
 * Canlı CSV önizlemesi için kaç satırın kaç benzersiz varlık altında birleşeceğini
 * ve CSV öncesi bakiye eksikliği uyarılarını (Satır/Sütun kaynak iziyle) hesaplar.
 */
export function analyzeCsvImportGrouping(
  transactions: ReadonlyArray<ImportedTransaction>,
  options: {
    existingHoldings?: ReadonlyArray<CsvGroupHoldingLike>;
    portfolios?: readonly CustomPortfolio[];
    defaultPortfolioId?: string;
  } = {},
): CsvImportGroupingAnalysis {
  if (transactions.length === 0) {
    return { totalTransactions: 0, uniqueAssetCount: 0, groups: [], shortfallWarnings: [] };
  }

  const safePortfolios =
    options.portfolios && options.portfolios.length > 0 ? sanitizeCustomPortfolios(options.portfolios) : [];
  const fallbackPortfolioId =
    options.defaultPortfolioId && safePortfolios.some((p) => p.id === options.defaultPortfolioId)
      ? options.defaultPortfolioId
      : safePortfolios.length > 0
        ? resolveFallbackPortfolioId(safePortfolios)
        : "default";

  const existingByKey = new Map<string, CsvGroupHoldingLike>();
  for (const holding of options.existingHoldings ?? []) {
    const key = buildCsvAssetGroupKey({
      symbol: holding.symbol,
      assetClass: holding.assetClass,
      subType: holding.subType,
      portfolioKey: holding.portfolioId ?? fallbackPortfolioId,
    });
    if (!existingByKey.has(key)) existingByKey.set(key, holding);
  }

  const grouped = new Map<
    string,
    { summary: CsvImportGroupSummary; rows: Array<{ tx: ImportedTransaction; order: number }>; openingQty: Decimal }
  >();

  transactions.forEach((tx, index) => {
    const meta = inferImportAssetMeta(tx.symbol, tx.market, tx.currency);
    const portfolioKey = tx.portfolioId
      ? tx.portfolioId
      : tx.willCreatePortfolio
        ? `new:${tx.portfolioName.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr")}`
        : fallbackPortfolioId;
    const groupKey = buildCsvAssetGroupKey({
      symbol: tx.symbol,
      assetClass: meta.assetClass,
      subType: meta.subType,
      portfolioKey,
    });
    const matchedExisting = existingByKey.get(groupKey);
    const bucket = grouped.get(groupKey);
    const isSell = tx.txType === "SELL";

    if (!bucket) {
      let openingQty = ZERO;
      if (matchedExisting) {
        try {
          const parsed = new Decimal(matchedExisting.quantity);
          if (parsed.isFinite() && parsed.gt(ZERO)) openingQty = parsed;
        } catch {
          openingQty = ZERO;
        }
      }
      grouped.set(groupKey, {
        summary: {
          groupKey,
          symbol: tx.symbol,
          normalizedSymbol: normalizeMatchSymbol(tx.symbol, meta.assetClass, meta.subType),
          assetClass: meta.assetClass,
          portfolioName: tx.portfolioName,
          willCreatePortfolio: tx.willCreatePortfolio,
          matchesExistingHolding: Boolean(matchedExisting),
          totalCount: 1,
          buyCount: isSell ? 0 : 1,
          sellCount: isSell ? 1 : 0,
        },
        rows: [{ tx, order: index }],
        openingQty,
      });
    } else {
      bucket.summary.totalCount += 1;
      if (isSell) bucket.summary.sellCount += 1;
      else bucket.summary.buyCount += 1;
      bucket.rows.push({ tx, order: index });
    }
  });

  const shortfallWarnings: ProvenanceIssue[] = [];
  const groups: CsvImportGroupSummary[] = [];

  for (const bucket of grouped.values()) {
    groups.push(bucket.summary);
    const ordered = [...bucket.rows].sort((a, b) =>
      compareChronologicalCsvItems(
        { tradeDate: a.tx.txDate, externalId: a.tx.externalId, fileRowNumber: a.tx.fileRowNumber, side: a.tx.txType === "SELL" ? "sell" : "buy", sourceOrder: a.order },
        { tradeDate: b.tx.txDate, externalId: b.tx.externalId, fileRowNumber: b.tx.fileRowNumber, side: b.tx.txType === "SELL" ? "sell" : "buy", sourceOrder: b.order },
      ),
    );
    let openQty = bucket.openingQty;
    for (const { tx } of ordered) {
      if (tx.txType === "DIVIDEND") continue;
      const qtyDec = new Decimal(tx.quantity);
      if (tx.txType === "SELL") {
        if (qtyDec.gt(openQty)) {
          shortfallWarnings.push(
            buildShortfallWarning({
              fileRowNumber: tx.fileRowNumber,
              columnIndex: tx.quantityColumn?.columnIndex,
              columnHeader: tx.quantityColumn?.columnHeader,
              rawValue: tx.quantityColumn?.rawValue ?? formatQtyShort(qtyDec),
              availableQty: openQty,
              requestedQty: qtyDec,
            }),
          );
          openQty = ZERO;
        } else {
          openQty = openQty.minus(qtyDec);
        }
      } else {
        openQty = openQty.plus(qtyDec);
      }
    }
  }

  return { totalTransactions: transactions.length, uniqueAssetCount: groups.length, groups, shortfallWarnings };
}
