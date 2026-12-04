"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toDecimal } from "@/core/finance";

export type CryptoStreamSymbol = "BTCUSDT" | "ETHUSDT" | "SOLUSDT";
export type CryptoFeedStatus = "connecting" | "live" | "fallback";

export interface CryptoAssetFallback {
  symbol: CryptoStreamSymbol;
  label: string;
  cachedPriceUsd: string;
  cachedChange24hPct: string;
}

export const NEON_CRYPTO_FALLBACK_CACHE: Record<CryptoStreamSymbol, CryptoAssetFallback> = {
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
  c?: string; // Last price
  o?: string; // Open price (24h)
}

const CONNECT_TIMEOUT_MS = 4500;

/**
 * Kripto varliklar icin tarayicidan genel Binance WebSocket stream baglantisi kurar.
 * Baglanti kopar, zaman asimina ugrar veya hata verirse otomatik olarak Neon onbellek
 * fiyatina (graceful fallback) duser.
 */
export function useCryptoLiveFeed(
  usdTryRate: string,
  initialSymbol: CryptoStreamSymbol = "BTCUSDT",
): UseCryptoLiveFeedResult {
  const [symbol, setSymbol] = useState<CryptoStreamSymbol>(initialSymbol);
  const [retryToken, setRetryToken] = useState(0);
  const fallback = NEON_CRYPTO_FALLBACK_CACHE[symbol];

  const [priceUsd, setPriceUsd] = useState<string>(fallback.cachedPriceUsd);
  const [change24hPct, setChange24hPct] = useState<string>(fallback.cachedChange24hPct);
  const [status, setStatus] = useState<CryptoFeedStatus>("connecting");
  const [lastUpdatedIso, setLastUpdatedIso] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const applyFallback = useCallback((sym: CryptoStreamSymbol) => {
    const cached = NEON_CRYPTO_FALLBACK_CACHE[sym];
    setPriceUsd(cached.cachedPriceUsd);
    setChange24hPct(cached.cachedChange24hPct);
    setStatus("fallback");
  }, []);

  useEffect(() => {
    const cached = NEON_CRYPTO_FALLBACK_CACHE[symbol];
    setPriceUsd(cached.cachedPriceUsd);
    setChange24hPct(cached.cachedChange24hPct);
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
      if (closedByCleanup) {
        return;
      }
      try {
        const data = JSON.parse(String(event.data)) as BinanceMiniTickerPayload;
        if (!data.c) {
          return;
        }
        const closeDec = toDecimal(data.c);
        if (!closeDec.isFinite() || closeDec.lte(0)) {
          return;
        }

        settled = true;
        window.clearTimeout(timer);
        setPriceUsd(closeDec.toDecimalPlaces(2).toFixed(2));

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
  }, [symbol, retryToken, applyFallback]);

  const retryLive = useCallback(() => {
    setRetryToken((prev) => prev + 1);
  }, []);

  const priceTry = (() => {
    try {
      const usdDec = toDecimal(priceUsd);
      const rateDec = toDecimal(usdTryRate);
      if (rateDec.gt(0)) {
        return usdDec.mul(rateDec).toDecimalPlaces(2).toFixed(2);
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
        : "Neon Önbellek (Fallback)";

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
