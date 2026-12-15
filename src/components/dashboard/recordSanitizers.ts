import Decimal from "decimal.js";
import {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  createDividendRecord,
  createRecurringTemplate,
  parseFiniteDecimal,
  type DividendRecordInput,
  type RecurringCashflowTemplate,
} from "@/core/finance";
import {
  DEFAULT_BES_SETTINGS,
  type BesBasketTemplate,
  type BesSettings,
} from "./portfolioStoreDefaults";

function splitLast(text: string, sep: string): [string, string] {
  const index = text.lastIndexOf(sep);
  return [text.slice(0, index), text.slice(index + 1)];
}

function isDigits(value: string): boolean {
  return /^\d+$/.test(value);
}

/** İlk grup 1–3, sonrakiler tam 3 hane ise binlik ayraç dizisidir. */
function isThousandsGrouped(intPart: string, sep: "." | ","): boolean {
  const parts = intPart.split(sep);
  if (parts.length < 2 || !/^\d{1,3}$/.test(parts[0])) {
    return false;
  }
  return parts.slice(1).every((part) => /^\d{3}$/.test(part));
}

/**
 * TR/US binlik ve ondalık ayraçlarını decimal.js girdisine çevirir.
 * `107.260,00` -> `107260.00`. Nokta ve virgül birlikte körlemesine silinmez.
 */
export function normalizeLocaleNumber(raw: string): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  let text = raw.trim().replace(/[\s\u00A0\u202F]/g, "");
  if (!text || /nan|infinity/i.test(text)) {
    return null;
  }
  let sign = "";
  if (text[0] === "+" || text[0] === "-") {
    sign = text[0] === "-" ? "-" : "";
    text = text.slice(1);
  }
  if (!text || !/^[\d.,]+$/.test(text)) {
    return null;
  }

  const commas = text.split(",").length - 1;
  const dots = text.split(".").length - 1;
  let body: string | null = null;

  if (commas > 0 && dots > 0) {
    const commaIsDecimal = text.lastIndexOf(",") > text.lastIndexOf(".");
    const [intPart, frac] = splitLast(text, commaIsDecimal ? "," : ".");
    const thousands = commaIsDecimal ? "." : ",";
    if (!isThousandsGrouped(intPart, thousands) || !isDigits(frac)) {
      return null;
    }
    body = `${intPart.split(thousands).join("")}.${frac}`;
  } else if (commas > 1) {
    if (!isThousandsGrouped(text, ",")) {
      return null;
    }
    body = text.split(",").join("");
  } else if (commas === 1) {
    const [intPart, frac] = text.split(",");
    if (!isDigits(intPart) || !isDigits(frac)) {
      return null;
    }
    body = `${intPart}.${frac}`;
  } else if (dots > 1) {
    if (!isThousandsGrouped(text, ".")) {
      return null;
    }
    body = text.split(".").join("");
  } else if (dots === 1) {
    const [intPart, frac] = text.split(".");
    if (!isDigits(intPart) || !isDigits(frac)) {
      return null;
    }
    body = `${intPart}.${frac}`;
  } else if (isDigits(text)) {
    body = text;
  }

  if (!body || !/^\d+(\.\d+)?$/.test(body)) {
    return null;
  }
  return `${sign}${body}`;
}

/** Form metnini Decimal'e çevirir; ayraç belirsiz veya bozuksa null döner. */
export function parseLocaleDecimal(raw: string): Decimal | null {
  const normalized = normalizeLocaleNumber(raw);
  if (!normalized) {
    return null;
  }
  try {
    const parsed = new Decimal(normalized);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

/** Kayıt motoruna gidecek kanonik ondalık metin. Ayrıştırılamazsa ham metin korunur. */
export function canonicalLocaleDecimal(raw: string): string {
  const parsed = parseLocaleDecimal(raw);
  return parsed ? parsed.toFixed() : raw;
}

export function sanitizeRecurringTemplates(raw: unknown): RecurringCashflowTemplate[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: RecurringCashflowTemplate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Partial<RecurringCashflowTemplate>;
    try {
      const firstRevAmount =
        Array.isArray(rec.revisions) && rec.revisions.length > 0
          ? rec.revisions[0]?.amount
          : undefined;
      const hasFirstLink =
        Object.hasOwn(item, "firstOccurrenceCashflowId") &&
        (item as { firstOccurrenceCashflowId?: unknown }).firstOccurrenceCashflowId !== undefined;
      out.push(
        createRecurringTemplate({
          id: String(rec.id ?? ""),
          title: String(rec.title ?? ""),
          flowType: rec.flowType ?? "FIXED_EXPENSE",
          category: String(rec.category ?? ""),
          amount: firstRevAmount ?? "1",
          currency: rec.currency ?? "TRY",
          dayOfMonth: typeof rec.dayOfMonth === "number" ? rec.dayOfMonth : 1,
          startMonth: String(rec.startMonth ?? ""),
          endMonth: rec.endMonth ?? null,
          note: typeof rec.note === "string" ? rec.note : "",
          revisions: Array.isArray(rec.revisions) ? rec.revisions : undefined,
          active: rec.active ?? true,
          ...(hasFirstLink
            ? {
                firstOccurrenceCashflowId: (item as { firstOccurrenceCashflowId?: unknown })
                  .firstOccurrenceCashflowId as string,
              }
            : {}),
        }),
      );
    } catch {
      // Bozuk tekrarlayan sablon atlanir
    }
  }
  return out;
}

export function sanitizeDividends(raw: unknown): DividendRecordInput[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: DividendRecordInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Partial<DividendRecordInput>;
    try {
      const valid = createDividendRecord({
        id: String(rec.id ?? ""),
        symbol: String(rec.symbol ?? ""),
        payDate: String(rec.payDate ?? ""),
        grossAmount: rec.grossAmount ?? "",
        withholdingTax: rec.withholdingTax ?? "0",
        currency: rec.currency ?? "TRY",
        fxRateTry: rec.fxRateTry,
        notes: rec.notes,
      });
      out.push({
        id: valid.id,
        symbol: valid.symbol,
        payDate: valid.payDate,
        grossAmount: valid.grossAmount,
        withholdingTax: valid.withholdingTax,
        currency: valid.currency,
        fxRateTry: valid.fxRateTry,
        notes: valid.notes,
      });
    } catch {
      // Gecersiz temettu kaydi atlanir
    }
  }
  return out;
}

