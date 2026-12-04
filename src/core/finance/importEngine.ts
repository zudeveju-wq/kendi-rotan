import Decimal from "decimal.js";
import { type CellProvenance, type ImportRawRow, parseCsvToImportRows } from "./csvParser";
import { validateImportRow } from "./importRowValidation";
import type { ProvenanceIssue, ProvenanceIssueCode } from "./importProvenance";
import type { CurrencyCode, NumericString } from "./types";

export type { CellProvenance, ImportRawRow, ProvenanceIssue, ProvenanceIssueCode };
export { parseCsvToImportRows };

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

export interface ImportedTransaction {
  rowNumber: number;
  fileRowNumber: number;
  fingerprint: string;
  txDate: string;
  symbol: string;
  market: ImportMarket;
  txType: ImportTxType;
  quantity: NumericString;
  unitPrice: NumericString;
  feeAmount: NumericString;
  notional: NumericString;
  currency: CurrencyCode;
  fxRateUsdTry: NumericString;
  notes: string;
  externalId: string | null;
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
}

export interface ImportBatchResult {
  imported: ImportedTransaction[];
  skippedDuplicates: SkippedDuplicateRow[];
  invalidRows: InvalidImportRow[];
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

/**
 * Tekrar yuklemelerde deterministik tekillestirme icin kanonik parmak izi uretir.
 */
export function buildImportFingerprint(tx: {
  txDate: string;
  symbol: string;
  market: string;
  txType: string;
  quantity: string;
  unitPrice: string;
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
    new Decimal(tx.unitPrice).toFixed(8),
    new Decimal(tx.feeAmount).toFixed(8),
    tx.currency,
    tx.externalId ? tx.externalId.trim() : "",
  ].join("|");

  const partA = fnv1aHex(canonical, 2166136261);
  const partB = fnv1aHex(canonical.split("").reverse().join(""), 2166136261);
  return `imp_${partA}${partB}`;
}

/** Aynı dosya içeriğinin tekrar yüklenmesini tanımak için kanonik parmak izi. */
export function buildImportFileFingerprint(source: string): string {
  const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  const partA = fnv1aHex(normalized, 2166136261);
  const partB = fnv1aHex(normalized.split("").reverse().join(""), 2166136261);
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

  return {
    imported,
    skippedDuplicates,
    invalidRows,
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
  const rows = parseCsvToImportRows(csvText);
  const fileFingerprint = buildImportFileFingerprint(csvText);
  return importTransactionsFromRows(rows, { ...options, fileFingerprint });
}
