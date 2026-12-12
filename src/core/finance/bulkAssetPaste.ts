import Decimal from "decimal.js";
import type { AssetClass, AssetSubType } from "./assetClasses";
import {
  MAX_CSV_BYTES,
  MAX_IMPORT_ROWS,
  exceedsUtf8ByteLimit,
  normalizeHeaderKey,
  normalizeImportNumber,
} from "./csvParser";
import type { CustomPortfolio } from "./customPortfolios";
import { inferImportAssetMeta, resolveImportPortfolio } from "./importAssetMeta";
import type { ImportMarket } from "./importEngine";
import { makeProvenanceIssue, type ProvenanceIssue } from "./importProvenance";
import {
  formatScale,
  requireIsoDate,
  requirePositiveDecimal,
  requireSymbolOrId,
} from "./trValidation";
import type { CurrencyCode, NumericString } from "./types";

export interface BulkAssetDraftInput {
  symbol: string;
  quantity: string;
  unitPrice?: string;
  tradeDate?: string;
  portfolioId?: string;
  portfolioName?: string;
  currency?: CurrencyCode;
}

export interface BulkAssetDraftItem {
  id: string;
  symbol: string;
  market: ImportMarket;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
  quantity: NumericString;
  unitPrice: NumericString | null;
  priceStatus: "explicit" | "market_pending";
  tradeDate: string;
  portfolioId: string | null;
  portfolioName: string;
  rowNumber?: number;
}

export interface BulkAssetDraftOptions {
  id: string;
  portfolios?: readonly CustomPortfolio[];
  defaultPortfolioId?: string;
  defaultTradeDate: string;
}

export interface BulkPasteParseResult {
  items: BulkAssetDraftItem[];
  issues: ProvenanceIssue[];
  totalLines: number;
}

const SYMBOL_HEADER_KEYS = new Set([
  "symbol",
  "ticker",
  "sembol",
  "kod",
  "hisse",
  "varlik",
  "enstruman",
]);

const QUANTITY_HEADER_KEYS = new Set(["quantity", "qty", "adet", "miktar", "lot", "gram"]);

function isIsoDateCandidate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

/** Seri ekleme formundan gelen tek varlık taslağını yalnızca decimal.js ile doğrular. */
export function createBulkAssetDraft(
  input: BulkAssetDraftInput,
  options: BulkAssetDraftOptions,
): BulkAssetDraftItem {
  const symbol = requireSymbolOrId(input.symbol, "Sembol").toUpperCase();
  const quantityDec = requirePositiveDecimal(normalizeImportNumber(input.quantity, "Adet"), "Adet");

  const priceRaw = (input.unitPrice ?? "").trim();
  let unitPrice: NumericString | null = null;
  let priceStatus: "explicit" | "market_pending" = "market_pending";
  if (priceRaw) {
    const priceDec = requirePositiveDecimal(normalizeImportNumber(priceRaw, "Birim Fiyat"), "Birim Fiyat");
    unitPrice = formatScale(priceDec, 8);
    priceStatus = "explicit";
  }

  const dateRaw = (input.tradeDate ?? "").trim();
  const tradeDate = dateRaw
    ? requireIsoDate(dateRaw, "Tarih")
    : requireIsoDate(options.defaultTradeDate, "Varsayılan tarih");

  const resolvedByName = input.portfolioName
    ? resolveImportPortfolio(input.portfolioName, options.portfolios, options.defaultPortfolioId)
    : null;
  const fallback = resolveImportPortfolio(
    undefined,
    options.portfolios,
    input.portfolioId ?? options.defaultPortfolioId,
  );
  const target =
    resolvedByName && !resolvedByName.willCreatePortfolio ? resolvedByName : fallback;

  const meta = inferImportAssetMeta(symbol, undefined, input.currency);
  return {
    id: options.id,
    symbol,
    market: meta.market,
    assetClass: meta.assetClass,
    subType: meta.subType,
    currency: meta.currency,
    quantity: formatScale(quantityDec, 8),
    unitPrice,
    priceStatus,
    tradeDate,
    portfolioId: target.portfolioId,
    portfolioName: target.portfolioName,
  };
}

