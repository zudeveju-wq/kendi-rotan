"use client";

import { useEffect, useState } from "react";
import {
  FALLBACK_TR_CPI_SERIES,
  FALLBACK_US_CPI_SERIES,
  type MacroCpiPayload,
} from "@/core/finance/cpiFallbackSeries";

const CPI_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedPayload: { expiresAt: number; payload: MacroCpiPayload } | null = null;

export function buildDefaultMacroCpiPayload(): MacroCpiPayload {
  return {
    source: "fallback",
    updatedAt: "",
    latestTrPeriodYm: FALLBACK_TR_CPI_SERIES[FALLBACK_TR_CPI_SERIES.length - 1]?.periodYm ?? "2026-11",
    latestUsPeriodYm: FALLBACK_US_CPI_SERIES[FALLBACK_US_CPI_SERIES.length - 1]?.periodYm ?? "2026-11",
    trCpi: [...FALLBACK_TR_CPI_SERIES],
    usCpi: [...FALLBACK_US_CPI_SERIES],
  };
}

export function clearMacroCpiClientCache(): void {
  cachedPayload = null;
}

/**
 * Resmi aylik TR TUFE ve ABD CPI serilerini aninda offline fallback ile sunar,
 * ardindan /api/market-prices/cpi ucundan guncel Neon verisini 5 dk onbellekle ceker.
 */
export function useMacroCpiData(
  override?: MacroCpiPayload | null,
  options?: { enabled?: boolean },
): MacroCpiPayload {
  const enabled = options?.enabled ?? true;
  const [data, setData] = useState<MacroCpiPayload>(
    () => override ?? cachedPayload?.payload ?? buildDefaultMacroCpiPayload(),
  );

  useEffect(() => {
    if (override) {
      setData(override);
      return;
    }
    if (!enabled) {
      return;
    }
    const now = Date.now();
    if (cachedPayload && cachedPayload.expiresAt > now) {
      setData(cachedPayload.payload);
      return;
    }

    const controller = new AbortController();
    fetch("/api/market-prices/cpi", { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<MacroCpiPayload>) : null))
      .then((json) => {
        if (controller.signal.aborted || !json) return;
        if (Array.isArray(json.trCpi) && json.trCpi.length > 0 && Array.isArray(json.usCpi) && json.usCpi.length > 0) {
          cachedPayload = { expiresAt: Date.now() + CPI_CACHE_TTL_MS, payload: json };
          setData(json);
        }
      })
      .catch(() => {
        // Offline / ag hatasinda gomulu fallback serisi sessizce korunur.
      });

    return () => controller.abort();
  }, [enabled, override]);

  return override ?? data;
}
