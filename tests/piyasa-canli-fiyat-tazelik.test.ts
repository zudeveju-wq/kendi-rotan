import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncMarketPricesFromApi } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import type { SqlExecutor } from "@/core/db";
import { createAssetHolding } from "@/core/finance";
import { fetchDailyChangesBatch } from "@/core/market/dailyChangesService";
import { lookupAndCacheAssetQuote } from "@/core/market/liveQuoteFetcher";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Piyasa canlı fiyat tazeliği ve günlük değişim doğruluğu", () => {
  beforeEach(() => {
    // 07.12.2026 Pazartesi 14:30 İstanbul (11:30Z): test senaryosundaki BIST açık seans ve TEFAS yayın penceresi anı
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T11:30:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Yahoo float gürültüsünde (7.47 vs 7.46999979) bugünün mumunu önceki kapanış sanmaz ve chartPreviousClose kullanmaz", async () => {
    const day1 = Math.floor(new Date("2026-12-04T15:00:00Z").getTime() / 1000);
    const day2 = Math.floor(new Date("2026-12-07T13:00:00Z").getTime() / 1000);
    const mockFetch = vi.fn(async () =>
      jsonResponse({
        chart: {
          result: [
            {
              meta: {
                regularMarketPrice: 7.47,
                previousClose: 7.46999979,
                chartPreviousClose: 6.5,
                regularMarketTime: day2,
                exchangeTimezoneName: "Europe/Istanbul",
                gmtoffset: 10800,
              },
              timestamp: [day1, day2],
              indicators: { quote: [{ close: [7.2, 7.46999979] }] },
            },
          ],
        },
      }),
    ) as unknown as typeof fetch;

    const quotes = await fetchDailyChangesBatch([{ market: "BIST", symbol: "AKBNK.IS" }], mockFetch);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.changePct).toBe("3.7500");
    expect(quotes[0]?.previousClose).toBe("7.2");
  });

  it("Yahoo güncel gün mumu henüz oluşmamışsa son işlem günü kapanışını önceki kapanış olarak kullanır", async () => {
    const day1 = Math.floor(new Date("2026-12-03T14:30:00Z").getTime() / 1000);
    const day2 = Math.floor(new Date("2026-12-04T21:00:00Z").getTime() / 1000);
    const day3 = Math.floor(new Date("2026-12-07T15:00:00Z").getTime() / 1000);
    const mockFetch = vi.fn(async () =>
      jsonResponse({
        chart: {
          result: [
            {
              meta: {
                regularMarketPrice: 105,
                chartPreviousClose: 80,
                regularMarketTime: day3,
                exchangeTimezoneName: "America/New_York",
                gmtoffset: -18000,
              },
              timestamp: [day1, day2],
              indicators: { quote: [{ close: [98, 100] }] },
            },
          ],
        },
      }),
    ) as unknown as typeof fetch;

    const quotes = await fetchDailyChangesBatch([{ market: "US", symbol: "VOO" }], mockFetch);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.changePct).toBe("5.0000");
    expect(quotes[0]?.previousClose).toBe("100");
  });

  it("TEFAS/BEFAS fonfiyat.com.tr toplu yanıtından günlük değişimi çözer, yoksa sahte 0 üretmez", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("fonfiyat.com.tr/v1/funds.json?tip=all")) {
        return jsonResponse({
          funds: [
            { kod: "AFT", fiyat: "0.55", gunluk_getiri: "1.85" },
            { kod: "AEY", fiyat: "1.26", onceki_fiyat: "1.20" },
            { kod: "BOS", fiyat: "2.00" },
          ],
        });
      }
      return new Response("blocked", { status: 403 });
    }) as unknown as typeof fetch;

    const quotes = await fetchDailyChangesBatch(
      [
        { market: "TEFAS", symbol: "AFT" },
        { market: "BEFAS", symbol: "AEY" },
        { market: "TEFAS", symbol: "BOS" },
      ],
      mockFetch,
    );

    const byKey = new Map(quotes.map((q) => [`${q.market}:${q.symbol}`, q.changePct]));
    expect(byKey.get("TEFAS:AFT")).toBe("1.8500");
    expect(byKey.get("BEFAS:AEY")).toBe("5.0000");
    expect(byKey.has("TEFAS:BOS")).toBe(false);
  });

  it("syncMarketPricesFromApi açık seansta >10dk eski BIST ve yayın penceresinde >45dk eski TEFAS için lookup atar", async () => {
    const now = new Date("2026-12-07T11:30:00.000Z"); // Pazartesi 14:30 TRT (BIST acik + TEFAS penceresi)
    const bist: HoldingRecord = createAssetHolding({
      id: "h-bist",
      symbol: "THYAO.IS",
      name: "THY",
      assetClass: "BIST",
      currency: "TRY",
      quantity: "10",
      marketValueTry: "3000.00",
      costTry: "2500.00",
    });
    const fund: HoldingRecord = createAssetHolding({
      id: "h-fund",
      symbol: "AFT",
      name: "Ak Portföy",
      assetClass: "FUND",
      subType: "MENKUL_KIYMET",
      currency: "TRY",
      quantity: "100",
      marketValueTry: "50.00",
      costTry: "40.00",
    });

    const lookupUrls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("symbol=THYAO.IS")) {
        lookupUrls.push(url);
        return jsonResponse({
          found: true,
          source: "live",
          asset: {
            symbol: "THYAO.IS",
            market: "BIST",
            currency: "TRY",
            lastPrice: "320.00",
            priceAsOf: now.toISOString(),
            staleSince: null,
          },
        });
      }
      if (url.includes("symbol=AFT")) {
        lookupUrls.push(url);
        return jsonResponse({
          found: true,
          source: "live",
          asset: {
            symbol: "AFT",
            market: "TEFAS",
            currency: "TRY",
            lastPrice: "0.55",
            priceAsOf: now.toISOString(),
            staleSince: null,
          },
        });
      }
      return jsonResponse({
        fx: { usdTry: "36.00" },
        assets: [
          {
            symbol: "THYAO.IS",
            market: "BIST",
            currency: "TRY",
            lastPrice: "300.00",
            priceAsOf: "2026-12-07T11:15:00.000Z", // 15 dk eski (> 10 dk)
            staleSince: null,
          },
          {
            symbol: "AFT",
            market: "TEFAS",
            currency: "TRY",
            lastPrice: "0.50",
            priceAsOf: "2026-12-07T10:30:00.000Z", // 60 dk eski (> 45 dk)
            staleSince: null,
          },
        ],
      });
    }) as unknown as typeof fetch;

    const synced = await syncMarketPricesFromApi([bist, fund], "36.00", now, { online: true, fetchImpl });
    expect(lookupUrls).toHaveLength(2);
    expect(synced.updatedHoldingsById.get("h-bist")?.marketValueTry).toBe("3200.00");
    expect(synced.updatedHoldingsById.get("h-fund")?.marketValueTry).toBe("55.00");
  });

  it("lookupAndCacheAssetQuote açık seansta >10dk ve TEFAS yayın penceresinde >45dk önbelleği tazeler", async () => {
    const now = new Date("2026-12-07T11:30:00.000Z"); // Pazartesi 14:30 TRT
    const makeExecutor = (priceAsOf: string): SqlExecutor =>
      async <T extends Record<string, unknown>>(sql: string) => {
        if (sql.includes("SELECT")) {
          return {
            rows: [
              {
                symbol: "THYAO.IS",
                market: "BIST",
                currency: "TRY",
                last_price: "300.00",
                price_source: "yahoo",
                is_delayed: true,
                delay_minutes: 15,
                price_as_of: priceAsOf,
                stale_since: null,
              } as unknown as T,
            ],
            rowCount: 1,
          };
        }
        return { rows: [] as T[], rowCount: 1 };
      };

    const liveFetch = vi.fn(async () =>
      jsonResponse({ chart: { result: [{ meta: { regularMarketPrice: "312.00", currency: "TRY" } }] } }),
    ) as unknown as typeof fetch;

    const refreshed = await lookupAndCacheAssetQuote("THYAO.IS", "BIST", {
      executorOverride: makeExecutor("2026-12-07T11:18:00.000Z"), // 12 dk eski
      fetchFn: liveFetch,
      now,
    });
    expect(refreshed.source).toBe("live");
    expect(refreshed.asset?.lastPrice).toBe("312.00000000");
    expect(liveFetch).toHaveBeenCalledTimes(1);
  });
});
