import Decimal from "decimal.js";
export { classifyKnownUsEtf, isKnownUsEtfSymbol } from "./usEtfSymbols";
import { sanitizeSeriesPoints, type PreparedChartSeries } from "./chartSeries";
import { parseFiniteDecimal } from "./fireEngine";
import type { DecimalInput } from "./index";
import type { CurrencyCode, NumericString } from "./types";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

export const ASSET_CLASSES = [
  "TL_CASH",
  "BIST",
  "COMMODITY",
  "FX",
  "FUND",
  "EUROBOND",
  "CRYPTO",
  "US_EQUITY",
] as const;

export type AssetClass = (typeof ASSET_CLASSES)[number];

export const TL_SUB_TYPES = [
  "KASA",
  "VADESIZ_MEVDUAT",
  "VADELI_MEVDUAT",
  "BES",
  "DIGER",
] as const;

export type TlSubType = (typeof TL_SUB_TYPES)[number];

export const FUND_SUB_TYPES = ["MENKUL_KIYMET", "EMEKLILIK", "BYF"] as const;

export type FundSubType = (typeof FUND_SUB_TYPES)[number];
export type AssetSubType = TlSubType | FundSubType;
export type QuoteSourceType = "yahoo" | "tefas" | "befas" | "binance" | "tcmb" | "manual";

export interface AssetClassMetadata {
  assetClass: AssetClass;
  label: string;
  subType?: AssetSubType;
  subTypeLabel?: string;
  isDelayed: boolean;
  delayMinutes: number;
  delayLabel: string | null;
  defaultSource: QuoteSourceType;
}

export interface AssetHoldingInput {
  id: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  currency: CurrencyCode;
  quantity: DecimalInput;
  marketValueTry: DecimalInput;
  costTry: DecimalInput;
  priceSource?: QuoteSourceType;
  priceAsOf?: string | null;
  staleSince?: string | null;
  lastError?: string | null;
}

export interface AssetHolding {
  id: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  subType?: AssetSubType;
  label: string;
  subTypeLabel?: string;
  currency: CurrencyCode;
  quantity: NumericString;
  marketValueTry: NumericString;
  costTry: NumericString;
  pnlTry: NumericString;
  priceSource: QuoteSourceType;
  isDelayed: boolean;
  delayMinutes: number;
  delayLabel: string | null;
  priceAsOf: string | null;
  staleSince: string | null;
  lastError: string | null;
}

export interface SubTypeAllocationItem {
  subType: AssetSubType;
  label: string;
  valueTry: NumericString;
  allocationPct: NumericString;
  holdingCount: number;
}

export interface AssetAllocationItem {
  assetClass: AssetClass;
  label: string;
  valueTry: NumericString;
  costTry: NumericString;
  allocationPct: NumericString;
  holdingCount: number;
  delayedCount: number;
  staleCount: number;
  subBreakdowns: SubTypeAllocationItem[];
}

export interface PortfolioAllocationSummary {
  totalValueTry: NumericString;
  totalCostTry: NumericString;
  totalPnlTry: NumericString;
  returnPct: NumericString;
  items: AssetAllocationItem[];
  holdingCount: number;
}

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  TL_CASH: "TL Nakit ve Mevduat",
  BIST: "BIST",
  COMMODITY: "Emtia",
  FX: "Döviz",
  FUND: "Fon",
  EUROBOND: "Eurobond",
  CRYPTO: "Kripto",
  US_EQUITY: "ABD Borsaları",
};

export const TL_SUB_TYPE_LABELS: Record<TlSubType, string> = {
  KASA: "Kasa",
  VADESIZ_MEVDUAT: "Vadesiz Mevduat",
  VADELI_MEVDUAT: "Vadeli Mevduat",
  BES: "BES",
  DIGER: "Diğer",
};

export const FUND_SUB_TYPE_LABELS: Record<FundSubType, string> = {
  MENKUL_KIYMET: "Menkul Kıymet",
  EMEKLILIK: "Emeklilik",
  BYF: "BYF",
};

