import Decimal from "decimal.js";
import { parseLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import type { CurrencyCode } from "@/core/finance";

export const FX_LOADING_LABEL = "Kur çekiliyor...";
export const FX_KEEP_NOTE = "Bu tarih için kur alınamadı; mevcut kur korundu.";
export const UNIT_COST_GAP_NOTE =
  "Girilen birim maliyet güncel fiyattan çok uzak görünüyor; nokta/virgül ayrımını kontrol edin.";

export interface TradeDateFxResult {
  ok: boolean;
  rate: string | null;
}

interface FxRatePayload {
  found?: boolean;
  usdTry?: string | null;
  rate?: string | null;
  isFallback?: boolean;
}

/** Dahili fx-rate ucundan tarihsel kuru okur. Hata ve fallback mevcut kuru ezmez. */
export async function fetchTradeDateFx(
  date: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<TradeDateFxResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, rate: null };
  }
  try {
    const response = await fetchImpl(`/api/market-prices/fx-rate?date=${encodeURIComponent(date)}`, {
      cache: "no-store",
    });
    if (!response.ok) {
      return { ok: false, rate: null };
    }
    const data = (await response.json()) as FxRatePayload;
    const raw = data.usdTry ?? data.rate ?? null;
    if (data.found === false || data.isFallback === true || raw == null || String(raw).trim() === "") {
      return { ok: false, rate: null };
    }
    const parsed = parseLocaleDecimal(String(raw));
    if (!parsed || !parsed.gt(0)) {
      return { ok: false, rate: null };
    }
    return { ok: true, rate: parsed.toFixed() };
  } catch {
    return { ok: false, rate: null };
  }
}

/** Güncel TL piyasa değerinden, varlığın para birimindeki birim fiyatı çıkarır. */
export function liveUnitPrice(
  marketValueTry: string,
  quantity: string,
  currency: CurrencyCode,
  usdTryRate: string,
): string | null {
  const market = parseLocaleDecimal(marketValueTry);
  const qty = parseLocaleDecimal(quantity);
  if (!market || !qty || !market.gt(0) || !qty.gt(0)) {
    return null;
  }
  const unitTry = market.div(qty);
  if (currency === "USD") {
    const fx = parseLocaleDecimal(usdTryRate);
    if (!fx || !fx.gt(0)) {
      return null;
    }
    const unitUsd = unitTry.div(fx);
    return unitUsd.gt(0) ? unitUsd.toFixed() : null;
  }
  if (currency !== "TRY") {
    return null;
  }
  return unitTry.gt(0) ? unitTry.toFixed() : null;
}

/** Girilen birim maliyet, canlı fiyattan 10 kattan fazla uzaksa true. */
export function isUnitCostFarFromMarket(unitRaw: string, liveUnitRaw: string | null): boolean {
  if (!liveUnitRaw) {
    return false;
  }
  const entered = parseLocaleDecimal(unitRaw);
  const live = parseLocaleDecimal(liveUnitRaw);
  if (!entered || !live || !entered.gt(0) || !live.gt(0)) {
    return false;
  }
  return Decimal.max(entered, live).div(Decimal.min(entered, live)).gt(10);
}
