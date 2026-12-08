import Decimal from "decimal.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getSymbolSearch } from "@/app/api/market-prices/search/route";
import {
  applyMarketPricesToHoldings,
  normalizeMatchSymbol,
  type ValuationHoldingLike,
} from "@/core/finance";
import { lookupAndCacheAssetQuote } from "@/core/market/liveQuoteFetcher";
import { fetchDerivedCommodityQuote, fetchTefasQuote } from "@/core/market/providerQuotes";
import {
  clearFonfiyatDirectoryCacheForTests,
  searchSymbolDirectory,
} from "@/core/market/symbolDirectory";

const TCMB_USD_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="10.03.2026">
  <Currency CurrencyCode="USD">
    <ForexSelling>36.0000</ForexSelling>
  </Currency>
</Tarih_Date>`;

describe("FAZ 12A - TEFAS fonfiyat.com.tr, Gram Altin/Gumus/Doviz ve Canli Sembol Arama", () => {
  afterEach(() => {
    clearFonfiyatDirectoryCacheForTests();
    vi.restoreAllMocks();
  });

  it("fetchTefasQuote fonfiyat.com.tr yanitindan TEFAS ve BEFAS fon fiyatini ceker, bozuk yanitta null doner", async () => {
    const okFetch = vi.fn(async (url: string) => {
      if (url.includes("/AFT.json")) {
        return new Response(JSON.stringify({ kod: "AFT", fiyat: "0.54321" }), { status: 200 });
      }
      if (url.includes("/AEY.json")) {
        return new Response(
          JSON.stringify({ data: [{ code: "AEY", birim_fiyat: 1.45, fontip: "EMK" }] }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ kod: "BOZUK", fiyat: -1 }), { status: 200 });
    });

    const tefas = await fetchTefasQuote("AFT", "TEFAS", okFetch as unknown as typeof fetch);
    expect(tefas).toEqual({
      price: "0.54321000",
      currency: "TRY",
      priceSource: "tefas",
    });

    const befas = await fetchTefasQuote("AEY", "BEFAS", okFetch as unknown as typeof fetch);
    expect(befas).toEqual({
      price: "1.45000000",
      currency: "TRY",
      priceSource: "befas",
    });

    const bad = await fetchTefasQuote("BOZUK", "TEFAS", okFetch as unknown as typeof fetch);
    expect(bad).toBeNull();
  });

  it("GRAM-ALTIN, CEYREK-ALTIN ve GRAM-GUMUS Decimal hesaplamasi + Turkce takma ad eslesmesi dogrudur", async () => {
    const commodityFetch = vi.fn(async (url: string) => {
      if (url.includes("GC%3DF") || url.includes("GC=F")) {
        return new Response(
          JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 2650, currency: "USD" } }] } }),
          { status: 200 },
        );
      }
      if (url.includes("SI%3DF") || url.includes("SI=F")) {
        return new Response(
          JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 31.1034768, currency: "USD" } }] } }),
          { status: 200 },
        );
      }
      return new Response(TCMB_USD_XML, { status: 200 });
    });

    const gramGumus = await fetchDerivedCommodityQuote(
      "GRAM-GUMUS",
      commodityFetch as unknown as typeof fetch,
    );
    expect(gramGumus).toEqual({
      price: "36.00000000",
      currency: "TRY",
      priceSource: "yahoo",
    });

    const liveAltin = await lookupAndCacheAssetQuote("GRAM-ALTIN", "COMMODITY", {
      executorOverride: null,
      fetchFn: commodityFetch as unknown as typeof fetch,
      now: new Date("2026-12-05T00:00:00.000Z"),
    });
    const expectedAltin = new Decimal("2650")
      .mul("36")
      .div("31.1034768")
      .toDecimalPlaces(8, Decimal.ROUND_HALF_UP)
      .toFixed(8);
    const expectedCeyrek = new Decimal("2650")
      .mul("36")
      .div("31.1034768")
      .mul("1.6065")
      .toDecimalPlaces(8, Decimal.ROUND_HALF_UP)
      .toFixed(8);

    expect(liveAltin.found).toBe(true);
    expect(liveAltin.asset?.currency).toBe("TRY");
    expect(liveAltin.asset?.lastPrice).toBe(expectedAltin);

    const liveCeyrek = await fetchDerivedCommodityQuote(
      "CEYREK-ALTIN",
      commodityFetch as unknown as typeof fetch,
    );
    expect(liveCeyrek?.price).toBe(expectedCeyrek);

    // Turkce takma ad eslesmeleri
    expect(normalizeMatchSymbol("altin", "COMMODITY")).toBe("GRAM-ALTIN");
    expect(normalizeMatchSymbol("çeyrek", "COMMODITY")).toBe("CEYREK-ALTIN");
    expect(normalizeMatchSymbol("gümüş", "COMMODITY")).toBe("GRAM-GUMUS");
    expect(normalizeMatchSymbol("dolar", "FX")).toBe("USD");
    expect(normalizeMatchSymbol("euro", "FX")).toBe("EUR");

    const holdings: ValuationHoldingLike[] = [
      {
        id: "h1",
        symbol: "ALTIN",
        assetClass: "COMMODITY",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "1000.00",
      },
      {
        id: "h2",
        symbol: "DOLAR",
        assetClass: "FX",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "3000.00",
      },
    ];

    const valued = applyMarketPricesToHoldings(
      holdings,
      [
        { symbol: "GRAM-ALTIN", market: "COMMODITY", currency: "TRY", lastPrice: "3067.18" },
        { symbol: "USD", market: "FX", currency: "TRY", lastPrice: "36.50" },
      ],
      "36.50",
    );
    expect(valued.updatedCount).toBe(2);
    expect(valued.holdings[0]?.marketValueTry).toBe("30671.80");
    expect(valued.holdings[1]?.marketValueTry).toBe("3650.00");
  });

  it("eski eklenen kripto varliklar (BITCOIN, BTC-USD, ETHUSD, currency=TRY) canli fiyatla guncellenir", () => {
    expect(normalizeMatchSymbol("BITCOIN", "CRYPTO")).toBe("BTCUSDT");
    expect(normalizeMatchSymbol("BTC-USD", "CRYPTO")).toBe("BTCUSDT");
    expect(normalizeMatchSymbol("ETH/USD", "CRYPTO")).toBe("ETHUSDT");
    expect(normalizeMatchSymbol("solana", "CRYPTO")).toBe("SOLUSDT");

    const oldHoldings: ValuationHoldingLike[] = [
      {
        id: "c1",
        symbol: "BITCOIN",
        assetClass: "CRYPTO",
        currency: "TRY",
        quantity: "0.2",
        marketValueTry: "500000.00",
      },
      {
        id: "c2",
        symbol: "ETH-USD",
        assetClass: "CRYPTO",
        currency: "TRY",
        quantity: "2",
        marketValueTry: "180000.00",
      },
    ];

    const res = applyMarketPricesToHoldings(
      oldHoldings,
      [
        { symbol: "BTCUSDT", market: "CRYPTO", currency: "USD", lastPrice: "95000" },
        { symbol: "ETHUSDT", market: "CRYPTO", currency: "USD", lastPrice: "3500" },
      ],
      "36.00",
    );
    expect(res.updatedCount).toBe(2);
    expect(res.holdings[0]?.marketValueTry).toBe("684000.00"); // 0.2 * 95000 * 36
    expect(res.holdings[1]?.marketValueTry).toBe("252000.00"); // 2 * 3500 * 36
  });

  it("GET /api/market-prices/search?q=altin ve ?q=aft dogru oneriler doner ve gizli bilgi sizdirmaz", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify([
            { kod: "AFT", ad: "Ak Portfoy Yeni Teknolojiler Fonu", tip: "YAT", fiyat: "0.55" },
          ]),
          { status: 200 },
        ),
      ),
    );

    const altinRes = await getSymbolSearch(
      new Request("http://localhost/api/market-prices/search?q=altin"),
    );
    expect(altinRes.status).toBe(200);
    const altinJson = (await altinRes.json()) as {
      query: string;
      results: Array<{ symbol: string; assetClass: string }>;
    };
    expect(altinJson.results.some((r) => r.symbol === "GRAM-ALTIN")).toBe(true);
    expect(altinJson.results.some((r) => r.symbol === "CEYREK-ALTIN")).toBe(true);
    expect(JSON.stringify(altinJson)).not.toContain("deviceId");
    expect(JSON.stringify(altinJson)).not.toContain("DATABASE_URL");

    const aftRes = await getSymbolSearch(
      new Request("http://localhost/api/market-prices/search?q=aft"),
    );
    expect(aftRes.status).toBe(200);
    const aftJson = (await aftRes.json()) as {
      results: Array<{ symbol: string; assetClass: string; subType?: string; lastPrice?: string | null }>;
    };
    const aftItem = aftJson.results.find((r) => r.symbol === "AFT");
    expect(aftItem?.assetClass).toBe("FUND");
    expect(aftItem?.subType).toBe("MENKUL_KIYMET");
    expect(aftItem?.lastPrice).toBe("0.55000000");

    // fonfiyat erisilemezse bile cekirdek rehberden sessizce yanit doner
    clearFonfiyatDirectoryCacheForTests();
    const offlineResults = await searchSymbolDirectory("thyao", {
      executorOverride: null,
      fetchFn: vi.fn(async () => {
        throw new Error("network down");
      }) as unknown as typeof fetch,
    });
    expect(offlineResults[0]?.symbol).toBe("THYAO.IS");
  });
});