export function sanitizeBesSettings(raw: unknown, fallback: BesSettings = DEFAULT_BES_SETTINGS): BesSettings {
  if (!raw || typeof raw !== "object") {
    return { ...fallback };
  }
  const obj = raw as Partial<BesSettings>;
  let tenureYears = fallback.tenureYears;
  if (obj.tenureYears !== undefined) {
    try {
      const dec = parseFiniteDecimal(String(obj.tenureYears), "BES sure");
      if (dec.gte(0) && dec.lte(60)) {
        tenureYears = dec.toFixed(1).replace(/\.0$/, "");
      }
    } catch {
      // fallback
    }
  }
  let annualGrossMinimumWage = fallback.annualGrossMinimumWage;
  if (obj.annualGrossMinimumWage !== undefined) {
    try {
      const dec = parseFiniteDecimal(String(obj.annualGrossMinimumWage), "Asgari ucret");
      if (dec.eq(240030) || dec.lte(0)) {
        annualGrossMinimumWage = BES_2026_ANNUAL_GROSS_MIN_WAGE;
      } else {
        annualGrossMinimumWage = dec.toFixed(2);
      }
    } catch {
      annualGrossMinimumWage = BES_2026_ANNUAL_GROSS_MIN_WAGE;
    }
  }
  return {
    tenureYears,
    isRetired: Boolean(obj.isRetired),
    annualGrossMinimumWage,
  };
}

const BES_TEMPLATE_SYMBOL = /^[A-Z0-9][A-Z0-9.-]{1,14}$/;
const BES_TEMPLATE_FUND_LIMIT = 12;

export function sanitizeBesBasketTemplate(raw: unknown): BesBasketTemplate | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as {
    funds?: unknown;
    includeStateContribution?: unknown;
    stateSymbol?: unknown;
  };
  if (!Array.isArray(obj.funds)) {
    return null;
  }
  const funds: BesBasketTemplate["funds"] = [];
  for (const item of obj.funds) {
    if (!item || typeof item !== "object" || funds.length >= BES_TEMPLATE_FUND_LIMIT) {
      continue;
    }
    const row = item as { symbol?: unknown; weightPercent?: unknown };
    const symbol = typeof row.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
    if (!BES_TEMPLATE_SYMBOL.test(symbol)) {
      continue;
    }
    if (typeof row.weightPercent !== "string" && typeof row.weightPercent !== "number") {
      continue;
    }
    try {
      const weight = parseFiniteDecimal(canonicalLocaleDecimal(String(row.weightPercent)), "BES yuzde");
      if (weight.lte(0) || weight.gt(100)) {
        continue;
      }
      funds.push({ symbol, weightPercent: weight.toFixed() });
    } catch {
      // Bozuk yuzde satiri atlanir
    }
  }
  if (funds.length === 0) {
    return null;
  }
  const stateRaw = typeof obj.stateSymbol === "string" ? obj.stateSymbol.trim().toUpperCase() : "";
  return {
    funds,
    includeStateContribution: obj.includeStateContribution !== false,
    stateSymbol: BES_TEMPLATE_SYMBOL.test(stateRaw) ? stateRaw : "AGK",
  };
}

export function sameBesBasketTemplate(
  left?: BesBasketTemplate | null,
  right?: BesBasketTemplate | null,
): boolean {
  const a = left ? sanitizeBesBasketTemplate(left) : null;
  const b = right ? sanitizeBesBasketTemplate(right) : null;
  if (!a || !b) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export { sanitizeBesContracts, sanitizeBesPendingContributions } from "./besContractSanitizers";
