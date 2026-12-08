import { parseFiniteDecimal } from "./fireEngine";

/** Dosyadaki tek hücrenin 1-indeksli satır/sütun kaynağı. */
export interface CellProvenance {
  rowNumber: number;
  columnIndex: number;
  columnHeader: string;
  rawValue: string;
  field?: keyof ImportRawRow;
}

export interface ImportRawRow {
  txDate?: string;
  symbol?: string;
  market?: string;
  txType?: string;
  quantity?: string;
  unitPrice?: string;
  feeAmount?: string;
  currency?: string;
  fxRateUsdTry?: string;
  notes?: string;
  externalId?: string;
  portfolioName?: string;
  /** Başlık satırı dahil, dosyadaki 1-indeksli satır numarası. */
  fileRowNumber?: number;
  cells?: CellProvenance[];
}

type ImportValueField =
  | "txDate"
  | "symbol"
  | "market"
  | "txType"
  | "quantity"
  | "unitPrice"
  | "feeAmount"
  | "currency"
  | "fxRateUsdTry"
  | "notes"
  | "externalId"
  | "portfolioName";

const HEADER_ALIASES: Record<string, ImportValueField> = {
  txdate: "txDate",
  date: "txDate",
  tarih: "txDate",
  islemtarihi: "txDate",
  alistarihi: "txDate",
  symbol: "symbol",
  ticker: "symbol",
  sembol: "symbol",
  kod: "symbol",
  hisse: "symbol",
  varlik: "symbol",
  enstruman: "symbol",
  market: "market",
  piyasa: "market",
  txtype: "txType",
  type: "txType",
  tip: "txType",
  islemtipi: "txType",
  quantity: "quantity",
  qty: "quantity",
  adet: "quantity",
  miktar: "quantity",
  lot: "quantity",
  gram: "quantity",
  unitprice: "unitPrice",
  price: "unitPrice",
  cost: "unitPrice",
  fiyat: "unitPrice",
  birimfiyat: "unitPrice",
  maliyet: "unitPrice",
  alisfiyati: "unitPrice",
  feeamount: "feeAmount",
  fee: "feeAmount",
  komisyon: "feeAmount",
  ucret: "feeAmount",
  currency: "currency",
  parabirimi: "currency",
  doviz: "currency",
  fxrateusdtry: "fxRateUsdTry",
  usdtry: "fxRateUsdTry",
  kur: "fxRateUsdTry",
  notes: "notes",
  not: "notes",
  aciklama: "notes",
  externalid: "externalId",
  refno: "externalId",
  referans: "externalId",
  portfolio: "portfolioName",
  portfoy: "portfolioName",
  hesap: "portfolioName",
};

export const SAMPLE_CSV_FILENAME = "kendi-rotan-ornek.csv";

/** Excel'de Türkçe karakter bozulmayan UTF-8 BOM + `;` ayraçlı sade örnek CSV üretir. */
export function buildSampleSimpleCsv(): string {
  const lines = [
    "Sembol;Adet;Birim Fiyat;Tarih;Portföy;Para Birimi",
    "THYAO;100;295,50;2026-03-01;Genel Portföy;TRY",
    "AAPL;5;210,50;2026-03-05;Yurt Dışı;USD",
    "TCD;250;14,80;2026-03-10;Türk Fonlarım;TRY",
    "GRAM-ALTIN;12,5;3150;2026-03-15;Evdeki Altınlar;TRY",
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Baslik ve islem tipi anahtarlarini ASCII kucuk harfe normalize eder. */
export function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]/g, "");
}

/** TR/US binlik ve ondalik ayiricilarini normalize eder ve sonlu sayiyi dogrular. */
export function normalizeImportNumber(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label} bos olamaz.`);
  }
  const hasComma = trimmed.includes(",");
  const hasDot = trimmed.includes(".");
  let normalized = trimmed;

  if (hasComma && hasDot) {
    normalized =
      trimmed.lastIndexOf(",") > trimmed.lastIndexOf(".")
        ? trimmed.replace(/\./g, "").replace(",", ".")
        : trimmed.replace(/,/g, "");
  } else if (hasComma) {
    const commaCount = (trimmed.match(/,/g) ?? []).length;
    normalized = commaCount > 1 ? trimmed.replace(/,/g, "") : trimmed.replace(",", ".");
  } else if (hasDot) {
    const dotCount = (trimmed.match(/\./g) ?? []).length;
    if (dotCount > 1) {
      normalized = trimmed.replace(/\./g, "");
    }
  }

  parseFiniteDecimal(normalized, label);
  return normalized;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function detectDelimiter(headerLine: string): string {
  const semicolons = (headerLine.match(/;/g) ?? []).length;
  const commas = (headerLine.match(/,/g) ?? []).length;
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  if (tabs > commas && tabs >= semicolons) return "\t";
  if (semicolons > commas) return ";";
  return ",";
}

/**
 * CSV metnini (virgul, noktali virgul veya tab ayirici destekli) ham islem satirlarina donusturur.
 */
export function parseCsvToImportRows(csvText: string): ImportRawRow[] {
  const withoutBom = csvText.replace(/^\uFEFF/, "");
  if (!withoutBom.trim()) {
    return [];
  }

  const lines = withoutBom.split(/\r?\n/);
  let headerLineIndex = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().length > 0) {
      headerLineIndex = i;
      break;
    }
  }
  if (headerLineIndex < 0) {
    return [];
  }

  const delimiter = detectDelimiter(lines[headerLineIndex]);
  const headerCells = splitCsvLine(lines[headerLineIndex], delimiter);
  const headers = headerCells.map((header) => normalizeHeaderKey(header));
  const rows: ImportRawRow[] = [];

  for (let lineIndex = headerLineIndex + 1; lineIndex < lines.length; lineIndex += 1) {
    if (lines[lineIndex].trim().length === 0) {
      continue;
    }
    const cells = splitCsvLine(lines[lineIndex], delimiter);
    const fileRowNumber = lineIndex + 1;
    const row: ImportRawRow = { fileRowNumber, cells: [] };
    headers.forEach((normKey, idx) => {
      const rawValue = cells[idx] ?? "";
      const mapped = HEADER_ALIASES[normKey];
      const provenance: CellProvenance = {
        rowNumber: fileRowNumber,
        columnIndex: idx + 1,
        columnHeader: headerCells[idx]?.trim() ?? "",
        rawValue,
        field: mapped,
      };
      row.cells?.push(provenance);
      if (mapped) {
        row[mapped] = rawValue.trim();
      }
    });
    rows.push(row);
  }

  return rows;
}