const TL_SUB_TYPE_SET = new Set<string>(TL_SUB_TYPES);
const FUND_SUB_TYPE_SET = new Set<string>(FUND_SUB_TYPES);
const ASSET_CLASS_SET = new Set<string>(ASSET_CLASSES);

/**
 * Varlik sinifi ve alt kirilima gore gecikme ve kaynak meta bilgisini uretir.
 */
export function getAssetClassMetadata(
  assetClass: AssetClass,
  subType?: AssetSubType,
): AssetClassMetadata {
  if (!ASSET_CLASS_SET.has(assetClass)) {
    throw new Error(`Gecersiz varlik sinifi: ${String(assetClass)}`);
  }

  if (assetClass === "TL_CASH") {
    if (!subType || !TL_SUB_TYPE_SET.has(subType)) {
      throw new Error("TL varliklari icin gecerli bir alt kirilim secilmelidir.");
    }
    const tlSub = subType as TlSubType;
    return {
      assetClass,
      label: ASSET_CLASS_LABELS[assetClass],
      subType: tlSub,
      subTypeLabel: TL_SUB_TYPE_LABELS[tlSub],
      isDelayed: false,
      delayMinutes: 0,
      delayLabel: null,
      defaultSource: "manual",
    };
  }

  if (assetClass === "FUND") {
    if (!subType || !FUND_SUB_TYPE_SET.has(subType)) {
      throw new Error("Fon varliklari icin gecerli bir alt kirilim secilmelidir.");
    }
    const fundSub = subType as FundSubType;
    const isByf = fundSub === "BYF";
    const defaultSource: QuoteSourceType =
      fundSub === "EMEKLILIK" ? "befas" : isByf ? "yahoo" : "tefas";

    return {
      assetClass,
      label: ASSET_CLASS_LABELS[assetClass],
      subType: fundSub,
      subTypeLabel: FUND_SUB_TYPE_LABELS[fundSub],
      isDelayed: isByf,
      delayMinutes: isByf ? 15 : 0,
      delayLabel: isByf ? "15 dk gecikmeli" : null,
      defaultSource,
    };
  }

  if (subType !== undefined) {
    throw new Error(`${ASSET_CLASS_LABELS[assetClass]} sinifi alt kirilim kabul etmez.`);
  }

  const isDelayed = assetClass === "BIST" || assetClass === "EUROBOND";
  const defaultSourceMap: Record<Exclude<AssetClass, "TL_CASH" | "FUND">, QuoteSourceType> = {
    BIST: "yahoo",
    COMMODITY: "yahoo",
    FX: "tcmb",
    EUROBOND: "yahoo",
    CRYPTO: "binance",
    US_EQUITY: "yahoo",
  };

  return {
    assetClass,
    label: ASSET_CLASS_LABELS[assetClass],
    isDelayed,
    delayMinutes: isDelayed ? 15 : 0,
    delayLabel: isDelayed ? "15 dk gecikmeli" : null,
    defaultSource: defaultSourceMap[assetClass],
  };
}

/**
 * Varlik pozisyon girdisini dogrular ve normalize edilmis AssetHolding dondurur.
 */
export function createAssetHolding(input: AssetHoldingInput): AssetHolding {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";

  if (!id || !symbol || !name) {
    throw new Error("Varlik id, sembol ve adi bos olamaz.");
  }

  const meta = getAssetClassMetadata(input.assetClass, input.subType);
  const quantity = parseFiniteDecimal(input.quantity, "Adet");
  const marketValue = parseFiniteDecimal(input.marketValueTry, "Piyasa degeri");
  const cost = parseFiniteDecimal(input.costTry, "Maliyet");

  if (quantity.lte(ZERO)) {
    throw new Error("Varlik adedi sifirdan buyuk olmalidir.");
  }
  if (marketValue.isNegative() || cost.isNegative()) {
    throw new Error("Piyasa degeri ve maliyet negatif olamaz.");
  }

  const pnl = marketValue.minus(cost);

  return {
    id,
    symbol,
    name,
    assetClass: meta.assetClass,
    subType: meta.subType,
    label: meta.label,
    subTypeLabel: meta.subTypeLabel,
    currency: input.currency,
    quantity: quantity.toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8),
    marketValueTry: marketValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    costTry: cost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    pnlTry: pnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    priceSource: input.priceSource ?? meta.defaultSource,
    isDelayed: meta.isDelayed,
    delayMinutes: meta.delayMinutes,
    delayLabel: meta.delayLabel,
    priceAsOf: input.priceAsOf ?? null,
    staleSince: input.staleSince ?? null,
    lastError: input.lastError ?? null,
  };
}

