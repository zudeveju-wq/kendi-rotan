import Decimal from "decimal.js";
import {
  createCashflowEntry,
  createRecurringTemplate,
  type CashflowEntryInput,
  type RecurringCashflowTemplateInput,
} from "@/core/finance";
import type { CashflowEditPatch } from "./recordTypes";

const FORMAT_HINT = "Örn: 1500,00 veya 123,45";
const AMBIGUOUS_HINT =
  'tek ayraçlı 3 haneli biçim binlik veya ondalık olarak tahmin edilmez. Örn: 1500,00 veya 1.500,00';

const ALLOWED_CASHFLOW_PATCH_KEYS: ReadonlyArray<keyof CashflowEditPatch> = [
  "flowType",
  "category",
  "amount",
  "currency",
  "flowDate",
  "isRecurring",
  "note",
];

function countChar(text: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === ch) count += 1;
  }
  return count;
}

/**
 * Kullanıcı TL tutar girdisini giriş sınırında sıkı ve belirsizliksiz doğrular.
 * Geçerli biçimler: "123,45", "234.56", "12", "0,01", "1.500,00", "1,500.00".
 * Belirsiz tek ayraçlı 3 hane ("1.500", "1,500"), hatalı gruplama, boş, 0, negatif,
 * bilimsel gösterim ve geçersiz metinler reddedilir.
 * Her zaman 2 ondalık basamaklı kanonik Decimal dizesi döner (ör. "123.45").
 */
export function parseStrictTryAmount(raw: unknown, label = "Tutar"): string {
  if (raw instanceof Decimal) {
    if (!raw.isFinite() || raw.isNaN() || raw.lte(0)) {
      throw new Error(`${label} sıfırdan büyük olmalıdır. ${FORMAT_HINT}`);
    }
    return raw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  }

  if (typeof raw !== "string") {
    throw new Error(`${label} geçerli bir TL tutarı olmalıdır. ${FORMAT_HINT}`);
  }

  const text = raw.trim();
  if (text === "") {
    throw new Error(`${label} boş olamaz. ${FORMAT_HINT}`);
  }

  if (!/^[\d.,]+$/.test(text)) {
    throw new Error(`${label} geçerli bir TL tutarı olmalıdır. ${FORMAT_HINT}`);
  }

  const commas = countChar(text, ",");
  const dots = countChar(text, ".");
  let canonical: string | null = null;

  if (commas === 0 && dots === 0) {
    if (/^\d+$/.test(text)) {
      canonical = text;
    }
  } else if (commas === 1 && dots === 0) {
    const [intPart, fracPart] = text.split(",");
    if (intPart && fracPart && /^\d+$/.test(intPart) && /^\d+$/.test(fracPart)) {
      if (fracPart.length === 3) {
        throw new Error(`${label} biçimi belirsiz: ${AMBIGUOUS_HINT}`);
      }
      if (fracPart.length <= 2) {
        canonical = `${intPart}.${fracPart}`;
      }
    }
  } else if (dots === 1 && commas === 0) {
    const [intPart, fracPart] = text.split(".");
    if (intPart && fracPart && /^\d+$/.test(intPart) && /^\d+$/.test(fracPart)) {
      if (fracPart.length === 3) {
        throw new Error(`${label} biçimi belirsiz: ${AMBIGUOUS_HINT}`);
      }
      if (fracPart.length <= 2) {
        canonical = `${intPart}.${fracPart}`;
      }
    }
  } else if (commas === 1 && dots >= 1 && text.lastIndexOf(",") > text.lastIndexOf(".")) {
    const [intPart, fracPart] = text.split(",");
    if (
      intPart &&
      fracPart &&
      /^\d{1,3}(\.\d{3})+$/.test(intPart) &&
      /^\d{1,2}$/.test(fracPart)
    ) {
      canonical = `${intPart.split(".").join("")}.${fracPart}`;
    }
  } else if (dots === 1 && commas >= 1 && text.lastIndexOf(".") > text.lastIndexOf(",")) {
    const [intPart, fracPart] = text.split(".");
    if (
      intPart &&
      fracPart &&
      /^\d{1,3}(,\d{3})+$/.test(intPart) &&
      /^\d{1,2}$/.test(fracPart)
    ) {
      canonical = `${intPart.split(",").join("")}.${fracPart}`;
    }
  }

  if (!canonical || !/^\d+(\.\d{1,2})?$/.test(canonical)) {
    throw new Error(`${label} geçerli bir TL tutarı olmalıdır. ${FORMAT_HINT}`);
  }

  const parsed = new Decimal(canonical);
  if (!parsed.isFinite() || parsed.isNaN() || parsed.lte(0)) {
    throw new Error(`${label} sıfırdan büyük olmalıdır. ${FORMAT_HINT}`);
  }

  return parsed.toFixed(2);
}

/**
 * Kısmi gelir-gider güncelleme yaması oluşturur.
 * Yalnız nesnenin kendi (Object.hasOwn) izinli alanlarını taşır; tutar varsa sıkı TL kuralıyla doğrular.
 */
export function buildSafeCashflowPatch(patch: CashflowEditPatch): Partial<CashflowEditPatch> {
  if (!patch || typeof patch !== "object") {
    throw new Error("Geçersiz güncelleme verisi.");
  }
  const safe: Partial<CashflowEditPatch> = {};
  for (const key of ALLOWED_CASHFLOW_PATCH_KEYS) {
    if (!Object.hasOwn(patch, key)) {
      continue;
    }
    const value = patch[key];
    if (value === undefined) {
      continue;
    }
    if (key === "amount") {
      safe.amount = parseStrictTryAmount(value, "Tutar");
    } else {
      (safe as Record<string, unknown>)[key] = value;
    }
  }
  return safe;
}

/** Gelir/gider ekleme girdisini demo onayı veya yazma öncesinde doğrular. */
export function validateCashflowPreflight(
  input: Omit<CashflowEntryInput, "id">,
): Omit<CashflowEntryInput, "id"> {
  const validatedAmount = parseStrictTryAmount(input.amount, "Tutar");
  createCashflowEntry({ ...input, amount: validatedAmount, id: "cf-preflight" });
  return { ...input, amount: validatedAmount };
}

/** Aylık tekrar şablon girdisini kısmi yazım veya demo onayı öncesinde doğrular. */
export function validateRecurringTemplatePreflight(
  input: Omit<RecurringCashflowTemplateInput, "id">,
): Omit<RecurringCashflowTemplateInput, "id"> {
  const validatedAmount = parseStrictTryAmount(input.amount, "Tutar");
  createRecurringTemplate({ ...input, amount: validatedAmount, id: "tpl-preflight" });
  return { ...input, amount: validatedAmount };
}
