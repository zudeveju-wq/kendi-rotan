import Decimal from "decimal.js";
import type { ImportRawRow } from "./csvParser";
import { normalizeHeaderKey, normalizeImportNumber } from "./csvParser";
import type { ImportBatchOptions, ImportedTransaction, ImportMarket, ImportTxType } from "./importEngine";
import {
  findSuspiciousAmountIssue,
  locateFieldCell,
  makeProvenanceIssue,
  type ProvenanceIssue,
} from "./importProvenance";
import {
  formatScale,
  requireCurrency,
  requireIsoDate,
  requireSymbolOrId,
} from "./trValidation";
import type { CurrencyCode } from "./types";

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

export interface RowValidationFailure {
  ok: false;
  issues: ProvenanceIssue[];
}

export interface RowValidationSuccess {
  ok: true;
  value: ImportedTransaction;
}

function pushIssue(
  issues: ProvenanceIssue[],
  raw: ImportRawRow,
  dataRowNumber: number,
  field: "txDate" | "symbol" | "market" | "txType" | "quantity" | "unitPrice" | "feeAmount" | "currency" | "fxRateUsdTry",
  code: ProvenanceIssue["code"],
  detail: string,
): void {
  const cell = locateFieldCell(raw, field, dataRowNumber);
  issues.push(makeProvenanceIssue(cell, "error", code, detail));
}

function parseDecimalCell(
  raw: ImportRawRow,
  dataRowNumber: number,
  field: "quantity" | "unitPrice" | "feeAmount" | "fxRateUsdTry",
  issues: ProvenanceIssue[],
  allowEmpty: boolean,
): Decimal | null {
  const text = (raw[field] ?? "").trim();
  if (!text) {
    if (!allowEmpty) {
      pushIssue(issues, raw, dataRowNumber, field, "MISSING_FIELD", "Eksik zorunlu alan");
    }
    return allowEmpty ? new Decimal(0) : null;
  }
  try {
    return new Decimal(normalizeImportNumber(text, field));
  } catch {
    pushIssue(issues, raw, dataRowNumber, field, "INVALID_NUMBER", "Geçersiz sayısal değer");
    return null;
  }
}

/**
 * Tek satırı koordinatlı Poka-Yoke kurallarıyla doğrular. Hatalı satır düşürülmez; issue olarak döner.
 */
