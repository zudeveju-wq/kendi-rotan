"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { quoteFractionDigits, toDecimal } from "@/core/finance";

export type CryptoStreamSymbol = string;
export type CryptoFeedStatus = "connecting" | "live" | "fallback";

export interface CryptoAssetFallback {
  symbol: string;
  label: string;
  cachedPriceUsd: string;
  cachedChange24hPct: string;
}

export const NEON_CRYPTO_FALLBACK_CACHE: Record<string, CryptoAssetFallback> = {
  BTCUSDT: {
    symbol: "BTCUSDT",
    label: "Bitcoin (BTC/USDT)",
    cachedPriceUsd: "96420.00",
    cachedChange24hPct: "1.84",
  },
  ETHUSDT: {
    symbol: "ETHUSDT",
    label: "Ethereum (ETH/USDT)",
    cachedPriceUsd: "3480.50",
    cachedChange24hPct: "1.12",
  },
  SOLUSDT: {
    symbol: "SOLUSDT",
    label: "Solana (SOL/USDT)",
    cachedPriceUsd: "218.40",
    cachedChange24hPct: "-0.65",
  },
};

export function normalizeCryptoStreamPair(raw: string): string {
  const compact = raw.trim().toUpperCase().replace(/[-/\s]/g, "");
  if (!compact) return "BTCUSDT";
  if (compact.endsWith("USDT") || compact.endsWith("TRY") || compact.endsWith("EUR")) {
    return compact;
  }
  if (compact.endsWith("USD") && compact.length > 3) {
    return `${compact.slice(0, -3)}USDT`;
  }
  return `${compact}USDT`;
}

function resolveFallback(sym: string): CryptoAssetFallback {
  const pair = normalizeCryptoStreamPair(sym);
  return (
    NEON_CRYPTO_FALLBACK_CACHE[pair] ?? {
      symbol: pair,
      label: pair,
      cachedPriceUsd: "0.00",
      cachedChange24hPct: "0.00",
    }
  );
}

export interface UseCryptoLiveFeedResult {
  symbol: CryptoStreamSymbol;
  setSymbol: (next: CryptoStreamSymbol) => void;
  label: string;
  priceUsd: string;
  priceTry: string;
  change24hPct: string;
  status: CryptoFeedStatus;
  sourceLabel: string;
  lastUpdatedIso: string | null;
  retryLive: () => void;
}

interface BinanceMiniTickerPayload {
  c?: string;
  o?: string;
}

const CONNECT_TIMEOUT_MS = 4500;

/**
 * Kripto varliklar icin tarayicidan genel Binance WebSocket stream baglantisi kurar.
 * Herhangi bir ...USDT ciftini destekler; hata/zaman asiminda fallback'e duser.
 */
export function useCryptoLiveFeed(
  usdTryRate: string,
  initialSymbol: CryptoStreamSymbol = "BTCUSDT",
  enabled = true,
): UseCryptoLiveFeedResult {
  const [symbol, setSymbolState] = useState<CryptoStreamSymbol>(() =>
    normalizeCryptoStreamPair(initialSymbol),
  );
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    setSymbolState(normalizeCryptoStreamPair(initialSymbol));
  }, [initialSymbol]);

  const fallback = resolveFallback(symbol);
  const [priceUsd, setPriceUsd] = useState<string>(fallback.cachedPriceUsd);
  const [change24hPct, setChange24hPct] = useState<string>(fallback.cachedChange24hPct);
  const [status, setStatus] = useState<CryptoFeedStatus>(enabled ? "connecting" : "fallback");
  const [lastUpdatedIso, setLastUpdatedIso] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const setSymbol = useCallback((next: CryptoStreamSymbol) => {
    setSymbolState(normalizeCryptoStreamPair(next));
  }, []);

  const applyFallback = useCallback((sym: string) => {
    const cached = resolveFallback(sym);
    setPriceUsd(cached.cachedPriceUsd);
    setChange24hPct(cached.cachedChange24hPct);
    setStatus("fallback");
  }, []);

  useEffect(() => {
    const cached = resolveFallback(symbol);
    setPriceUsd(cached.cachedPriceUsd);
    setChange24hPct(cached.cachedChange24hPct);

    if (!enabled) {
      setStatus("fallback");
      return;
    }

    setStatus("connecting");

    if (typeof window === "undefined" || typeof WebSocket === "undefined") {
      applyFallback(symbol);
      return;
    }

    let settled = false;
    let closedByCleanup = false;
    const streamUrl = `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@miniTicker`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(streamUrl);
      wsRef.current = ws;
    } catch {
      applyFallback(symbol);
      return;
    }

    const timer = window.setTimeout(() => {
      if (!settled && !closedByCleanup) {
        applyFallback(symbol);
        try {
          ws.close();
        } catch {
          // Sessizce kapat
        }
      }
    }, CONNECT_TIMEOUT_MS);

    ws.onmessage = (event) => {
      if (closedByCleanup) return;
      try {
        const data = JSON.parse(String(event.data)) as BinanceMiniTickerPayload;
        if (!data.c) return;
        const closeDec = toDecimal(data.c);
        if (!closeDec.isFinite() || closeDec.lte(0)) return;

        settled = true;
        window.clearTimeout(timer);
        const priceScale = quoteFractionDigits(closeDec);
        setPriceUsd(closeDec.toDecimalPlaces(priceScale).toFixed(priceScale));

        if (data.o) {
          const openDec = toDecimal(data.o);
          if (openDec.gt(0)) {
            const pct = closeDec.minus(openDec).div(openDec).mul(100);
            setChange24hPct(pct.toDecimalPlaces(2).toFixed(2));
          }
        }
        setStatus("live");
        setLastUpdatedIso(new Date().toISOString());
      } catch {
        // Gecersiz WebSocket mesaji yoksayilir
      }
    };

    ws.onerror = () => {
      if (!closedByCleanup) {
        window.clearTimeout(timer);
        applyFallback(symbol);
      }
    };

    ws.onclose = () => {
      if (!closedByCleanup && !settled) {
        window.clearTimeout(timer);
        applyFallback(symbol);
      }
    };

    return () => {
      closedByCleanup = true;
      window.clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // Temizlik sirasinda hata yoksayilir
      }
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
    };
  }, [symbol, retryToken, enabled, applyFallback]);

  const retryLive = useCallback(() => {
    setRetryToken((prev) => prev + 1);
  }, []);

  const priceTry = (() => {
    try {
      const usdDec = toDecimal(priceUsd);
      const rateDec = toDecimal(usdTryRate);
      if (rateDec.gt(0)) {
        const tryDec = usdDec.mul(rateDec);
        const tryScale = quoteFractionDigits(tryDec);
        return tryDec.toDecimalPlaces(tryScale).toFixed(tryScale);
      }
    } catch {
      // Varsayilan
    }
    return priceUsd;
  })();

  const sourceLabel =
    status === "live"
      ? "Canlı Akış (Binance WS)"
      : status === "connecting"
        ? "Bağlanıyor..."
        : "Önbellek (Fallback)";

  return {
    symbol,
    setSymbol,
    label: fallback.label,
    priceUsd,
    priceTry,
    change24hPct,
    status,
    sourceLabel,
    lastUpdatedIso,
    retryLive,
  };
}
