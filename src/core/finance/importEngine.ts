import Decimal from "decimal.js";
import {
  MAX_CSV_BYTES,
  MAX_IMPORT_ROWS,
  MAX_NUMERIC_CELL_LENGTH,
  SAMPLE_CSV_FILENAME,
  buildSampleSimpleCsv,
  type CellProvenance,
  type ImportRawRow,
  parseCsvToImportRows,
  parseCsvToImportRowsSafe,
} from "./csvParser";
import type { CustomPortfolio } from "./customPortfolios";
import { validateImportRow } from "./importRowValidation";
import {
  formatProvenanceCoordinate,
  makeProvenanceIssue,
  type ProvenanceIssue,
  type ProvenanceIssueCode,
} from "./importProvenance";
import type { CurrencyCode, NumericString } from "./types";

export type { CellProvenance, ImportRawRow, ProvenanceIssue, ProvenanceIssueCode };
export {
  MAX_CSV_BYTES,
  MAX_IMPORT_ROWS,
  MAX_NUMERIC_CELL_LENGTH,
  SAMPLE_CSV_FILENAME,
  buildSampleSimpleCsv,
  formatProvenanceCoordinate,
  parseCsvToImportRows,
  parseCsvToImportRowsSafe,
};

export type ImportTxType =
  | "BUY"
  | "SELL"
  | "DIVIDEND"
  | "BES_CONTRIBUTION"
  | "BES_STATE_MATCH";

export type ImportMarket =
  | "BIST"
  | "US"
  | "TEFAS"
  | "BEFAS"
  | "CRYPTO"
  | "CASH"
  | "COMMODITY"
  | "FX"
  | "EUROBOND"
  | "BYF";

export type ImportPriceStatus = "explicit" | "market_price" | "market_pending";

export interface ImportedTransaction {
  rowNumber: number;
  fileRowNumber: number;
  fingerprint: string;
  txDate: string;
  symbol: string;
  market: ImportMarket;
  txType: ImportTxType;
  quantity: NumericString;
  unitPrice: NumericString | null;
  priceStatus: ImportPriceStatus;
  feeAmount: NumericString;
  notional: NumericString | null;
  currency: CurrencyCode;
  fxRateUsdTry: NumericString;
  fxRateExplicit?: boolean;
  fxRateFromCsv?: boolean;
  notes: string;
  externalId: string | null;
  portfolioId: string | null;
  portfolioName: string;
  willCreatePortfolio: boolean;
  quantityColumn?: {
    columnIndex: number;
    columnHeader: string;
    rawValue: string;
  };
  warnings: ProvenanceIssue[];
}

export interface SkippedDuplicateRow {
  rowNumber: number;
  fingerprint: string;
  reason: "DUPLICATE_EXISTING" | "DUPLICATE_IN_BATCH" | "DUPLICATE_FILE";
}

export interface InvalidImportRow {
  rowNumber: number;
  fileRowNumber: number;
  errors: string[];
  issues: ProvenanceIssue[];
  raw: ImportRawRow;
}

export interface ImportBatchOptions {
  existingFingerprints?: Iterable<string>;
  existingFileFingerprints?: Iterable<string>;
  fileFingerprint?: string;
  defaultMarket?: ImportMarket;
  defaultCurrency?: CurrencyCode;
  defaultFxRateUsdTry?: NumericString;
  defaultTxDate?: string;
  simpleMode?: boolean;
  portfolios?: readonly CustomPortfolio[];
  defaultPortfolioId?: string;
  marketPricesBySymbol?: Readonly<Record<string, NumericString>>;
}

export interface ImportBatchResult {
  imported: ImportedTransaction[];
  skippedDuplicates: SkippedDuplicateRow[];
  invalidRows: InvalidImportRow[];
  newPortfolioNames: string[];
  summary: {
    totalRows: number;
    importedCount: number;
    duplicateCount: number;
    invalidCount: number;
  };
  fileFingerprint: string | null;
}