export function validateImportRow(
  raw: ImportRawRow,
  dataRowNumber: number,
  options: ImportBatchOptions,
  fingerprintOf: (tx: {
    txDate: string;
    symbol: string;
    market: string;
    txType: string;
    quantity: string;
    unitPrice: string;
    feeAmount: string;
    currency: string;
    externalId?: string | null;
  }) => string,
): RowValidationFailure | RowValidationSuccess {
  const issues: ProvenanceIssue[] = [];

  let txDate = "";
  const dateText = (raw.txDate ?? "").trim();
  if (!dateText) {
    pushIssue(issues, raw, dataRowNumber, "txDate", "MISSING_FIELD", "Eksik zorunlu alan");
  } else {
    try {
      txDate = requireIsoDate(dateText, "Islem tarihi");
    } catch {
      pushIssue(issues, raw, dataRowNumber, "txDate", "BAD_DATE", "Geçersiz tarih");
    }
  }

  let symbol = "";
  const symbolText = raw.symbol ?? "";
  if (!symbolText.trim()) {
    pushIssue(issues, raw, dataRowNumber, "symbol", "MISSING_FIELD", "Eksik zorunlu alan");
  } else {
    try {
      symbol = requireSymbolOrId(symbolText, "Varlik sembolu").toUpperCase();
    } catch {
      pushIssue(issues, raw, dataRowNumber, "symbol", "MISSING_FIELD", "Eksik zorunlu alan");
    }
  }

  const marketText = (raw.market ?? "").trim();
  const rawMarket = (marketText || options.defaultMarket || "BIST").toUpperCase();
  if (marketText && !ALLOWED_MARKETS.has(rawMarket)) {
    pushIssue(issues, raw, dataRowNumber, "market", "BAD_MARKET", "Desteklenmeyen piyasa");
  } else if (!ALLOWED_MARKETS.has(rawMarket)) {
    pushIssue(issues, raw, dataRowNumber, "market", "BAD_MARKET", "Desteklenmeyen piyasa");
  }

  const typeText = (raw.txType ?? "").trim();
  const rawTypeKey = normalizeHeaderKey(typeText).toUpperCase();
  const mappedType =
    TX_TYPE_ALIASES[rawTypeKey] ?? TX_TYPE_ALIASES[typeText.toUpperCase()];
  if (!typeText) {
    pushIssue(issues, raw, dataRowNumber, "txType", "MISSING_FIELD", "Eksik zorunlu alan");
  } else if (!mappedType) {
    pushIssue(issues, raw, dataRowNumber, "txType", "BAD_TX_TYPE", "Geçersiz işlem tipi");
  }

  let currency: CurrencyCode = options.defaultCurrency ?? "TRY";
  const currencyText = (raw.currency ?? "").trim();
  if (currencyText) {
    try {
      currency = requireCurrency(currencyText.toUpperCase(), "Para birimi");
    } catch {
      pushIssue(issues, raw, dataRowNumber, "currency", "UNSUPPORTED_CURRENCY", "Desteklenmeyen para birimi");
    }
  }

  const quantityDec = parseDecimalCell(raw, dataRowNumber, "quantity", issues, false);
  let quantity = "0.00000000";
  if (quantityDec && quantityDec.lte(0)) {
    pushIssue(issues, raw, dataRowNumber, "quantity", "NON_POSITIVE_QUANTITY", "Geçersiz miktar");
  } else if (quantityDec) {
    quantity = formatScale(quantityDec, 8);
  }

  const priceDec = parseDecimalCell(raw, dataRowNumber, "unitPrice", issues, false);
  let unitPrice = "0.00000000";
  if (priceDec && priceDec.isNegative()) {
    pushIssue(issues, raw, dataRowNumber, "unitPrice", "NON_POSITIVE_PRICE", "Geçersiz fiyat");
  } else if (priceDec && mappedType !== "DIVIDEND" && priceDec.lte(0)) {
    pushIssue(issues, raw, dataRowNumber, "unitPrice", "NON_POSITIVE_PRICE", "Geçersiz fiyat");
  } else if (priceDec) {
    unitPrice = formatScale(priceDec, 8);
  }

  const feeParsed = parseDecimalCell(raw, dataRowNumber, "feeAmount", issues, true);
  let feeDec = new Decimal(0);
  let feeAmount = "0.00000000";
  if (feeParsed && feeParsed.isNegative()) {
    pushIssue(issues, raw, dataRowNumber, "feeAmount", "NON_POSITIVE_PRICE", "Geçersiz fiyat");
  } else if (feeParsed) {
    feeDec = feeParsed;
    feeAmount = formatScale(feeDec, 8);
  }

  const fxText = (raw.fxRateUsdTry ?? "").trim();
  let fxDec: Decimal | null = null;
  if (!fxText && options.defaultFxRateUsdTry) {
    fxDec = new Decimal(options.defaultFxRateUsdTry);
  } else if (!fxText) {
    fxDec = new Decimal(1);
  } else {
    fxDec = parseDecimalCell(raw, dataRowNumber, "fxRateUsdTry", issues, false);
  }
  let fxRateUsdTry = "1.000000";
  if (fxDec && fxDec.lte(0)) {
    pushIssue(issues, raw, dataRowNumber, "fxRateUsdTry", "NON_POSITIVE_PRICE", "Geçersiz fiyat");
  } else if (fxDec) {
    fxRateUsdTry = formatScale(fxDec, 6);
  }

  if (issues.length > 0 || !mappedType || !quantityDec || !priceDec) {
    return { ok: false, issues };
  }

  const warning = findSuspiciousAmountIssue(raw, dataRowNumber, quantityDec, priceDec, feeDec);
  const externalId = raw.externalId?.trim() ? raw.externalId.trim() : null;
  const fingerprint = fingerprintOf({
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
      rowNumber: dataRowNumber,
      fileRowNumber: raw.fileRowNumber ?? dataRowNumber,
      fingerprint,
      txDate,
      symbol,
      market: rawMarket as ImportMarket,
      txType: mappedType,
      quantity,
      unitPrice,
      feeAmount,
      notional: formatScale(quantityDec.mul(priceDec), 8),
      currency,
      fxRateUsdTry,
      notes: (raw.notes ?? "").trim(),
      externalId,
      warnings: warning ? [warning] : [],
    },
  };
}
