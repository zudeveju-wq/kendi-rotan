import Decimal from "decimal.js";
import type { CellProvenance, ImportRawRow } from "./csvParser";

type ImportValueField = Exclude<keyof ImportRawRow, "fileRowNumber" | "cells">;

export type ProvenanceIssueCode =
  | "BAD_DATE"
  | "INVALID_NUMBER"
  | "NON_POSITIVE_QUANTITY"
  | "NON_POSITIVE_PRICE"
  | "UNSUPPORTED_CURRENCY"
  | "MISSING_FIELD"
  | "SUSPICIOUS_AMOUNT"
  | "BAD_TX_TYPE"
  | "BAD_MARKET"
  | "MISSING_PRICE_MARKET_TRACKING"
  | "PRE_CSV_SELL_SHORTFALL"
  | "INVALID_ROW_FORMAT";

export interface ProvenanceIssue {
  severity: "error" | "warning";
  code: ProvenanceIssueCode;
  rowNumber: number;
  columnIndex: number;
  columnHeader: string;
  rawValue: string;
  coordinate: string;
  message: string;
}

const FIELD_FALLBACK: Record<ImportValueField, { index: number; header: string }> = {
  txDate: { index: 1, header: "Tarih" },
  symbol: { index: 2, header: "Sembol" },
  market: { index: 3, header: "Piyasa" },
  txType: { index: 4, header: "İşlem Tipi" },
  quantity: { index: 5, header: "Adet" },
  unitPrice: { index: 6, header: "Birim Fiyat" },
  feeAmount: { index: 7, header: "Komisyon" },
  currency: { index: 8, header: "Para Birimi" },
  fxRateUsdTry: { index: 9, header: "Kur" },
  notes: { index: 10, header: "Not" },
  externalId: { index: 11, header: "Referans" },
  portfolioName: { index: 12, header: "Portföy" },
};

const SUSPICIOUS_NOTIONAL = new Decimal("100000000000");

/** Hücrenin 1-indeksli kesin satır/sütun koordinat etiketini üretir. */
export function formatProvenanceCoordinate(
  cell: Pick<CellProvenance, "rowNumber" | "columnIndex" | "columnHeader">,
): string {
  return `Satır ${cell.rowNumber} · Sütun ${cell.columnIndex} (${cell.columnHeader})`;
}

export function formatProvenanceMessage(
  cell: Pick<CellProvenance, "rowNumber" | "columnIndex" | "columnHeader" | "rawValue">,
  detail: string,
): string {
  const quoted = cell.rawValue.length > 0 ? ` '${cell.rawValue}'` : "";
  return `Satır ${cell.rowNumber}, Sütun ${cell.columnIndex} (${cell.columnHeader}): ${detail}${quoted}`;
}

export function locateFieldCell(
  raw: ImportRawRow,
  field: ImportValueField,
  dataRowNumber: number,
): CellProvenance {
  const found = raw.cells?.find((cell) => cell.field === field);
  if (found) {
    return found;
  }
  const meta = FIELD_FALLBACK[field];
  return {
    rowNumber: raw.fileRowNumber ?? dataRowNumber,
    columnIndex: meta.index,
    columnHeader: meta.header,
    rawValue: raw[field] ?? "",
    field,
  };
}

export function makeProvenanceIssue(
  cell: CellProvenance,
  severity: ProvenanceIssue["severity"],
  code: ProvenanceIssueCode,
  detail: string,
): ProvenanceIssue {
  return {
    severity,
    code,
    rowNumber: cell.rowNumber,
    columnIndex: cell.columnIndex,
    columnHeader: cell.columnHeader,
    rawValue: cell.rawValue,
    coordinate: formatProvenanceCoordinate(cell),
    message: formatProvenanceMessage(cell, detail),
  };
}

/** Notional veya komisyon olağandışı büyükse satırı düşürmeden uyarı üretir. */
export function findSuspiciousAmountIssue(
  raw: ImportRawRow,
  dataRowNumber: number,
  quantity: Decimal,
  unitPrice: Decimal,
  fee: Decimal,
): ProvenanceIssue | null {
  const notional = quantity.mul(unitPrice);
  const huge = notional.gte(SUSPICIOUS_NOTIONAL);
  const feeTooHigh = notional.gt(0) && fee.gt(notional);
  if (!huge && !feeTooHigh) {
    return null;
  }
  const cell = locateFieldCell(raw, huge ? "unitPrice" : "feeAmount", dataRowNumber);
  return makeProvenanceIssue(cell, "warning", "SUSPICIOUS_AMOUNT", "Şüpheli tutar");
}
