import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getMarketPrices } from "@/app/api/market-prices/route";
import { GET as getLookupPrice } from "@/app/api/market-prices/lookup/route";
import type { SqlExecutor } from "@/core/db";
import {
  applyMarketPricesToHoldings,
  mapAssetClassToLookupMarket,
  normalizeMatchSymbol,
  type ValuationHoldingLike,
} from "@/core/finance";
import { lookupAndCacheAssetQuote } from "@/core/market/liveQuoteFetcher";
import { buildMarketPricesPayload } from "@/core/market/marketCacheService";

describe("FAZ 11B - Canli Fiyat Motoru ve Portfoy Degerleme", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDbUrl;
    }
    vi.restoreAllMocks();
  });

  it("GET /api/market-prices DB yapilandirilmadiginda guvenli bos yanit doner", async () => {
    delete process.env.DATABASE_URL;
    const response = await getMarketPrices(new Request("http://localhost/api/market-prices"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      configured: boolean;
      fx: { usdTry: string | null; eurTry: string | null; asOf: string | null };
      assets: unknown[];
    };
    expect(body.configured).toBe(false);
    expect(body.fx).toEqual({ usdTry: null, eurTry: null, asOf: null });
    expect(body.assets).toEqual([]);
  });

  it("buildMarketPricesPayload DB verisini dondurur ve gizli bilgi sizdirmaz", async () => {
    const fakeExecutor: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      if (sql.includes("FROM assets")) {
        return {
          rows: [
            {
              symbol: "THYAO.IS",
              market: "BIST",
              currency: "TRY",
              last_price: "325.40000000",
              price_source: "yahoo",
              is_delayed: true,
              delay_minutes: 15,
              price_as_of: "2026-12-04T12:00:00.000Z",
              stale_since: null,
            } as unknown as T,
          ],
          rowCount: 1,
        };
      }
      return {
        rows: [
          {
            base_currency: "USD",
            rate: "36.500000",
            rate_date: "2026-12-04",
            updated_at: "2026-12-04T12:30:00.000Z",
          } as unknown as T,
        ],
        rowCount: 1,
      };
    };

    const { ok, payload } = await buildMarketPricesPayload(fakeExecutor);
    expect(ok).toBe(true);
    expect(payload.configured).toBe(true);
    expect(payload.fx.usdTry).toBe("36.500000");
    expect(payload.assets).toHaveLength(1);
    expect(payload.assets[0]?.symbol).toBe("THYAO.IS");
    expect(JSON.stringify(payload)).not.toContain("DATABASE_URL");
    expect(JSON.stringify(payload)).not.toContain("postgres");
  });

  it("GET /api/market-prices/lookup gecersiz sembol veya market icin 400 doner", async () => {
    const badSymbol = await getLookupPrice(
      new Request("http://localhost/api/market-prices/lookup?symbol=DROP%20TABLE&market=BIST"),
    );
    expect(badSymbol.status).toBe(400);

    const badMarket = await getLookupPrice(
      new Request("http://localhost/api/market-prices/lookup?symbol=THYAO&market=INVALID"),
    );
    expect(badMarket.status).toBe(400);
  });

  it("lookupAndCacheAssetQuote taze onbellekte harici istek atmadan doner", async () => {
    const now = new Date("2026-12-04T12:10:00.000Z");
    const fetchSpy = vi.fn();
    const fakeExecutor: SqlExecutor = async <T extends Record<string, unknown>>() => ({
      rows: [
        {
          symbol: "MOGAN.IS",
          market: "BIST",
          currency: "TRY",
          last_price: "10.25000000",
          price_source: "yahoo",
          is_delayed: true,
          delay_minutes: 15,
          price_as_of: "2026-12-04T12:00:00.000Z",
          stale_since: null,
        } as unknown as T,
      ],
      rowCount: 1,
    });

    const res = await lookupAndCacheAssetQuote("MOGAN.IS", "BIST", {
      executorOverride: fakeExecutor,
      fetchFn: fetchSpy as unknown as typeof fetch,
      now,
    });

    expect(res.found).toBe(true);
    expect(res.source).toBe("cache");
    expect(res.asset?.lastPrice).toBe("10.25000000");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("lookupAndCacheAssetQuote yeni sembolu canli cekip DB'ye yazar, uydurma sembolu DB'ye yazmaz", async () => {
    const executedSql: string[] = [];
    const fakeExecutor: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      executedSql.push(sql);
      return { rows: [] as T[], rowCount: 0 };
    };

    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 14.85, currency: "TRY" } }] } }),
        { status: 200 },
      ),
    );

    const liveRes = await lookupAndCacheAssetQuote("MOGAN.IS", "BIST", {
      executorOverride: fakeExecutor,
      fetchFn: okFetch as unknown as typeof fetch,
      now: new Date("2026-12-04T12:00:00.000Z"),
    });
    expect(liveRes.found).toBe(true);
    expect(liveRes.source).toBe("live");
    expect(liveRes.asset?.lastPrice).toBe("14.85000000");
    expect(executedSql.some((s) => s.includes("INSERT INTO assets"))).toBe(true);

    const failSql: string[] = [];
    const failExecutor: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      failSql.push(sql);
      return { rows: [] as T[], rowCount: 0 };
    };
    const notFoundFetch = vi.fn(async () => new Response(JSON.stringify({ chart: { result: [] } }), { status: 404 }));

    const missRes = await lookupAndCacheAssetQuote("UYDURMA.IS", "BIST", {
      executorOverride: failExecutor,
      fetchFn: notFoundFetch as unknown as typeof fetch,
    });
    expect(missRes.found).toBe(false);
    expect(failSql.some((s) => s.includes("INSERT INTO assets"))).toBe(false);
  });

  it("applyMarketPricesToHoldings MOGAN/VOO/BTC eslesmesi ve Decimal hassasiyetini korur", () => {
    expect(mapAssetClassToLookupMarket("BIST")).toBe("BIST");
    expect(mapAssetClassToLookupMarket("FUND", "EMEKLILIK")).toBe("BEFAS");
    expect(mapAssetClassToLookupMarket("FUND", "BYF")).toBe("BYF");
    expect(mapAssetClassToLookupMarket("TL_CASH")).toBeNull();
    expect(normalizeMatchSymbol("mogan", "BIST")).toBe("MOGAN.IS");
    expect(normalizeMatchSymbol("btc", "CRYPTO")).toBe("BTCUSDT");

    const holdings: ValuationHoldingLike[] = [
      {
        id: "1",
        symbol: "MOGAN",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "1000.00",
      },
      {
        id: "2",
        symbol: "VOO",
        assetClass: "US_EQUITY",
        currency: "USD",
        quantity: "2.5",
        marketValueTry: "40000.00",
      },
      {
        id: "3",
        symbol: "BTC",
        assetClass: "CRYPTO",
        currency: "USD",
        quantity: "0.1",
        marketValueTry: "300000.00",
      },
      {
        id: "4",
        symbol: "TRY-KASA",
        assetClass: "TL_CASH",
        currency: "TRY",
        quantity: "1",
        marketValueTry: "50000.00",
      },
      {
        id: "5",
        symbol: "BOZUK.IS",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "1234.56",
      },
      {
        id: "6",
        symbol: "YAY",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "500.00",
      },
    ];

    const result = applyMarketPricesToHoldings(
      holdings,
      [
        { symbol: "MOGAN.IS", market: "BIST", currency: "TRY", lastPrice: "12.345" },
        { symbol: "VOO", market: "US", currency: "USD", lastPrice: "520.12" },
        { symbol: "BTCUSDT", market: "CRYPTO", currency: "USD", lastPrice: "95000" },
        { symbol: "BOZUK.IS", market: "BIST", currency: "TRY", lastPrice: "0" },
      ],
      "36.50",
    );

    expect(result.updatedCount).toBe(3);
    expect(result.holdings[0]?.marketValueTry).toBe("1234.50"); // 100 * 12.345
    expect(result.holdings[1]?.marketValueTry).toBe("47460.95"); // 2.5 * 520.12 * 36.50
    expect(result.holdings[2]?.marketValueTry).toBe("346750.00"); // 0.1 * 95000 * 36.50
    expect(result.holdings[3]?.marketValueTry).toBe("50000.00"); // TL_CASH dokunulmaz
    expect(result.holdings[4]?.marketValueTry).toBe("1234.56"); // 0 fiyatta korunur
    expect(result.unmatchedLookups).toEqual([{ symbol: "YAY", market: "TEFAS" }]);
  });
});