/**
 * Varlik siniflarina ve alt kirilimlara gore portfoy dagilimini decimal.js ile hesaplar.
 */
export function summarizeAssetAllocation(
  holdings: ReadonlyArray<AssetHolding>,
): PortfolioAllocationSummary {
  let totalValue = ZERO;
  let totalCost = ZERO;

  const classMap = new Map<
    AssetClass,
    {
      value: Decimal;
      cost: Decimal;
      count: number;
      delayedCount: number;
      staleCount: number;
      subMap: Map<AssetSubType, { label: string; value: Decimal; count: number }>;
    }
  >();

  for (const h of holdings) {
    const val = new Decimal(h.marketValueTry);
    const cost = new Decimal(h.costTry);
    totalValue = totalValue.plus(val);
    totalCost = totalCost.plus(cost);

    const existing = classMap.get(h.assetClass) ?? {
      value: ZERO,
      cost: ZERO,
      count: 0,
      delayedCount: 0,
      staleCount: 0,
      subMap: new Map(),
    };

    existing.value = existing.value.plus(val);
    existing.cost = existing.cost.plus(cost);
    existing.count += 1;
    if (h.isDelayed) existing.delayedCount += 1;
    if (h.staleSince !== null) existing.staleCount += 1;

    if (h.subType && h.subTypeLabel) {
      const subEntry = existing.subMap.get(h.subType) ?? {
        label: h.subTypeLabel,
        value: ZERO,
        count: 0,
      };
      subEntry.value = subEntry.value.plus(val);
      subEntry.count += 1;
      existing.subMap.set(h.subType, subEntry);
    }

    classMap.set(h.assetClass, existing);
  }

  const items: AssetAllocationItem[] = [];
  for (const assetClass of ASSET_CLASSES) {
    const bucket = classMap.get(assetClass);
    if (!bucket) continue;

    const allocationPct = totalValue.gt(ZERO)
      ? bucket.value.div(totalValue).mul(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : ZERO;

    const subBreakdowns: SubTypeAllocationItem[] = Array.from(bucket.subMap.entries()).map(
      ([subType, sub]) => ({
        subType,
        label: sub.label,
        valueTry: sub.value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
        allocationPct: (totalValue.gt(ZERO)
          ? sub.value.div(totalValue).mul(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          : ZERO
        ).toFixed(2),
        holdingCount: sub.count,
      }),
    );

    items.push({
      assetClass,
      label: ASSET_CLASS_LABELS[assetClass],
      valueTry: bucket.value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      costTry: bucket.cost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      allocationPct: allocationPct.toFixed(2),
      holdingCount: bucket.count,
      delayedCount: bucket.delayedCount,
      staleCount: bucket.staleCount,
      subBreakdowns,
    });
  }

  const totalPnl = totalValue.minus(totalCost);
  const returnPct = totalCost.gt(ZERO)
    ? totalPnl.div(totalCost).mul(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : ZERO;

  return {
    totalValueTry: totalValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    totalCostTry: totalCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    totalPnlTry: totalPnl.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    returnPct: returnPct.toFixed(2),
    items,
    holdingCount: holdings.length,
  };
}

/**
 * Portfoy dagilim ozetini grafik serisine donusturur.
 */
export function buildAssetAllocationSeries(
  summary: PortfolioAllocationSummary | null | undefined,
): PreparedChartSeries {
  if (!summary || summary.items.length === 0) {
    return sanitizeSeriesPoints([]);
  }
  return sanitizeSeriesPoints(
    summary.items.map((item) => ({
      label: item.label,
      value: item.valueTry,
      secondaryValue: item.allocationPct,
    })),
  );
}
