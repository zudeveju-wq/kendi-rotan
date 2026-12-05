import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lookupHistoricalUsdTryRate } from "@/core/market/historicalFxService";
import { lookupAndCacheAssetQuote, normalizeLookupInput } from "@/core/market/liveQuoteFetcher";
import { resolvePortfolioBadge } from "@/core/market/marketStatusBadge";
import { isListedSessionOpen, isUsCashSessionOpen } from "@/core/market/sessionCalendar";
import { searchSymbolDirectory } from "@/core/market/symbolDirectory";
import { syncMarketPricesFromApi } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { SqlExecutor, SqlParam } from "@/core/db";

const SUNDAY_NIGHT = new Date("2026-12-06T18:00:00.000Z");

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function yahoo(price: unknown, currency: string): Response {
  return jsonResponse({ chart: { result: [{ meta: { regularMarketPrice: price, currency } }] } });
}

function holding(
  partial: Pick<HoldingRecord, "id" | "symbol" | "assetClass" | "currency" | "quantity" | "marketValueTry" | "costTry">,
): HoldingRecord {
  return { name: partial.symbol, ...partial };
}

const btc = holding({
  id: "btc",
  symbol: "BTC",
  assetClass: "CRYPTO",
  currency: "USD",
  quantity: "1",
  marketValueTry: "1000.00",
  costTry: "800.00",
});
const voo = holding({
  id: "voo",
  symbol: "VOO",
  assetClass: "US_EQUITY",
  currency: "USD",
  quantity: "2",
  marketValueTry: "600000.00",
  costTry: "510000.00",
});
const thyao = holding({
  id: "bist",
  symbol: "THYAO.IS",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "10",
  marketValueTry: "320000.00",
  costTry: "250000.00",
});