function splitPasteLine(line: string): string[] {
  if (line.includes("\t")) {
    return line.split("\t").map((cell) => cell.trim());
  }
  if (line.includes(";")) {
    return line.split(";").map((cell) => cell.trim());
  }
  if (/,\s/.test(line) || /[^0-9],/.test(line)) {
    return line.split(",").map((cell) => cell.trim());
  }
  const tokens = line.trim().split(/\s+/);
  if (tokens.length <= 4) {
    return tokens;
  }
  if (isIsoDateCandidate(tokens[3] ?? "")) {
    return [tokens[0]!, tokens[1]!, tokens[2]!, tokens[3]!, tokens.slice(4).join(" ")];
  }
  return [tokens[0]!, tokens[1]!, tokens[2]!, tokens.slice(3).join(" ")];
}

function cellIssue(
  rowNumber: number,
  columnIndex: number,
  columnHeader: string,
  rawValue: string,
  code: ProvenanceIssue["code"],
  detail: string,
): ProvenanceIssue {
  return makeProvenanceIssue(
    { rowNumber, columnIndex, columnHeader, rawValue },
    "error",
    code,
    detail,
  );
}

/**
 * Excel, Google Sheets veya not defterinden yapıştırılan çok satırlı listeyi
 * decimal.js hassasiyeti ve kesin Satır/Sütun kaynak izi ile ayrıştırır.
 */
