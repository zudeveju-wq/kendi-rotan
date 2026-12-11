"use client";

import { useEffect, useState } from "react";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import {
  isSyntheticNonMarketSymbol,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  type OhlcPoint,
} from "@/core/finance";

const sparklineCache = new Map<string, number[]>();

/**
 * Gorunen acik pozisyonlar icin (TL_CASH haric) 1H (7 gun) kapanis sparkline verilerini
 * dahili /api/market-prices/history ucundan anonim olarak ceker ve bellek ici onbellekler.
 */
export function useHoldingsSparklines(
  holdings: ReadonlyArray<HoldingRecord>,
): Record<string, number[]> {
  const [seriesByHoldingId, setSeriesByHoldingId] = useState<Record<string, number[]>>({});

  useEffect(() => {
    let cancelled = false;
    const targets = holdings
      .filter((h) => h.assetClass !== "TL_CASH")
      .map((h) => {
        const market = mapAssetClassToLookupMarket(h.assetClass, h.subType);
        const symbol = normalizeMatchSymbol(h.symbol, h.assetClass, h.subType);
        return market && symbol && !isSyntheticNonMarketSymbol(symbol)
          ? { id: h.id, market, symbol, key: `${market}:${symbol}` }
          : null;
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);

    if (targets.length === 0) {
      return;
    }

    const initial: Record<string, number[]> = {};
    const missing: typeof targets = [];

    for (const t of targets) {
      const cached = sparklineCache.get(t.key);
      if (cached) {
        initial[t.id] = cached;
      } else {
        missing.push(t);
      }
    }

    if (Object.keys(initial).length > 0) {
      setSeriesByHoldingId((prev) => ({ ...prev, ...initial }));
    }

    if (missing.length === 0) {
      return;
    }

    const controller = new AbortController();

    Promise.all(
      missing.map(async (t) => {
        try {
          const url = `/api/market-prices/history?symbol=${encodeURIComponent(
            t.symbol,
          )}&market=${encodeURIComponent(t.market)}&timeframe=1H`;
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) return null;
          const json = (await res.json()) as { found?: boolean; points?: OhlcPoint[] };
          if (!json?.found || !Array.isArray(json.points) || json.points.length < 2) {
            return null;
          }
          const closes = json.points
            .map((p) => p.close)
            .filter((n) => typeof n === "number" && Number.isFinite(n) && n > 0);
          if (closes.length >= 2) {
            sparklineCache.set(t.key, closes);
            return { id: t.id, closes };
          }
          return null;
        } catch {
          return null;
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      const patch: Record<string, number[]> = {};
      for (const r of results) {
        if (r) patch[r.id] = r.closes;
      }
      if (Object.keys(patch).length > 0) {
        setSeriesByHoldingId((prev) => ({ ...prev, ...patch }));
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [holdings]);

  return seriesByHoldingId;
}