describe("faz16h dunya piyasasi ve rozet", () => {
  it("VOO ve VWCE.DE aramada cozulur", async () => {
    const fetchFn = (async () => jsonResponse([])) as typeof fetch;
    const vooHits = await searchSymbolDirectory("VOO", { fetchFn, executorOverride: null });
    const worldHits = await searchSymbolDirectory("VWCE.DE", { fetchFn, executorOverride: null });
    expect(vooHits.some((item) => item.symbol === "VOO" && item.market === "US" && item.currency === "USD")).toBe(true);
    expect(worldHits.some((item) => item.symbol === "VWCE.DE" && item.currency === "EUR")).toBe(true);
    expect(normalizeLookupInput("vwce.de", "us")).toEqual({ symbol: "VWCE.DE", market: "US" });
    expect(normalizeLookupInput("^ixic", "US")?.symbol).toBe("^IXIC");
  });

  it("onbellekte olmayan VOO ve VWCE.DE Yahoo'dan yazilir; 0 ve asiri sapma reddedilir", async () => {
    const calls: string[] = [];
    const sql: string[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("VWCE.DE")) return yahoo(123.45, "EUR");
      if (url.includes("VOO")) return yahoo(0, "USD");
      return jsonResponse({});
    }) as typeof fetch;
    const executor = (async (query: string, params: ReadonlyArray<SqlParam> = []) => {
      sql.push(query);
      const text = String(params[0] ?? "");
      if (query.startsWith("SELECT") && text === "VOO") {
        return {
          rows: [{
            symbol: "VOO",
            market: "US",
            currency: "USD",
            last_price: "520.00000000",
            price_source: "yahoo",
            price_as_of: "2026-12-01T00:00:00.000Z",
            stale_since: null,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }) as SqlExecutor;

    const created = await lookupAndCacheAssetQuote("VWCE.DE", "US", {
      executorOverride: executor,
      fetchFn,
      now: SUNDAY_NIGHT,
    });
    expect(created.source).toBe("live");
    expect(created.asset?.lastPrice).toBe("123.45000000");
    expect(created.asset?.currency).toBe("EUR");
    expect(calls.some((url) => url.includes(encodeURIComponent("VWCE.DE")))).toBe(true);
    expect(sql.some((query) => /INSERT INTO assets/i.test(query) && /stale_since/i.test(query))).toBe(true);

    sql.length = 0;
    const rejected = await lookupAndCacheAssetQuote("VOO", "US", {
      executorOverride: executor,
      fetchFn,
      now: SUNDAY_NIGHT,
    });
    expect(rejected.asset?.lastPrice).toBe("520.00000000");
    expect(sql.some((query) => /last_price\s*=/i.test(query))).toBe(false);
    expect(sql.some((query) => /COALESCE\s*\(\s*stale_since/i.test(query))).toBe(true);

    const extremeFetch = (async () => yahoo(9000, "USD")) as typeof fetch;
    const extremeSql: Array<{ query: string; params: ReadonlyArray<SqlParam> }> = [];
    const extremeExec = (async (query: string, params: ReadonlyArray<SqlParam> = []) => {
      extremeSql.push({ query, params });
      if (query.startsWith("SELECT")) {
        return {
          rows: [{
            symbol: "VOO",
            market: "US",
            currency: "USD",
            last_price: "100.00000000",
            price_source: "yahoo",
            price_as_of: "2026-12-01T00:00:00.000Z",
            stale_since: null,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    }) as SqlExecutor;
    const extreme = await lookupAndCacheAssetQuote("VOO", "US", {
      executorOverride: extremeExec,
      fetchFn: extremeFetch,
      now: SUNDAY_NIGHT,
    });
    expect(extreme.asset?.lastPrice).toBe("100.00000000");
    expect(extremeSql.some((call) => call.params.includes("extreme_deviation"))).toBe(true);
  });

  it("pazar gecesi kripto acikken rozet Canli kalir ve maliyet muhuru sifirlanmaz", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("binance")) {
        return jsonResponse([
          { symbol: "BTCUSDT", price: "64000" },
          { symbol: "USDTTRY", price: "36" },
        ]);
      }
      if (url.includes("symbol=")) return jsonResponse({ found: false }, 404);
      return jsonResponse({
        fx: { usdTry: "36.00", eurTry: "39.00" },
        assets: [{ symbol: "VOO", market: "US", currency: "USD", lastPrice: "0" }],
      });
    }) as typeof fetch;

    const synced = await syncMarketPricesFromApi([btc, voo, thyao], "36.00", SUNDAY_NIGHT, {
      online: true,
      fetchImpl,
    });
    expect(synced.statusMessage.startsWith("Canlı")).toBe(true);
    expect(synced.updatedHoldingsById.get("voo")?.marketValueTry).toBe("600000.00");
    expect(synced.updatedHoldingsById.get("voo")?.costTry).toBe("510000.00");
    expect(synced.updatedHoldingsById.get("bist")?.costTry).toBe("250000.00");
    expect(synced.updatedHoldingsById.get("btc")?.costTry).toBe("800.00");
    expect(Number(synced.updatedHoldingsById.get("btc")?.marketValueTry)).toBeGreaterThan(0);
  });

  it("yalnizca kapali piyasa varken Piyasa Kapali doner", async () => {
    const fetchImpl = (async () => jsonResponse({
      fx: { usdTry: "36.00" },
      assets: [],
    })) as typeof fetch;
    const badge = resolvePortfolioBadge([voo, thyao], SUNDAY_NIGHT, {
      online: true,
      networkError: false,
      liveFeedActive: false,
    });
    expect(badge.statusMessage.startsWith("Piyasa Kapalı")).toBe(true);
    const synced = await syncMarketPricesFromApi([voo, thyao], "36.00", SUNDAY_NIGHT, {
      online: true,
      fetchImpl,
    });
    expect(synced.statusMessage.startsWith("Piyasa Kapalı") || synced.statusMessage.startsWith("Önbellek")).toBe(true);
    expect(synced.updatedHoldingsById.get("voo")?.marketValueTry).toBe("600000.00");
    expect(synced.updatedHoldingsById.get("voo")?.costTry).toBe("510000.00");
  });

  it("gercek ag kesintisinde Cevrimdisi doner ve fiyati sifirlamaz", async () => {
    const offline = resolvePortfolioBadge([voo], SUNDAY_NIGHT, {
      online: false,
      networkError: false,
      liveFeedActive: false,
    });
    expect(offline.statusMessage.startsWith("Çevrimdışı")).toBe(true);
    const kept = await syncMarketPricesFromApi([voo], "36.00", SUNDAY_NIGHT, { online: false });
    expect(kept.statusMessage.startsWith("Çevrimdışı")).toBe(true);
    expect(kept.updatedHoldingsById.get("voo")?.marketValueTry).toBe("600000.00");
    expect(kept.updatedCount).toBe(0);

    const thrown = await syncMarketPricesFromApi(
      [voo],
      "36.00",
      SUNDAY_NIGHT,
      { online: true, fetchImpl: (async () => { throw new Error("network"); }) as typeof fetch },
    );
    expect(thrown.statusMessage.startsWith("Çevrimdışı")).toBe(true);
    expect(thrown.updatedHoldingsById.get("voo")?.costTry).toBe("510000.00");
  });

  it("ABD seansi yaz/kis saatinde ve Avrupa sembolu yerel saatte acilir", () => {
    expect(isUsCashSessionOpen(new Date("2026-12-07T14:30:00.000Z"))).toBe(true);
    expect(isUsCashSessionOpen(new Date("2026-12-07T14:29:00.000Z"))).toBe(false);
    expect(isUsCashSessionOpen(new Date("2026-07-06T13:30:00.000Z"))).toBe(true);
    expect(isUsCashSessionOpen(new Date("2026-07-06T13:29:00.000Z"))).toBe(false);
    expect(isListedSessionOpen("VWCE.DE", new Date("2026-12-07T08:00:00.000Z"))).toBe(true);
    expect(isListedSessionOpen("VWCE.DE", SUNDAY_NIGHT)).toBe(false);
    expect(isListedSessionOpen("VOO", SUNDAY_NIGHT)).toBe(false);
    expect(isListedSessionOpen("7203.T", new Date("2026-12-07T00:00:00.000Z"))).toBe(true);
  });

  it("hafta sonu tarihsel USD/TRY muhuru sifir veya bos donmez", async () => {
    const executor = (async () => ({
      rows: [{ rate: "36.500000", rate_date: "2026-12-04" }],
      rowCount: 1,
    })) as SqlExecutor;
    const fx = await lookupHistoricalUsdTryRate("2026-12-05", { executor, todayIso: "2026-12-06" });
    expect(fx.found).toBe(true);
    expect(fx.usdTry).toBe("36.500000");
    expect(fx.rateDate).toBe("2026-12-04");
  });

  it("market-prices ucu sembol sorgu parametresiyle cache-on-demand cagirir", () => {
    const route = fs.readFileSync(path.join(process.cwd(), "src/app/api/market-prices/route.ts"), "utf8");
    expect(route).toContain("searchParams.get(\"symbol\")");
    expect(route).toContain("lookupAndCacheAssetQuote");
    const csp = fs.readFileSync(path.join(process.cwd(), "src/core/security/csp.ts"), "utf8");
    expect(csp).toContain("wss://stream.binance.com:9443");
    expect(csp).toContain("https://data-api.binance.vision");
  });
});
