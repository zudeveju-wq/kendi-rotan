import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergePricedHolding, syncMarketPricesFromApi } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { applyMarketPricesToHoldings, type MarketPriceQuote } from "@/core/finance";

function makeHolding(overrides: Partial<HoldingRecord> = {}): HoldingRecord {
  return {
    id: "h-aft-1",
    symbol: "AFT",
    name: "Ak Portföy Yeni Teknolojiler",
    assetClass: "FUND",
    subType: "MENKUL_KIYMET",
    currency: "TRY",
    quantity: "1.00000000",
    marketValueTry: "0.79",
    costTry: "0.79",
    portfolioId: "pf-ana",
    priceSource: "tefas",
    priceAsOf: "2026-12-16T14:00:00.000Z",
    trades: [
      {
        id: "tr-1",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "1.00000000",
        unitPrice: "0.79000000",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "36.000000",
        costTry: "0.79",
        costUsdHistorical: "0.0219",
      },
    ],
    ...overrides,
  };
}

describe("QA-16-AFT-R1 · Piyasa değerleme hassasiyeti ve güvenli birleştirme sınırları", () => {
  beforeEach(() => {
    // 16.12.2026 Çarşamba 20:00 İstanbul (17:00Z): testteki 16.12 fiyatlarıyla aynı İstanbul günü ve TEFAS yayın penceresi dışı
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T17:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sabit 1 / 3 / 500 AFT payı 0,79442 TL ile sırasıyla 0,79 / 2,38 / 397,21 TL verir", () => {
    const quote: MarketPriceQuote = {
      symbol: "AFT",
      market: "TEFAS",
      currency: "TRY",
      lastPrice: "0.79442",
      priceSource: "tefas",
      priceAsOf: "2026-12-16T15:00:00.000Z",
      staleSince: null,
    };

    const result = applyMarketPricesToHoldings(
      [
        makeHolding({ id: "h-1", quantity: "1" }),
        makeHolding({ id: "h-3", quantity: "3" }),
        makeHolding({ id: "h-500", quantity: "500" }),
      ],
      [quote],
      "36.00",
    );

    expect(result.updatedCount).toBe(3);
    expect(result.holdings.map((h) => h.marketValueTry)).toEqual(["0.79", "2.38", "397.21"]);
  });

  it("VOO 12 × 550 USD × 36 TRY/USD = 237600,00 TL; aynı kur yalnızca bir kez uygulanır", () => {
    const voo = makeHolding({
      id: "h-voo",
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      assetClass: "US_EQUITY",
      subType: undefined,
      currency: "USD",
      quantity: "12.00000000",
      marketValueTry: "204000.00",
      costTry: "204000.00",
      costUsdHistorical: "6000.00",
      portfolioId: "pf-abd",
    });
    const quote: MarketPriceQuote = {
      symbol: "VOO",
      market: "US",
      currency: "USD",
      lastPrice: "550",
      priceSource: "yahoo",
      priceAsOf: "2026-12-16T15:00:00.000Z",
      staleSince: null,
    };

    const result = applyMarketPricesToHoldings([voo], [quote], "36.00");
    expect(result.updatedCount).toBe(1);
    expect(result.holdings[0]?.marketValueTry).toBe("237600.00");
    expect(result.holdings[0]?.costTry).toBe("204000.00");
    expect(result.holdings[0]?.costUsdHistorical).toBe("6000.00");
    expect(result.holdings[0]?.portfolioId).toBe("pf-abd");
  });

  it("mergePricedHolding ham fiyat olmadan adet değişmişse yuvarlanmış toplamı ölçeklemez ve sahte priceAsOf basmaz", () => {
    const current500 = makeHolding({
      quantity: "500.00000000",
      marketValueTry: "395.00",
      costTry: "395.00",
      priceAsOf: "2026-12-16T14:00:00.000Z",
    });
    const priced1 = makeHolding({
      quantity: "1.00000000",
      marketValueTry: "0.79",
      priceAsOf: "2026-12-16T15:00:00.000Z",
      priceSource: "tefas",
    });

    const merged = mergePricedHolding(current500, priced1);
    // Ham fiyat bağlamı olmadan güvenli değerleme mümkün değildir; yeni priceAsOf basılamaz
    expect(merged.marketValueTry).toBe("395.00");
    expect(merged.priceAsOf).toBe("2026-12-16T14:00:00.000Z");
  });

  it("eski tarihli yanıt daha yeni priceAsOf taşıyan kaydı ezmez", () => {
    const newer = makeHolding({
      quantity: "500.00000000",
      marketValueTry: "397.21",
      costTry: "395.00",
      priceAsOf: "2026-12-16T15:00:00.000Z",
    });
    const older = makeHolding({
      quantity: "500.00000000",
      marketValueTry: "350.00",
      priceAsOf: "2026-12-16T13:00:00.000Z",
    });

    const merged = mergePricedHolding(newer, older);
    expect(merged.marketValueTry).toBe("397.21");
    expect(merged.priceAsOf).toBe("2026-12-16T15:00:00.000Z");
  });

  it("boş, sıfır veya geçersiz fiyat yanıtında mevcut değer ve zaman damgası korunur", async () => {
    const holding = makeHolding({
      quantity: "500.00000000",
      marketValueTry: "397.21",
      costTry: "395.00",
      priceAsOf: "2026-12-16T14:00:00.000Z",
    });
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          configured: true,
          fx: { usdTry: "36.00", eurTry: "39.00" },
          assets: [
            {
              symbol: "AFT",
              market: "TEFAS",
              currency: "TRY",
              lastPrice: "0",
              priceSource: "tefas",
              priceAsOf: "2026-12-16T15:00:00.000Z",
              staleSince: null,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;

    const result = await syncMarketPricesFromApi(
      [holding],
      "36.00",
      new Date("2026-12-16T15:00:00.000Z"),
      { online: true, fetchImpl: fakeFetch },
    );

    expect(result.updatedCount).toBe(0);
    const updated = result.updatedHoldingsById.get(holding.id);
    if (updated) {
      expect(updated.marketValueTry).toBe("397.21");
      expect(updated.priceAsOf).toBe("2026-12-16T14:00:00.000Z");
    }
  });
});
