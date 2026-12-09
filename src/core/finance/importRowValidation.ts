import Decimal from "decimal.js";
import type { ImportRawRow } from "./csvParser";
import { normalizeHeaderKey, normalizeImportNumber } from "./csvParser";
import { inferImportAssetMeta, resolveImportPortfolio } from "./importAssetMeta";
import type {
  ImportBatchOptions,
  ImportMarket,
  ImportPriceStatus,
  ImportTxType,
  ImportedTransaction,
} from "./importEngine";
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

const FALLBACK_DEFAULT_TX_DATE = "2026-01-01";

export interface RowValidationFailure {
  ok: false;
  issues: ProvenanceIssue[];
}

export interface RowValidationSuccess {
  ok: true;
  value: ImportedTransaction;
}

type ValidatedField =
  | "txDate"
  | "symbol"
  | "market"
  | "txType"
  | "quantity"
  | "unitPrice"
  | "feeAmount"
  | "currency"
  | "fxRateUsdTry"
  | "portfolioName";

function pushIssue(
  issues: ProvenanceIssue[],
  raw: ImportRawRow,
  dataRowNumber: number,
  field: ValidatedField,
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

function isSimpleCsvRow(raw: ImportRawRow, options: ImportBatchOptions): boolean {
  if (options.simpleMode === true) {
    return true;
  }
  if (options.simpleMode === false) {
    return false;
  }
  const hasTxTypeColumn = Boolean(raw.cells?.some((cell) => cell.field === "txType"));
  return !hasTxTypeColumn && raw.txType === undefined;
}

function resolveMarketPriceFromCache(
  symbol: string,
  marketPricesBySymbol?: Readonly<Record<string, string>>,
): Decimal | null {
  if (!marketPricesBySymbol) {
    return null;
  }
  const candidate =
    marketPricesBySymbol[symbol] ??
    marketPricesBySymbol[symbol.replace(/-/g, "_")] ??
    marketPricesBySymbol[`${symbol}.IS`];
  if (!candidate) {
    return null;
  }
  try {
    const dec = new Decimal(normalizeImportNumber(candidate, "Piyasa fiyati"));
    return dec.gt(0) ? dec : null;
  } catch {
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
    unitPrice: string | null;
    feeAmount: string;
    currency: string;
    externalId?: string | null;
  }) => string,
): RowValidationFailure | RowValidationSuccess {
  const issues: ProvenanceIssue[] = [];
  const warnings: ProvenanceIssue[] = [];
  const simpleRow = isSimpleCsvRow(raw, options);

  let txDate = "";
  const dateText = (raw.txDate ?? "").trim();
  if (!dateText) {
    if (simpleRow) {
      const fallbackDate = options.defaultTxDate ?? FALLBACK_DEFAULT_TX_DATE;
      try {
        txDate = requireIsoDate(fallbackDate, "Varsayilan islem tarihi");
      } catch {
        txDate = FALLBACK_DEFAULT_TX_DATE;
      }
    } else {
      pushIssue(issues, raw, dataRowNumber, "txDate", "MISSING_FIELD", "Eksik zorunlu alan");
    }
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

  let explicitCurrency: CurrencyCode | undefined;
  const currencyText = (raw.currency ?? "").trim();
  if (currencyText) {
    try {
      explicitCurrency = requireCurrency(currencyText.toUpperCase(), "Para birimi");
    } catch {
      pushIssue(issues, raw, dataRowNumber, "currency", "UNSUPPORTED_CURRENCY", "Desteklenmeyen para birimi");
    }
  }

  const marketText = (raw.market ?? "").trim();
  const explicitMarketUpper = marketText.toUpperCase();
  if (marketText && !ALLOWED_MARKETS.has(explicitMarketUpper)) {
    pushIssue(issues, raw, dataRowNumber, "market", "BAD_MARKET", "Desteklenmeyen piyasa");
  } else if (!marketText && options.defaultMarket && !ALLOWED_MARKETS.has(options.defaultMarket)) {
    pushIssue(issues, raw, dataRowNumber, "market", "BAD_MARKET", "Desteklenmeyen piyasa");
  }

  const inferred = inferImportAssetMeta(
    symbol || "BIST",
    marketText && ALLOWED_MARKETS.has(explicitMarketUpper)
      ? (explicitMarketUpper as ImportMarket)
      : options.defaultMarket,
    explicitCurrency ?? options.defaultCurrency,
  );
  const rawMarket: ImportMarket = inferred.market;
  const currency: CurrencyCode = inferred.currency;

  const typeText = (raw.txType ?? "").trim();
  const rawTypeKey = normalizeHeaderKey(typeText).toUpperCase();
  let mappedType: ImportTxType | undefined =
    TX_TYPE_ALIASES[rawTypeKey] ?? TX_TYPE_ALIASES[typeText.toUpperCase()];
  if (!typeText) {
    if (simpleRow) {
      mappedType = "BUY";
    } else {
      pushIssue(issues, raw, dataRowNumber, "txType", "MISSING_FIELD", "Eksik zorunlu alan");
    }
  } else if (!mappedType) {
    pushIssue(issues, raw, dataRowNumber, "txType", "BAD_TX_TYPE", "Geçersiz işlem tipi");
  }

  const quantityDec = parseDecimalCell(raw, dataRowNumber, "quantity", issues, false);
  let quantity = "0.00000000";
  if (quantityDec && quantityDec.lte(0)) {
    pushIssue(issues, raw, dataRowNumber, "quantity", "NON_POSITIVE_QUANTITY", "Geçersiz miktar");
  } else if (quantityDec) {
    quantity = formatScale(quantityDec, 8);
  }

  const priceText = (raw.unitPrice ?? "").trim();
  let priceDec: Decimal | null = null;
  let unitPrice: string | null = null;
  let priceStatus: ImportPriceStatus = "explicit";

  if (!priceText && simpleRow) {
    const cached = symbol ? resolveMarketPriceFromCache(symbol, options.marketPricesBySymbol) : null;
    if (cached) {
      priceDec = cached;
      unitPrice = formatScale(cached, 8);
      priceStatus = "market_price";
    } else {
      priceStatus = "market_pending";
      const cell = locateFieldCell(raw, "unitPrice", dataRowNumber);
      warnings.push(
        makeProvenanceIssue(
          cell,
          "warning",
          "MISSING_PRICE_MARKET_TRACKING",
          "Fiyat belirtilmedi — piyasa fiyatı ile izlenecek",
        ),
      );
    }
  } else {
    priceDec = parseDecimalCell(raw, dataRowNumber, "unitPrice", issues, false);
    if (priceDec && priceDec.isNegative()) {
      pushIssue(issues, raw, dataRowNumber, "unitPrice", "NON_POSITIVE_PRICE", "Geçersiz fiyat");
    } else if (priceDec && mappedType !== "DIVIDEND" && priceDec.lte(0)) {
      pushIssue(issues, raw, dataRowNumber, "unitPrice", "NON_POSITIVE_PRICE", "Geçersiz fiyat");
    } else if (priceDec) {
      unitPrice = formatScale(priceDec, 8);
    }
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
  const fxRateFromCsv = Boolean(fxText);
  const fxRateExplicit = Boolean(fxText || options.defaultFxRateUsdTry);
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

  let resolvedPortfolio = resolveImportPortfolio(
    undefined,
    options.portfolios,
    options.defaultPortfolioId,
  );
  if ((raw.portfolioName ?? "").trim()) {
    try {
      resolvedPortfolio = resolveImportPortfolio(
        raw.portfolioName,
        options.portfolios,
        options.defaultPortfolioId,
      );
    } catch {
      pushIssue(issues, raw, dataRowNumber, "portfolioName", "INVALID_ROW_FORMAT", "Geçersiz portföy adı");
    }
  }

  if (issues.length > 0 || !mappedType || !quantityDec || (priceStatus !== "market_pending" && !priceDec)) {
    return { ok: false, issues };
  }

  if (priceDec) {
    const suspicious = findSuspiciousAmountIssue(raw, dataRowNumber, quantityDec, priceDec, feeDec);
    if (suspicious) {
      warnings.push(suspicious);
    }
  }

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

  const quantityCell = locateFieldCell(raw, "quantity", dataRowNumber);

  return {
    ok: true,
    value: {
      rowNumber: dataRowNumber,
      fileRowNumber: raw.fileRowNumber ?? dataRowNumber,
      fingerprint,
      txDate,
      symbol,
      market: rawMarket,
      txType: mappedType,
      quantity,
      unitPrice,
      priceStatus,
      feeAmount,
      notional: priceDec ? formatScale(quantityDec.mul(priceDec), 8) : null,
      currency,
      fxRateUsdTry,
      fxRateExplicit,
      fxRateFromCsv,
      notes: (raw.notes ?? "").trim(),
      externalId,
      portfolioId: resolvedPortfolio.portfolioId,
      portfolioName: resolvedPortfolio.portfolioName,
      willCreatePortfolio: resolvedPortfolio.willCreatePortfolio,
      quantityColumn: {
        columnIndex: quantityCell.columnIndex,
        columnHeader: quantityCell.columnHeader,
        rawValue: quantityCell.rawValue,
      },
      warnings,
    },
  };
}
