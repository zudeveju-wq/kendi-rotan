import Decimal from "decimal.js";
import { normalizeImportNumber } from "./csvParser";
import { formatScale, requireCurrency, requirePositiveDecimal } from "./trValidation";
import type { CurrencyCode, NumericString } from "./types";

export {
  createBulkAssetDraft,
  parseBulkAssetPaste,
  type BulkAssetDraftInput,
  type BulkAssetDraftItem,
  type BulkAssetDraftOptions,
  type BulkPasteParseResult,
} from "./bulkAssetPaste";

export const QUICK_ENTRY_PRESETS = ["1000.00", "5000.00", "10000.00"] as const;

export type QuickEntryKind = "CASH_ADD" | "ASSET_BUY" | "NET_WORTH_SNAPSHOT";

export interface QuickHoldingDraft {
  symbol: string;
  name: string;
  assetClass: "TL_CASH" | "BIST";
  subType?: "KASA";
  currency: "TRY";
  quantity: NumericString;
  marketValueTry: NumericString;
  costTry: NumericString;
}

export interface NetWorthSnapshot {
  month: string;
  netWorth: NumericString;
  currency: CurrencyCode;
  fingerprint: string;
}

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function parseMoney(raw: string, label: string): Decimal {
  return requirePositiveDecimal(normalizeImportNumber(raw, label), label);
}

/** 2. dokunuşta seçilen tutarı Decimal ile nakit veya manuel varlık taslağına çevirir. */
export function buildQuickHolding(kind: "CASH_ADD" | "ASSET_BUY", amount: string): QuickHoldingDraft {
  const scaled = formatScale(parseMoney(amount, "Tutar"), 2);
  if (kind === "CASH_ADD") {
    return {
      symbol: "TRY-KASA",
      name: "Nakit",
      assetClass: "TL_CASH",
      subType: "KASA",
      currency: "TRY",
      quantity: formatScale(new Decimal(1), 8),
      marketValueTry: scaled,
      costTry: scaled,
    };
  }
  return {
    symbol: "MANUEL",
    name: "Hızlı giriş",
    assetClass: "BIST",
    currency: "TRY",
    quantity: formatScale(new Decimal(1), 8),
    marketValueTry: scaled,
    costTry: scaled,
  };
}

/** Tek ekranda aylık net varlık anlık görüntüsü. Aynı parmak izi ikinci kez eklenmez. */
export function createNetWorthSnapshot(
  month: string,
  amount: string,
  currency: CurrencyCode = "TRY",
): NetWorthSnapshot {
  const match = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!match || match[2] < "01" || match[2] > "12") {
    throw new Error("Ay YYYY-MM biciminde olmalidir.");
  }
  const safeCurrency = requireCurrency(currency, "Para birimi");
  const netWorth = formatScale(parseMoney(amount, "Net varlik"), 2);
  const canonical = `${match[1]}-${match[2]}|${netWorth}|${safeCurrency}`;
  const partA = fnv1aHex(canonical, 2166136261);
  const partB = fnv1aHex(canonical.split("").reverse().join(""), 2166136261);
  return {
    month: `${match[1]}-${match[2]}`,
    netWorth,
    currency: safeCurrency,
    fingerprint: `snap_${partA}${partB}`,
  };
}

export function mergeNetWorthSnapshot(
  existing: readonly NetWorthSnapshot[],
  next: NetWorthSnapshot,
): { snapshots: NetWorthSnapshot[]; skipped: boolean } {
  if (existing.some((item) => item.fingerprint === next.fingerprint)) {
    return { snapshots: [...existing], skipped: true };
  }
  const withoutMonth = existing.filter((item) => item.month !== next.month);
  return { snapshots: [...withoutMonth, next], skipped: false };
}
