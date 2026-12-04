import Decimal from "decimal.js";
import {
  type ImportRawRow,
  normalizeHeaderKey,
  normalizeImportNumber,
  parseCsvToImportRows,
} from "./csvParser";
import {
  formatScale,
  requireCurrency,
  requireIsoDate,
  requireNonNegativeDecimal,
  requirePositiveDecimal,
  requireSymbolOrId,
} from "./trValidation";
import type { CurrencyCode, NumericString } from "./types";

export type { ImportRawRow };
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

const ALLOWED_MARKETS: ReadonlySet<string> = new Set([
  "BIST",
  "US",
  "TEFAS",
  "BEFAS",
  "CRYPTO",
  "CASH",
  "COMMODITY",
  "FX",
  "EUROBOND",
  "BYF",
]);

const TX_TYPE_ALIASES: Record<string, ImportTxType> = {
  BUY: "BUY",
  ALIS: "BUY",
  ALIM: "BUY",
  SELL: "SELL",
  SATIS: "SELL",
  SATIM: "SELL",
  DIVIDEND: "DIVIDEND",
  TEMETTU: "DIVIDEND",
  BES_CONTRIBUTION: "BES_CONTRIBUTION",
  BES_KATKI: "BES_CONTRIBUTION",
  BES_STATE_MATCH: "BES_STATE_MATCH",
  BES_DEVLET_KATKISI: "BES_STATE_MATCH",
};

export interface ImportedTransaction {
  rowNumber: number;
  fingerprint: string;
  txDate: string;
  symbol: string;
  market: ImportMarket;
  txType: ImportTxType;
  quantity: NumericString;
  unitPrice: NumericString;
  feeAmount: NumericString;
  currency: CurrencyCode;
  fxRateUsdTry: NumericString;
  notes: string;
  externalId: string | null;
}

export interface SkippedDuplicateRow {
  rowNumber: number;
  fingerprint: string;
  reason: "DUPLICATE_EXISTING" | "DUPLICATE_IN_BATCH";
}

export interface InvalidImportRow {
  rowNumber: number;
  errors: string[];
  raw: ImportRawRow;
}

export interface ImportBatchOptions {
  existingFingerprints?: Iterable<string>;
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

function validateImportRow(
  raw: ImportRawRow,
  rowNumber: number,
  options: ImportBatchOptions,
): { ok: true; value: ImportedTransaction } | { ok: false; errors: string[] } {
  const errors: string[] = [];

  let txDate = "";
  try {
    txDate = requireIsoDate((raw.txDate ?? "").trim(), "Islem tarihi");
  } catch (err) {
    errors.push((err as Error).message);
  }

  let symbol = "";
  try {
    symbol = requireSymbolOrId(raw.symbol ?? "", "Varlik sembolu").toUpperCase();
  } catch (err) {
    errors.push((err as Error).message);
  }

  const rawMarket = (raw.market ?? options.defaultMarket ?? "BIST").trim().toUpperCase();
  if (!ALLOWED_MARKETS.has(rawMarket)) {
    errors.push(`Desteklenmeyen piyasa: ${rawMarket}`);
  }

  const rawTypeKey = normalizeHeaderKey(raw.txType ?? "").toUpperCase();
  const mappedType =
    TX_TYPE_ALIASES[rawTypeKey] ?? TX_TYPE_ALIASES[(raw.txType ?? "").trim().toUpperCase()];
  if (!mappedType) {
    errors.push(`Gecersiz islem tipi: ${raw.txType ?? ""}`);
  }

  let currency: CurrencyCode = "TRY";
  try {
    currency = requireCurrency(
      (raw.currency ?? options.defaultCurrency ?? "TRY").trim().toUpperCase(),
      "Para birimi",
    );
  } catch (err) {
    errors.push((err as Error).message);
  }

  let quantity = "0.00000000";
  try {
    const q = requirePositiveDecimal(
      normalizeImportNumber(raw.quantity ?? "", "Miktar"),
      "Miktar",
    );
    quantity = formatScale(q, 8);
  } catch (err) {
    errors.push((err as Error).message);
  }

  let unitPrice = "0.00000000";
  try {
    const p = requireNonNegativeDecimal(
      normalizeImportNumber(raw.unitPrice ?? "", "Birim fiyat"),
      "Birim fiyat",
    );
    if (mappedType !== "DIVIDEND" && p.lte(0)) {
      errors.push("Alim/satim birim fiyati pozitif olmalidir.");
    }
    unitPrice = formatScale(p, 8);
  } catch (err) {
    errors.push((err as Error).message);
  }

  let feeAmount = "0.00000000";
  try {
    const feeRaw = (raw.feeAmount ?? "").trim();
    const f =
      feeRaw === ""
        ? new Decimal(0)
        : requireNonNegativeDecimal(normalizeImportNumber(feeRaw, "Komisyon"), "Komisyon");
    feeAmount = formatScale(f, 8);
  } catch (err) {
    errors.push((err as Error).message);
  }

  let fxRateUsdTry = "1.000000";
  try {
    const fxSource = (raw.fxRateUsdTry ?? options.defaultFxRateUsdTry ?? "1").trim();
    const fx = requirePositiveDecimal(
      normalizeImportNumber(fxSource, "USD/TRY kuru"),
      "USD/TRY kuru",
    );
    fxRateUsdTry = formatScale(fx, 6);
  } catch (err) {
    errors.push((err as Error).message);
  }

  if (errors.length > 0 || !mappedType) {
    return { ok: false, errors };
  }

  const externalId = raw.externalId?.trim() ? raw.externalId.trim() : null;
  const fingerprint = buildImportFingerprint({
    txDate,
    symbol,
    market: rawMarket,
    txType: mappedType,
    quantity,
    unitPrice,
    feeAmount,
    currency,
    externalId,
  });

  return {
    ok: true,
    value: {
      rowNumber,
      fingerprint,
      txDate,
      symbol,
      market: rawMarket as ImportMarket,
      txType: mappedType,
      quantity,
      unitPrice,
      feeAmount,
      currency,
      fxRateUsdTry,
      notes: (raw.notes ?? "").trim(),
      externalId,
    },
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
  const batchSet = new Set<string>();

  const imported: ImportedTransaction[] = [];
  const skippedDuplicates: SkippedDuplicateRow[] = [];
  const invalidRows: InvalidImportRow[] = [];

  rows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const result = validateImportRow(raw, rowNumber, options);
    if (!result.ok) {
      invalidRows.push({ rowNumber, errors: result.errors, raw });
      return;
    }

    const fp = result.value.fingerprint;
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
  return importTransactionsFromRows(rows, options);
}
