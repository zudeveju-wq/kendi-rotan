import { parseFiniteDecimal } from "./fireEngine";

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
}

const HEADER_ALIASES: Record<string, keyof ImportRawRow> = {
  txdate: "txDate",
  date: "txDate",
  tarih: "txDate",
  islemtarihi: "txDate",
  symbol: "symbol",
  sembol: "symbol",
  kod: "symbol",
  hisse: "symbol",
  market: "market",
  piyasa: "market",
  txtype: "txType",
  type: "txType",
  tip: "txType",
  islemtipi: "txType",
  quantity: "quantity",
  adet: "quantity",
  miktar: "quantity",
  lot: "quantity",
  unitprice: "unitPrice",
  price: "unitPrice",
  fiyat: "unitPrice",
  birimfiyat: "unitPrice",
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
};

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
    normalized = trimmed.replace(",", ".");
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
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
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
  const cleaned = csvText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return [];
  }

  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return [];
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeaderKey);

  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line, delimiter);
    const row: ImportRawRow = {};
    headers.forEach((normKey, idx) => {
      const mapped = HEADER_ALIASES[normKey];
      if (mapped && cells[idx] !== undefined) {
        row[mapped] = cells[idx];
      }
    });
    return row;
  });
}