export interface VaultImportPlan {
  fileFingerprint: string | null;
  transactions: ImportedTransaction[];
  acceptedCount: number;
  skippedCount: number;
  blockedInvalidCount: number;
}

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function fnv1aHexReverse(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = input.length - 1; i >= 0; i -= 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Tekrar yuklemelerde deterministik tekillestirme icin kanonik parmak izi uretir.
 */
export function buildImportFingerprint(tx: {
  txDate: string;
  symbol: string;
  market: string;
  txType: string;
  quantity: string;
  unitPrice: string | null;
  feeAmount: string;
  currency: string;
  externalId?: string | null;
}): string {
  const canonical = [
    tx.txDate,
    tx.symbol.toUpperCase(),
    tx.market.toUpperCase(),
    tx.txType,
    new Decimal(tx.quantity).toFixed(8),
    tx.unitPrice === null ? "MARKET_PENDING" : new Decimal(tx.unitPrice).toFixed(8),
    new Decimal(tx.feeAmount).toFixed(8),
    tx.currency,
    tx.externalId ? tx.externalId.trim() : "",
  ].join("|");

  const partA = fnv1aHex(canonical, 2166136261);
  const partB = fnv1aHexReverse(canonical, 2166136261);
  return `imp_${partA}${partB}`;
}

/** Aynı dosya içeriğinin tekrar yüklenmesini tanımak için kanonik parmak izi. */
export function buildImportFileFingerprint(source: string): string {
  const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  const partA = fnv1aHex(normalized, 2166136261);
  const partB = fnv1aHexReverse(normalized, 2166136261);
  return `file_${partA}${partB}`;
}

/** Kasaya yalnızca geçerli ve yeni satırların girmesine izin veren plan. */
export function buildVaultImportPlan(result: ImportBatchResult): VaultImportPlan {
  return {
    fileFingerprint: result.fileFingerprint,
    transactions: result.imported,
    acceptedCount: result.imported.length,
    skippedCount: result.summary.duplicateCount,
    blockedInvalidCount: result.summary.invalidCount,
  };
}

/**
 * Ham Excel/tablo satirlarini Poka-Yoke ile dogrular ve idempotent olarak tekillestirir.
 */
export function importTransactionsFromRows(
  rows: ReadonlyArray<ImportRawRow>,
  options: ImportBatchOptions = {},
): ImportBatchResult {
  const existingSet = new Set(options.existingFingerprints ?? []);
  const existingFiles = new Set(options.existingFileFingerprints ?? []);
  const fileIsDuplicate = Boolean(
    options.fileFingerprint && existingFiles.has(options.fileFingerprint),
  );
  const batchSet = new Set<string>();

  const imported: ImportedTransaction[] = [];
  const skippedDuplicates: SkippedDuplicateRow[] = [];
  const invalidRows: InvalidImportRow[] = [];

  rows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const result = validateImportRow(raw, rowNumber, options, buildImportFingerprint);
    if (!result.ok) {
      invalidRows.push({
        rowNumber,
        fileRowNumber: raw.fileRowNumber ?? rowNumber,
        errors: result.issues.map((issue) => issue.message),
        issues: result.issues,
        raw,
      });
      return;
    }

    const fp = result.value.fingerprint;
    if (fileIsDuplicate) {
      skippedDuplicates.push({ rowNumber, fingerprint: fp, reason: "DUPLICATE_FILE" });
      return;
    }
    if (existingSet.has(fp)) {
      skippedDuplicates.push({ rowNumber, fingerprint: fp, reason: "DUPLICATE_EXISTING" });
      return;
    }
    if (batchSet.has(fp)) {
      skippedDuplicates.push({ rowNumber, fingerprint: fp, reason: "DUPLICATE_IN_BATCH" });
      return;
    }

    batchSet.add(fp);
    imported.push(result.value);
  });

  const newPortfolioMap = new Map<string, string>();
  for (const item of imported) {
    if (item.willCreatePortfolio) {
      const key = item.portfolioName.toLocaleLowerCase("tr");
      if (!newPortfolioMap.has(key)) {
        newPortfolioMap.set(key, item.portfolioName);
      }
    }
  }

  return {
    imported,
    skippedDuplicates,
    invalidRows,
    newPortfolioNames: Array.from(newPortfolioMap.values()),
    fileFingerprint: options.fileFingerprint ?? null,
    summary: {
      totalRows: rows.length,
      importedCount: imported.length,
      duplicateCount: skippedDuplicates.length,
      invalidCount: invalidRows.length,
    },
  };
}

/**
 * CSV metnini ayristirir, dogrular ve idempotent olarak iceri aktarir.
 */
export function importTransactionsFromCsv(
  csvText: string,
  options: ImportBatchOptions = {},
): ImportBatchResult {
  const parsed = parseCsvToImportRowsSafe(csvText);
  if (parsed.limitError) {
    const issue = makeProvenanceIssue(
      { rowNumber: 1, columnIndex: 1, columnHeader: "CSV", rawValue: "" },
      "error",
      "INVALID_ROW_FORMAT",
      parsed.limitError,
    );
    return {
      imported: [],
      skippedDuplicates: [],
      invalidRows: [
        {
          rowNumber: 1,
          fileRowNumber: 1,
          errors: [parsed.limitError],
          issues: [issue],
          raw: { fileRowNumber: 1 },
        },
      ],
      newPortfolioNames: [],
      fileFingerprint: null,
      summary: {
        totalRows: 0,
        importedCount: 0,
        duplicateCount: 0,
        invalidCount: 1,
      },
    };
  }
  const fileFingerprint = buildImportFileFingerprint(csvText);
  return importTransactionsFromRows(parsed.rows, { ...options, fileFingerprint });
}
