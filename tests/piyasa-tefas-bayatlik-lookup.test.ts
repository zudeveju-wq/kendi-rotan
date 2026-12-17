import { afterEach, describe, expect, it, vi } from "vitest";
import { syncMarketPricesFromApi } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";

const FUND_PRICE_AS_OF = "2026-12-16T15:00:00.000Z";

function makeAftHolding(): HoldingRecord {
  return {
    id: "h-aft-tefas",
    symbol: "AFT",
    name: "Ak Portföy Yeni Teknolojiler",
    assetClass: "FUND",
    subType: "MENKUL_KIYMET",
    currency: "TRY",
    quantity: "500.00000000",
    marketValueTry: "395.00",
    costTry: "395.00",
    portfolioId: "pf-ana",
    priceSource: "tefas",
    priceAsOf: null,
    trades: [
      {
        id: "tr-1",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "500.00000000",
        unitPrice: "0.79000000",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "36.000000",
        costTry: "395.00",
        costUsdHistorical: "10.9722",
      },
    ],
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createCatalogAndLookupFetch(lookupPrice: string, lookupAsOf: string) {
  const lookupUrls: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("symbol=")) {
      lookupUrls.push(url);
      return jsonResponse({
        found: true,
        source: "live",
        asset: {
          symbol: "AFT",
          market: "TEFAS",
          currency: "TRY",
          lastPrice: lookupPrice,
          priceSource: "tefas",
          priceAsOf: lookupAsOf,
          staleSince: null,
        },
      });
    }
    return jsonResponse({
      configured: true,
      fx: { usdTry: "36.00", eurTry: "39.00", asOf: FUND_PRICE_AS_OF },
      assets: [
        {
          symbol: "AFT",
          market: "TEFAS",
          currency: "TRY",
          lastPrice: "0.79442",
          priceSource: "tefas",
          priceAsOf: FUND_PRICE_AS_OF,
          staleSince: null,
        },
      ],
      updatedAt: FUND_PRICE_AS_OF,
    });
  }) as unknown as typeof fetch;

  return { fetchImpl, lookupUrls };
}

describe("TEFAS bayatlık ve ek lookup davranışı (sabit saat)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("aynı İstanbul günü ve yayın penceresi dışında (16.12 20:00 TRT) 0 ek lookup atar", async () => {
    // 16.12.2026 Çarşamba 20:00 İstanbul (17:00Z): asOf ile aynı gün, yayın penceresi (09:00-17:00 TRT) dışı
    const now = new Date("2026-12-16T17:00:00.000Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);

    const { fetchImpl, lookupUrls } = createCatalogAndLookupFetch("0.81000", "2026-12-16T17:00:00.000Z");
    const result = await syncMarketPricesFromApi([makeAftHolding()], "36.00", now, {
      online: true,
      fetchImpl,
    });

    // Elle hesap: 500 × 0.79442 = 397.21 TL
    expect(lookupUrls).toHaveLength(0);
    expect(result.updatedHoldingsById.get("h-aft-tefas")?.marketValueTry).toBe("397.21");
    expect(result.updatedHoldingsById.get("h-aft-tefas")?.priceAsOf).toBe(FUND_PRICE_AS_OF);
  });

  it("ertesi hafta içi gün (17.12 15:00 TRT) 16.12 tarihli fon fiyatı için 1 ek lookup atar", async () => {
    // 17.12.2026 Perşembe 15:00 İstanbul (12:00Z): hafta içi ve asOf (16.12) önceki İstanbul günü
    const now = new Date("2026-12-17T12:00:00.000Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);

    const { fetchImpl, lookupUrls } = createCatalogAndLookupFetch("0.81000", "2026-12-17T12:00:00.000Z");
    const result = await syncMarketPricesFromApi([makeAftHolding()], "36.00", now, {
      online: true,
      fetchImpl,
    });

    // Elle hesap: 500 × 0.81000 = 405.00 TL
    expect(lookupUrls).toHaveLength(1);
    expect(lookupUrls[0]).toContain("symbol=AFT");
    expect(lookupUrls[0]).toContain("market=TEFAS");
    expect(result.updatedHoldingsById.get("h-aft-tefas")?.marketValueTry).toBe("405.00");
    expect(result.updatedHoldingsById.get("h-aft-tefas")?.priceAsOf).toBe("2026-12-17T12:00:00.000Z");
  });

  it("Cumartesi günü (19.12 13:00 TRT) hafta sonu olduğu için 0 ek lookup atar", async () => {
    // 19.12.2026 Cumartesi 13:00 İstanbul (10:00Z): hafta sonu, TEFAS yayını kapalı
    const now = new Date("2026-12-19T10:00:00.000Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);

    const { fetchImpl, lookupUrls } = createCatalogAndLookupFetch("0.81000", "2026-12-19T10:00:00.000Z");
    const result = await syncMarketPricesFromApi([makeAftHolding()], "36.00", now, {
      online: true,
      fetchImpl,
    });

    // Elle hesap: 500 × 0.79442 = 397.21 TL
    expect(lookupUrls).toHaveLength(0);
    expect(result.updatedHoldingsById.get("h-aft-tefas")?.marketValueTry).toBe("397.21");
    expect(result.updatedHoldingsById.get("h-aft-tefas")?.priceAsOf).toBe(FUND_PRICE_AS_OF);
  });
});
