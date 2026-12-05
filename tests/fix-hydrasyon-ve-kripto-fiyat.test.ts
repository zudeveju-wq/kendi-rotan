import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import type { SqlExecutor } from "@/core/db";
import { lookupAndCacheAssetQuote } from "@/core/market/liveQuoteFetcher";
import { buildMarketPricesPayload } from "@/core/market/marketCacheService";
import { fetchCryptoQuote } from "@/core/market/providerQuotes";

describe("Acil Duzeltme - Pre-Hydration Iskeleti ve Kripto Fiyat Korumasi", () => {
  it("fetchCryptoQuote ARBUSDT icin once binance.vision dener, OKX ve ARB11841-USD yedeklerini kullanir, asla ARB-USD sorgulamaz", async () => {
    const visionCalls: string[] = [];
    const visionFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      visionCalls.push(url);
      return new Response(JSON.stringify({ symbol: "ARBUSDT", price: "0.8425" }), { status: 200 });
    });

    const visionQuote = await fetchCryptoQuote("ARBUSDT", visionFetch as unknown as typeof fetch);
    expect(visionCalls).toEqual([
      "https://data-api.binance.vision/api/v3/ticker/price?symbol=ARBUSDT",
    ]);
    expect(visionQuote).toEqual({
      price: "0.84250000",
      currency: "USD",
      priceSource: "binance",
    });

    const okxCalls: string[] = [];
    const okxFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      okxCalls.push(url);
      if (url.includes("binance")) {
        return new Response("Blocked", { status: 451 });
      }
      if (url.includes("okx.com")) {
        return new Response(JSON.stringify({ data: [{ last: "0.8512" }] }), { status: 200 });
      }
      return new Response("Unexpected", { status: 500 });
    });

    const okxQuote = await fetchCryptoQuote("ARBUSDT", okxFetch as unknown as typeof fetch);
    expect(okxCalls[0]).toContain("data-api.binance.vision");
    expect(okxCalls[1]).toContain("api.binance.com");
    expect(okxCalls[2]).toContain("okx.com/api/v5/market/ticker?instId=ARB-USDT");
    expect(okxQuote?.price).toBe("0.85120000");

    const yahooCalls: string[] = [];
    const yahooFallbackFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      yahooCalls.push(url);
      if (url.includes("binance") || url.includes("okx.com")) {
        return new Response("Unavailable", { status: 503 });
      }
      return new Response(
        JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 0.86, currency: "USD" } }] } }),
        { status: 200 },
      );
    });

    const yahooQuote = await fetchCryptoQuote("ARBUSDT", yahooFallbackFetch as unknown as typeof fetch);
    expect(yahooCalls.some((u) => u.includes("finance.yahoo.com") && u.includes("/ARB11841-USD?"))).toBe(true);
    expect(yahooCalls.some((u) => u.includes("finance.yahoo.com") && u.includes("/ARB-USD?"))).toBe(false);
    expect(yahooQuote).toEqual({
      price: "0.86000000",
      currency: "USD",
      priceSource: "yahoo",
    });

    const unknownCalls: string[] = [];
    const unknownFetch = vi.fn(async (input: RequestInfo | URL) => {
      unknownCalls.push(String(input));
      return new Response("Unavailable", { status: 503 });
    });
    const unknownQuote = await fetchCryptoQuote("EIGENUSDT", unknownFetch as unknown as typeof fetch);
    expect(unknownQuote).toBeNull();
    expect(unknownCalls.some((u) => u.includes("finance.yahoo.com"))).toBe(false);
  });

  it("lookupAndCacheAssetQuote Neon'daki zehirli CRYPTO+yahoo (0.000629) kaydini taze saymaz ve canli binance.vision ile uzerine yazar", async () => {
    const now = new Date("2026-12-05T09:05:00.000Z");
    const writes: Array<{ sql: string; params?: readonly unknown[] }> = [];

    const fakeExecutor: SqlExecutor = async <T extends Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ) => {
      if (sql.includes("SELECT")) {
        return {
          rows: [
            {
              symbol: "ARBUSDT",
              market: "CRYPTO",
              currency: "USD",
              last_price: "0.00062900",
              price_source: "yahoo",
              is_delayed: false,
              delay_minutes: 0,
              price_as_of: "2026-12-05T09:00:00.000Z",
              stale_since: null,
            } as unknown as T,
          ],
          rowCount: 1,
        };
      }
      writes.push({ sql, params });
      return { rows: [] as T[], rowCount: 1 };
    };

    const liveFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toContain("data-api.binance.vision");
      return new Response(JSON.stringify({ symbol: "ARBUSDT", price: "0.8350" }), { status: 200 });
    });

    const result = await lookupAndCacheAssetQuote("ARBUSDT", "CRYPTO", {
      executorOverride: fakeExecutor,
      fetchFn: liveFetch as unknown as typeof fetch,
      now,
    });

    expect(result.found).toBe(true);
    expect(result.source).toBe("live");
    expect(result.asset?.lastPrice).toBe("0.83500000");
    expect(result.asset?.priceSource).toBe("binance");
    expect(liveFetch).toHaveBeenCalledTimes(1);
    expect(writes.some((w) => w.sql.includes("INSERT INTO assets"))).toBe(true);
  });

  it("buildMarketPricesPayload zehirli CRYPTO+yahoo kaydini katalogdan cikarir, saglam kayitlari korur", async () => {
    const fakeExecutor: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      if (sql.includes("FROM assets")) {
        return {
          rows: [
            {
              symbol: "ARBUSDT",
              market: "CRYPTO",
              currency: "USD",
              last_price: "0.00062900",
              price_source: "yahoo",
              is_delayed: false,
              delay_minutes: 0,
              price_as_of: "2026-12-05T09:00:00.000Z",
              stale_since: null,
            } as unknown as T,
            {
              symbol: "BTCUSDT",
              market: "CRYPTO",
              currency: "USD",
              last_price: "96500.00000000",
              price_source: "binance",
              is_delayed: false,
              delay_minutes: 0,
              price_as_of: "2026-12-05T09:00:00.000Z",
              stale_since: null,
            } as unknown as T,
            {
              symbol: "THYAO.IS",
              market: "BIST",
              currency: "TRY",
              last_price: "320.00000000",
              price_source: "yahoo",
              is_delayed: true,
              delay_minutes: 15,
              price_as_of: "2026-12-05T09:00:00.000Z",
              stale_since: null,
            } as unknown as T,
          ],
          rowCount: 3,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    };

    const { ok, payload } = await buildMarketPricesPayload(fakeExecutor);
    expect(ok).toBe(true);
    expect(payload.assets.map((a) => `${a.market}:${a.symbol}`)).toEqual([
      "CRYPTO:BTCUSDT",
      "BIST:THYAO.IS",
    ]);
  });

  it("Faz3Dashboard SSR ciktisinda (hydrated=false) 1.250.000,00 demo tutari sizmaz ve iskelet gorunur", () => {
    const html = renderToStaticMarkup(React.createElement(Faz3Dashboard));
    expect(html).toContain('data-testid="dashboard-hydrating-skeleton"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Kendi Rotan");
    expect(html).not.toContain("1.250.000,00");
  });
});
