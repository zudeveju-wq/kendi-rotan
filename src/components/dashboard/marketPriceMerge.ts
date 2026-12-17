"use client";

import {
  computeHoldingMarketValueTry,
  toDecimal,
  type MarketPriceQuote,
} from "@/core/finance";
import type { HoldingRecord } from "./recordTypes";

export interface HoldingValuationContext {
  quote: MarketPriceQuote;
  usdTryRate: string | null;
  eurTryRate: string | null;
}

export interface MergePricedHoldingOptions {
  minPriceAsOfMs?: number;
}

function parseTimestampMs(raw: string | null | undefined): number {
  if (!raw) return Number.NaN;
  return Date.parse(raw);
}

function resolveEffectiveFloorMs(
  currentAsOf: string | null | undefined,
  minPriceAsOfMs?: number,
): number {
  const currentMs = parseTimestampMs(currentAsOf);
  const floorMs =
    minPriceAsOfMs !== undefined && Number.isFinite(minPriceAsOfMs)
      ? minPriceAsOfMs
      : Number.NaN;
  if (!Number.isNaN(currentMs) && !Number.isNaN(floorMs)) {
    return Math.max(currentMs, floorMs);
  }
  return !Number.isNaN(currentMs) ? currentMs : floorMs;
}

function isRejectedByTimestampFloor(
  incomingAsOf: string | null | undefined,
  currentAsOf: string | null | undefined,
  minPriceAsOfMs?: number,
): boolean {
  const floorMs = resolveEffectiveFloorMs(currentAsOf, minPriceAsOfMs);
  if (Number.isNaN(floorMs)) return false;
  const incomingMs = parseTimestampMs(incomingAsOf);
  if (Number.isNaN(incomingMs)) return true;
  return incomingMs < floorMs;
}

function isPositiveFiniteDecimal(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const dec = toDecimal(raw);
    return dec.isFinite() && dec.gt(0);
  } catch {
    return false;
  }
}

/**
 * Canli piyasa degerlemesini guncel kullanici kaydinin uzerine yalnizca fiyat alanlariyla uygular.
 * Yuvarlanmis toplamdan yeniden olcekleme yapmaz; gecerli ham fiyat + ayni yanitin kuruyla
 * guncel adedi Decimal uzerinden degerler. Guvenli degerleme mumkun degilse kaydi korur.
 */
export function mergePricedHolding(
  current: HoldingRecord,
  priced: HoldingRecord,
  context?: HoldingValuationContext,
  options?: MergePricedHoldingOptions,
): HoldingRecord {
  if (current.symbol !== priced.symbol || current.assetClass !== priced.assetClass) {
    return current;
  }

  const incomingAsOf = context ? (context.quote.priceAsOf ?? null) : (priced.priceAsOf ?? null);
  if (isRejectedByTimestampFloor(incomingAsOf, current.priceAsOf, options?.minPriceAsOfMs)) {
    return current;
  }

  let curQty;
  try {
    curQty = toDecimal(current.quantity);
  } catch {
    return current;
  }
  if (!curQty.isFinite()) {
    return current;
  }
  if (curQty.lte(0)) {
    return current.marketValueTry === "0.00" ? current : { ...current, marketValueTry: "0.00" };
  }

  if (context) {
    const revalued = computeHoldingMarketValueTry(
      current.quantity,
      context.quote,
      context.usdTryRate,
      context.eurTryRate,
    );
    if (!revalued) {
      return current;
    }
    return {
      ...current,
      marketValueTry: revalued,
      priceSource: context.quote.priceSource ?? priced.priceSource ?? current.priceSource,
      priceAsOf: context.quote.priceAsOf ?? current.priceAsOf ?? null,
      staleSince: context.quote.staleSince ?? priced.staleSince ?? null,
      lastError: priced.lastError ?? null,
    };
  }

  if (current.quantity !== priced.quantity) {
    return current;
  }
  if (!isPositiveFiniteDecimal(priced.marketValueTry)) {
    return current;
  }

  return {
    ...current,
    marketValueTry: priced.marketValueTry,
    priceSource: priced.priceSource ?? current.priceSource,
    priceAsOf: priced.priceAsOf ?? current.priceAsOf ?? null,
    staleSince: priced.staleSince ?? null,
    lastError: priced.lastError ?? null,
  };
}
