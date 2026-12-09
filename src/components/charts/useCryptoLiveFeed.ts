"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { quoteFractionDigits, toDecimal } from "@/core/finance";

export type CryptoStreamSymbol = string;
export type CryptoFeedStatus = "connecting" | "live" | "fallback";

/** Kullanıcı rozeti: borsa, sağlayıcı ve protokol adı içermez. */
export function cryptoFeedStatusLabel(status: CryptoFeedStatus): string {
  if (status === "live") return "Canlı";
  if (status === "connecting") return "Bağlanıyor";
  return "Önbellek";
}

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

interface BinanceTickerPayload {
  c?: string;
  o?: string;
  P?: string;
}

/** Binance 24hr ticker `P`, yoksa 24s açılış (`o`) ile kapanış (`c`). Aralık mumlarından okunmaz. */
export function tickerChangePct(data: BinanceTickerPayload): string | null {
  const rawP = data.P === undefined || data.P === null ? "" : String(data.P).trim();
  if (rawP !== "") {
    try {
      const pct = toDecimal(rawP);
      if (pct.isFinite()) {
        return pct.toDecimalPlaces(2).toFixed(2);
      }
    } catch {
      // `P` yoksa 24s referans kapanışına düş
    }
  }
  if (!data.c || !data.o) {
    return null;
  }
  try {
    const closeDec = toDecimal(data.c);
    const openDec = toDecimal(data.o);
    if (closeDec.gt(0) && openDec.gt(0)) {
      return closeDec.minus(openDec).div(openDec).mul(100).toDecimalPlaces(2).toFixed(2);
    }
  } catch {
    return null;
  }
  return null;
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
  const timerRef = useRef<number | null>(null);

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

    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const closeSocket = () => {
      clearTimer();
      const activeWs = wsRef.current;
      wsRef.current = null;
      if (activeWs) {
        try {
          activeWs.close();
        } catch {
          // Temizlik sirasinda hata yoksayilir
        }
      }
    };

    if (!enabled) {
      closeSocket();
      setStatus("fallback");
      return;
    }

    if (typeof window === "undefined" || typeof WebSocket === "undefined") {
      applyFallback(symbol);
      return;
    }

    let disposed = false;
    let socketSeq = 0;

    const isForegroundOnline = () => {
      const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
      const online = typeof navigator === "undefined" || navigator.onLine !== false;
      return visible && online;
    };

    const openSocket = () => {
      if (disposed || wsRef.current || !isForegroundOnline()) {
        if (!isForegroundOnline()) {
          setStatus("fallback");
        }
        return;
      }

      const currentSeq = ++socketSeq;
      let settled = false;
      setStatus("connecting");
      const streamUrl = `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@ticker`;

      let ws: WebSocket;
      try {
        ws = new WebSocket(streamUrl);
        wsRef.current = ws;
      } catch {
        applyFallback(symbol);
        return;
      }

      clearTimer();
      timerRef.current = window.setTimeout(() => {
        if (!settled && !disposed && socketSeq === currentSeq) {
          applyFallback(symbol);
          closeSocket();
        }
      }, CONNECT_TIMEOUT_MS);

      ws.onmessage = (event) => {
        if (disposed || socketSeq !== currentSeq) return;
        try {
          const data = JSON.parse(String(event.data)) as BinanceTickerPayload;
          if (!data.c) return;
          const closeDec = toDecimal(data.c);
          if (!closeDec.isFinite() || closeDec.lte(0)) return;

          settled = true;
          clearTimer();
          const priceScale = quoteFractionDigits(closeDec);
          setPriceUsd(closeDec.toDecimalPlaces(priceScale).toFixed(priceScale));

          const pct = tickerChangePct(data);
          if (pct !== null) {
            setChange24hPct(pct);
          }
          setStatus("live");
          setLastUpdatedIso(new Date().toISOString());
        } catch {
          // Gecersiz WebSocket mesaji yoksayilir
        }
      };

      ws.onerror = () => {
        if (!disposed && socketSeq === currentSeq) {
          closeSocket();
          applyFallback(symbol);
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (!disposed && socketSeq === currentSeq && !settled) {
          clearTimer();
          applyFallback(symbol);
        }
      };
    };

    const handleBackground = () => {
      socketSeq += 1;
      closeSocket();
      setStatus("fallback");
    };

    const handleVisibilityOrOnline = () => {
      if (!isForegroundOnline()) {
        handleBackground();
        return;
      }
      openSocket();
    };

    openSocket();

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityOrOnline);
    }
    window.addEventListener("pagehide", handleBackground);
    window.addEventListener("offline", handleBackground);
    window.addEventListener("online", handleVisibilityOrOnline);

    return () => {
      disposed = true;
      socketSeq += 1;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityOrOnline);
      }
      window.removeEventListener("pagehide", handleBackground);
      window.removeEventListener("offline", handleBackground);
      window.removeEventListener("online", handleVisibilityOrOnline);
      closeSocket();
    };
  }, [symbol, retryToken, enabled, applyFallback]);
  // Zaman aralığı bu etki alanına girmez; 1G/1H/1A/1Y/TÜMÜ soketi kapatmaz.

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

  const sourceLabel = cryptoFeedStatusLabel(status);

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