export function parseBulkAssetPaste(
  rawText: string,
  options: Omit<BulkAssetDraftOptions, "id">,
): BulkPasteParseResult {
  if (exceedsUtf8ByteLimit(rawText, MAX_CSV_BYTES)) {
    return {
      items: [],
      issues: [
        cellIssue(
          1,
          1,
          "Liste",
          "",
          "INVALID_ROW_FORMAT",
          "Yapıştırılan liste 2 MB üst sınırını aşıyor. Lütfen listeyi bölerek aktarın.",
        ),
      ],
      totalLines: 0,
    };
  }
  const cleaned = rawText.replace(/^\uFEFF/, "");
  if (!cleaned.trim()) {
    return { items: [], issues: [], totalLines: 0 };
  }

  const rawLines = cleaned.split(/\r?\n/);
  const items: BulkAssetDraftItem[] = [];
  const issues: ProvenanceIssue[] = [];
  let totalLines = 0;
  let checkedHeader = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i]?.trim() ?? "";
    if (!line) {
      continue;
    }
    const rowNumber = i + 1;
    const cells = splitPasteLine(line);

    if (!checkedHeader) {
      checkedHeader = true;
      const col1Key = normalizeHeaderKey(cells[0] ?? "");
      const col2Key = normalizeHeaderKey(cells[1] ?? "");
      if (SYMBOL_HEADER_KEYS.has(col1Key) && QUANTITY_HEADER_KEYS.has(col2Key)) {
        continue;
      }
    }

    totalLines += 1;
    if (totalLines > MAX_IMPORT_ROWS) {
      return {
        items: [],
        issues: [
          cellIssue(
            rowNumber,
            1,
            "Liste",
            "",
            "INVALID_ROW_FORMAT",
            `Tek seferde en fazla ${MAX_IMPORT_ROWS} satır yapıştırılabilir. Lütfen listeyi bölerek aktarın.`,
          ),
        ],
        totalLines,
      };
    }
    const rowIssues: ProvenanceIssue[] = [];
    const symbolRaw = (cells[0] ?? "").trim();
    const qtyRaw = (cells[1] ?? "").trim();
    const col3Raw = (cells[2] ?? "").trim();
    const col4Raw = (cells[3] ?? "").trim();
    const col5Raw = (cells[4] ?? "").trim();

    let symbol = "";
    if (!symbolRaw) {
      rowIssues.push(cellIssue(rowNumber, 1, "Sembol", symbolRaw, "MISSING_FIELD", "Eksik zorunlu alan"));
    } else {
      try {
        symbol = requireSymbolOrId(symbolRaw, "Sembol").toUpperCase();
      } catch {
        rowIssues.push(cellIssue(rowNumber, 1, "Sembol", symbolRaw, "INVALID_ROW_FORMAT", "Geçersiz varlık sembolü"));
      }
    }

    let quantityDec: Decimal | null = null;
    if (!qtyRaw) {
      rowIssues.push(cellIssue(rowNumber, 2, "Adet", qtyRaw, "MISSING_FIELD", "Eksik zorunlu alan"));
    } else {
      try {
        const parsed = new Decimal(normalizeImportNumber(qtyRaw, "Adet"));
        if (parsed.lte(0)) {
          rowIssues.push(cellIssue(rowNumber, 2, "Adet", qtyRaw, "NON_POSITIVE_QUANTITY", "Geçersiz miktar"));
        } else {
          quantityDec = parsed;
        }
      } catch {
        rowIssues.push(cellIssue(rowNumber, 2, "Adet", qtyRaw, "INVALID_NUMBER", "Geçersiz sayısal değer"));
      }
    }

    let unitPrice: NumericString | null = null;
    let priceStatus: "explicit" | "market_pending" = "market_pending";
    let tradeDate = options.defaultTradeDate;
    let portfolioNameInput: string | undefined;

    if (col3Raw) {
      if (isIsoDateCandidate(col3Raw)) {
        try {
          tradeDate = requireIsoDate(col3Raw, "Tarih");
        } catch {
          rowIssues.push(cellIssue(rowNumber, 3, "Tarih", col3Raw, "BAD_DATE", "Geçersiz tarih"));
        }
      } else {
        try {
          const parsed = new Decimal(normalizeImportNumber(col3Raw, "Birim Fiyat"));
          if (parsed.lte(0)) {
            rowIssues.push(cellIssue(rowNumber, 3, "Birim Fiyat", col3Raw, "NON_POSITIVE_PRICE", "Geçersiz fiyat"));
          } else {
            unitPrice = formatScale(parsed, 8);
            priceStatus = "explicit";
          }
        } catch {
          rowIssues.push(cellIssue(rowNumber, 3, "Birim Fiyat", col3Raw, "INVALID_NUMBER", "Geçersiz sayısal değer"));
        }
      }
    }

    if (col4Raw) {
      if (isIsoDateCandidate(col4Raw)) {
        try {
          tradeDate = requireIsoDate(col4Raw, "Tarih");
        } catch {
          rowIssues.push(cellIssue(rowNumber, 4, "Tarih", col4Raw, "BAD_DATE", "Geçersiz tarih"));
        }
      } else {
        portfolioNameInput = col4Raw;
      }
    }

    if (col5Raw) {
      portfolioNameInput = col5Raw;
    }

    if (rowIssues.length > 0 || !symbol || !quantityDec) {
      issues.push(...rowIssues);
      continue;
    }

    const matched = portfolioNameInput
      ? resolveImportPortfolio(portfolioNameInput, options.portfolios, options.defaultPortfolioId)
      : null;
    const fallback = resolveImportPortfolio(undefined, options.portfolios, options.defaultPortfolioId);
    const target = matched && !matched.willCreatePortfolio ? matched : fallback;
    const meta = inferImportAssetMeta(symbol);

    items.push({
      id: `paste-r${rowNumber}-${symbol}`,
      symbol,
      market: meta.market,
      assetClass: meta.assetClass,
      subType: meta.subType,
      currency: meta.currency,
      quantity: formatScale(quantityDec, 8),
      unitPrice,
      priceStatus,
      tradeDate,
      portfolioId: target.portfolioId,
      portfolioName: target.portfolioName,
      rowNumber,
    });
  }

  return { items, issues, totalLines };
}
