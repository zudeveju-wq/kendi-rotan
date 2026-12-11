"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import Decimal from "decimal.js";

export interface BesFundPriceRow {
  key: string;
  symbol: string;
  unitPrice: string;
}

import { isSyntheticNonMarketSymbol } from "@/core/finance";

export interface CachedQuote {
  symbol?: string;
  market?: string;
  lastPrice?: unknown;
}

export function quoteUnitPrice(raw: unknown): string | null {
  const text = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : raw;
  if (typeof text !== "string") {
    return null;
  }
  const normalized = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }
  try {
    const dec = new Decimal(normalized);
    if (!dec.isFinite() || dec.lte(0)) {
      return null;
    }
    return dec.toFixed();
  } catch {
    return null;
  }
}

function marketRank(market?: string): number {
  if (market === "BEFAS") return 0;
  if (market === "TEFAS") return 1;
  return 2;
}

export function priceFromQuoteCache(symbol: string, cache: readonly CachedQuote[]): string | null {
  const code = symbol.trim().toUpperCase();
  const hits = cache
    .filter((item) => (item.symbol ?? "").trim().toUpperCase() === code)
    .sort((a, b) => marketRank(a.market) - marketRank(b.market));
  for (const hit of hits) {
    const price = quoteUnitPrice(hit.lastPrice);
    if (price) return price;
  }
  return null;
}

export async function loadMarketPriceCache(fetchImpl: typeof fetch = fetch): Promise<CachedQuote[]> {
  try {
    const res = await fetchImpl("/api/market-prices", { cache: "no-store" });
    if (!res.ok) return [];
    const body = (await res.json()) as { assets?: CachedQuote[] };
    return Array.isArray(body.assets) ? body.assets : [];
  } catch {
    return [];
  }
}

/** Yerel fiyat önbelleği, yoksa BEFAS ardından TEFAS lookup. Bulunamazsa null. */
export async function resolveBefasUnitPrice(
  symbol: string,
  options?: { cache?: readonly CachedQuote[]; fetchImpl?: typeof fetch },
): Promise<string | null> {
  const code = symbol.trim().toUpperCase();
  if (isSyntheticNonMarketSymbol(code) || !/^[A-Z0-9][A-Z0-9.-]{1,14}$/.test(code)) {
    return null;
  }
  const cached = priceFromQuoteCache(code, options?.cache ?? []);
  if (cached) return cached;
  const fetchImpl = options?.fetchImpl ?? fetch;
  for (const market of ["BEFAS", "TEFAS"] as const) {
    try {
      const res = await fetchImpl(
        `/api/market-prices/lookup?symbol=${encodeURIComponent(code)}&market=${market}`,
        { cache: "no-store" },
      );
      if (!res.ok) continue;
      const body = (await res.json()) as { found?: boolean; asset?: { lastPrice?: unknown } };
      const price = quoteUnitPrice(body.asset?.lastPrice);
      if (body.found !== false && price) return price;
    } catch {
      // Siradaki piyasa denenir
    }
  }
  return null;
}

export function useBesFundPriceAutofill<T extends BesFundPriceRow>(args: {
  funds: readonly T[];
  setFunds: Dispatch<SetStateAction<T[]>>;
  includeState?: boolean;
  stateSymbol?: string;
  statePrice?: string;
  setStatePrice?: Dispatch<SetStateAction<string>>;
}): void {
  const cacheRef = useRef<CachedQuote[]>([]);
  const [cacheTick, setCacheTick] = useState(0);
  const {
    funds,
    setFunds,
    includeState = false,
    stateSymbol = "",
    statePrice = "",
    setStatePrice,
  } = args;

  useEffect(() => {
    let active = true;
    void loadMarketPriceCache().then((rows) => {
      if (!active) return;
      cacheRef.current = rows;
      setCacheTick((tick) => tick + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  const missingKey = funds
    .filter((row) => row.symbol.trim().length >= 3 && !row.unitPrice.trim())
    .map((row) => `${row.key}:${row.symbol.trim().toUpperCase()}`)
    .join("|");
  const stateKey =
    includeState && stateSymbol.trim().length >= 3 && !statePrice.trim()
      ? stateSymbol.trim().toUpperCase()
      : "";

  useEffect(() => {
    if (!missingKey && !stateKey) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const found = new Map<string, string>();
        const symbols = [
          ...missingKey.split("|").filter(Boolean).map((part) => part.split(":")[1] ?? ""),
          ...(stateKey ? [stateKey] : []),
        ];
        for (const symbol of symbols) {
          if (!symbol || found.has(symbol)) continue;
          const price = await resolveBefasUnitPrice(symbol, { cache: cacheRef.current });
          if (price) found.set(symbol, price);
        }
        if (cancelled || found.size === 0) return;
        setFunds((prev) => {
          let changed = false;
          const next = prev.map((row) => {
            if (row.unitPrice.trim()) return row;
            const price = found.get(row.symbol.trim().toUpperCase());
            if (!price) return row;
            changed = true;
            return { ...row, unitPrice: price };
          });
          return changed ? next : prev;
        });
        if (stateKey && setStatePrice) {
          const price = found.get(stateKey);
          if (price) setStatePrice((prev) => (prev.trim() ? prev : price));
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cacheTick, missingKey, setFunds, setStatePrice, stateKey]);
}
