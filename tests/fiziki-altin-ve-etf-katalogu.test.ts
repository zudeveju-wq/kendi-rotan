import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";
import {
  applyMarketPricesToHoldings,
  normalizeMatchSymbol,
  type ValuationHoldingLike,
} from "@/core/finance";
import {
  PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS,
  TROY_OUNCE_GRAMS,
} from "@/core/market/commodityCatalog";
import { lookupAndCacheAssetQuote, normalizeLookupInput } from "@/core/market/liveQuoteFetcher";
import { fetchDerivedCommodityQuote } from "@/core/market/providerQuotes";
import {
  clearFonfiyatDirectoryCacheForTests,
  CORE_SYMBOL_DIRECTORY,
  searchSymbolDirectory,
} from "@/core/market/symbolDirectory";
import { resolveWorldListing } from "@/core/market/worldSymbols";

const TCMB_USD_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="08.12.2026">
  <Currency Kod="USD" CurrencyCode="USD">
    <ForexSelling>36.0000</ForexSelling>
  </Currency>
</Tarih_Date>`;

describe("Fiziki Altin Turleri ve ABD/BIST ETF Katalogu", () => {
  it("6 fiziki altin katsayisi saf Decimal tutarliligindadir (yarim=2x, tam=4x ceyrek)", () => {
    expect(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["GRAM-ALTIN"].toString()).toBe("1");
    expect(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["CEYREK-ALTIN"].toString()).toBe("1.6065");
    expect(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["YARIM-ALTIN"].toString()).toBe("3.213");
    expect(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["TAM-ALTIN"].toString()).toBe("6.426");
    expect(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["CUMHURIYET-ALTIN"].toString()).toBe("6.615");
    expect(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["ALTIN-22-AYAR"].toString()).toBe("0.916");

    expect(
      PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["CEYREK-ALTIN"].mul(2).equals(
        PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["YARIM-ALTIN"],
      ),
    ).toBe(true);
    expect(
      PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["CEYREK-ALTIN"].mul(4).equals(
        PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS["TAM-ALTIN"],
      ),
    ).toBe(true);
  });

  it("Turkce altin aramalari (ceyrek, yarim, tam, cumhuriyet, ata, 22 ayar, bilezik) aninda eslesir", async () => {
    clearFonfiyatDirectoryCacheForTests();
    const emptyFetch = vi.fn(async () => new Response("[]", { status: 200 }));

    const expectations: Array<[string, string]> = [
      ["çeyrek", "CEYREK-ALTIN"],
      ["yarım", "YARIM-ALTIN"],
      ["tam", "TAM-ALTIN"],
      ["cumhuriyet", "CUMHURIYET-ALTIN"],
      ["ata", "CUMHURIYET-ALTIN"],
      ["22 ayar", "ALTIN-22-AYAR"],
      ["bilezik", "ALTIN-22-AYAR"],
    ];

    for (const [query, expectedSymbol] of expectations) {
      const results = await searchSymbolDirectory(query, {
        assetClass: "COMMODITY",
        executorOverride: null,
        fetchFn: emptyFetch as unknown as typeof fetch,
      });
      const hit = results.find((item) => item.symbol === expectedSymbol);
      expect(hit, `Arama "${query}" -> ${expectedSymbol} bulunamadi`).toBeDefined();
      expect(hit?.assetClass).toBe("COMMODITY");
      expect(hit?.market).toBe("COMMODITY");
      expect(hit?.currency).toBe("TRY");
    }
  });

  it("6 fiziki altin turunun tamami GC=F x USD/TRY uzerinden Decimal olarak turetilir", async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes("GC%3DF") || url.includes("GC=F")) {
        return new Response(
          JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 2650, currency: "USD" } }] } }),
          { status: 200 },
        );
      }
      return new Response(TCMB_USD_XML, { status: 200 });
    });

    const gramBase = new Decimal("2650").mul("36").div(TROY_OUNCE_GRAMS);
    for (const [symbol, mult] of Object.entries(PHYSICAL_GOLD_PURE_GRAM_MULTIPLIERS)) {
      const quote = await fetchDerivedCommodityQuote(symbol, fetchFn as unknown as typeof fetch);
      const expected = gramBase.mul(mult).toDecimalPlaces(8, Decimal.ROUND_HALF_UP).toFixed(8);
      expect(quote, `${symbol} fiyati uretilemedi`).toEqual({
        price: expected,
        currency: "TRY",
        priceSource: "yahoo",
      });
    }
  });

  it("populer ABD ETF'leri ve BIST BYF katalog + worldSymbols icinde eksiksizdir; ALTINS1.IS kapsam disidir", async () => {
    clearFonfiyatDirectoryCacheForTests();
    const emptyFetch = vi.fn(async () => new Response("[]", { status: 200 }));

    for (const sym of ["VOO", "QQQ", "SCHD", "SPY", "TLT", "GLD", "SGOV"]) {
      const dirItem = CORE_SYMBOL_DIRECTORY.find((item) => item.symbol === sym);
      expect(dirItem, `${sym} CORE_SYMBOL_DIRECTORY icinde yok`).toBeDefined();
      expect(dirItem?.assetClass).toBe("US_EQUITY");
      expect(dirItem?.market).toBe("US");
      expect(dirItem?.currency).toBe("USD");

      const world = resolveWorldListing(sym);
      expect(world?.symbol).toBe(sym);
      expect(world?.currency).toBe("USD");
    }

    expect(CORE_SYMBOL_DIRECTORY.some((entry) => entry.symbol === "ALTINS1.IS")).toBe(false);

    for (const [query, expectedByf] of [
      ["GLDTR", "GLDTR.IS"],
      ["GMSTR", "GMSTR.IS"],
      ["ZPX30", "ZPX30.IS"],
    ] as const) {
      const res = await searchSymbolDirectory(query, {
        executorOverride: null,
        fetchFn: emptyFetch as unknown as typeof fetch,
      });
      expect(res[0]?.symbol, `"${query}" aramasi ${expectedByf} donmeli`).toBe(expectedByf);
      expect(res[0]?.currency).toBe("TRY");
      expect(res[0]?.market).toBe("BYF");
    }

    for (const byf of ["GLDTR.IS", "GMSTR.IS", "ZPX30.IS"]) {
      const item = CORE_SYMBOL_DIRECTORY.find((entry) => entry.symbol === byf);
      expect(item, `${byf} katalogda yok`).toBeDefined();
      expect(item?.currency).toBe("TRY");
      expect(item?.market).toBe("BYF");
    }
  });

  it("BIST BYF ve yeni altin takma adlari normalizeLookupInput / normalizeMatchSymbol ile dogru eslenir", () => {
    expect(normalizeLookupInput("GLDTR", "BYF")).toEqual({ symbol: "GLDTR.IS", market: "BYF" });
    expect(normalizeLookupInput("gmstr.is", "BYF")).toEqual({ symbol: "GMSTR.IS", market: "BYF" });
    expect(normalizeLookupInput("ZPX30", "BYF")).toEqual({ symbol: "ZPX30.IS", market: "BYF" });
    expect(normalizeMatchSymbol("GLDTR", "FUND", "BYF")).toBe("GLDTR.IS");
    expect(normalizeMatchSymbol("GMSTR", "FUND", "BYF")).toBe("GMSTR.IS");
    expect(normalizeMatchSymbol("ZPX30", "FUND", "BYF")).toBe("ZPX30.IS");

    expect(normalizeMatchSymbol("yarım altın", "COMMODITY")).toBe("YARIM-ALTIN");
    expect(normalizeMatchSymbol("tam", "COMMODITY")).toBe("TAM-ALTIN");
    expect(normalizeMatchSymbol("cumhuriyet", "COMMODITY")).toBe("CUMHURIYET-ALTIN");
    expect(normalizeMatchSymbol("ata altını", "COMMODITY")).toBe("CUMHURIYET-ALTIN");
    expect(normalizeMatchSymbol("22 ayar", "COMMODITY")).toBe("ALTIN-22-AYAR");
    expect(normalizeMatchSymbol("bilezik", "COMMODITY")).toBe("ALTIN-22-AYAR");

    const holdings: ValuationHoldingLike[] = [
      { id: "1", symbol: "yarım", assetClass: "COMMODITY", currency: "TRY", quantity: "2", marketValueTry: "100.00" },
      {
        id: "2",
        symbol: "GLDTR",
        assetClass: "FUND",
        subType: "BYF",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "100.00",
      },
      { id: "3", symbol: "SCHD", assetClass: "US_EQUITY", currency: "USD", quantity: "5", marketValueTry: "100.00" },
    ];
    const applied = applyMarketPricesToHoldings(
      holdings,
      [
        { symbol: "YARIM-ALTIN", market: "COMMODITY", currency: "TRY", lastPrice: "10000.00" },
        { symbol: "GLDTR.IS", market: "BYF", currency: "TRY", lastPrice: "325.50" },
        { symbol: "SCHD", market: "US", currency: "USD", lastPrice: "28.00" },
      ],
      "36.00",
    );
    expect(applied.updatedCount).toBe(3);
    expect(applied.holdings[0]?.marketValueTry).toBe("20000.00");
    expect(applied.holdings[1]?.marketValueTry).toBe("3255.00");
    expect(applied.holdings[2]?.marketValueTry).toBe("5040.00");
  });

  it("kirmizi-yesil: GLDTR.IS icin bos/0 fiyat geldiginde sahte 0 yazmaz, found:false doner", async () => {
    const brokenYahooFetch = vi.fn(async () =>
      new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 0, currency: "TRY" } }] } }), {
        status: 200,
      }),
    );
    const res = await lookupAndCacheAssetQuote("GLDTR.IS", "BYF", {
      executorOverride: null,
      fetchFn: brokenYahooFetch as unknown as typeof fetch,
      now: new Date("2026-12-08T12:00:00.000Z"),
    });
    expect(res.found).toBe(false);
  });
});
