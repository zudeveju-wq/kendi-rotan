import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginRefreshClick,
  computeCryptoPriceTry,
  endRefreshClick,
  formatMarketBadge,
  isBistMarketHours,
  LIVE_MARKET_INTERVAL_MS,
  LIVE_FETCH_TIMEOUT_MS,
  overlayLiveCryptoPrices,
} from "@/components/dashboard/clientLiveMarketSync";
import { MarketRefreshBadge } from "@/components/dashboard/MarketRefreshBadge";
import { syncMarketPricesFromApi } from "@/components/dashboard/marketPriceSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";

const AT = new Date("2026-12-07T07:30:00.000Z");
const MONDAY_OPEN = new Date("2026-12-07T06:55:00.000Z");
const MONDAY_CLOSE = new Date("2026-12-07T15:15:00.000Z");
const MONDAY_NOON = new Date("2026-12-07T09:00:00.000Z");
const MONDAY_BEFORE = new Date("2026-12-07T06:54:00.000Z");
const MONDAY_AFTER = new Date("2026-12-07T15:16:00.000Z");
const SATURDAY_NOON = new Date("2026-12-05T09:00:00.000Z");
const SUNDAY_NOON = new Date("2026-12-06T09:00:00.000Z");
const WEDNESDAY_NIGHT = new Date("2026-12-08T23:00:00.000Z");

function row(
  partial: Pick<HoldingRecord, "id" | "symbol" | "assetClass" | "currency" | "quantity" | "marketValueTry"> &
    Partial<HoldingRecord>,
): HoldingRecord {
  return { name: partial.symbol, costTry: partial.marketValueTry, ...partial };
}

const btc = row({
  id: "btc",
  symbol: "BTC",
  assetClass: "CRYPTO",
  currency: "USD",
  quantity: "2",
  marketValueTry: "1000.00",
});
const fund = row({
  id: "fon",
  symbol: "AAK",
  assetClass: "FUND",
  subType: "EMEKLILIK",
  currency: "TRY",
  quantity: "100",
  marketValueTry: "2500.00",
});
const bist = row({
  id: "bist",
  symbol: "THYAO.IS",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "10",
  marketValueTry: "3000.00",
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("faz16g canli kripto ve seans ici bist", () => {
  it("USDTTRY yanitindan decimal priceTry uretir ve fon/hisse disari cikmaz", async () => {
    expect(computeCryptoPriceTry("0.10", "0.20")).toBe("0.0200");
    expect(computeCryptoPriceTry("64000.5", "32.25")).toBe("2064016.13");

    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return jsonResponse([
        { symbol: "BTCUSDT", price: "64000.5" },
        { symbol: "USDTTRY", price: "32.25" },
      ]);
    }) as typeof fetch;

    const live = await overlayLiveCryptoPrices([btc, fund, bist], "1", fetchImpl, AT);
    const url = new URL(calls[0] ?? "");
    expect(calls).toHaveLength(1);
    expect(`${url.origin}${url.pathname}`).toBe("https://data-api.binance.vision/api/v3/ticker/price");
    expect(JSON.parse(url.searchParams.get("symbols") ?? "[]")).toEqual(["BTCUSDT", "USDTTRY"]);
    expect(live.priceTryBySymbol.BTCUSDT).toBe("2064016.13");
    expect(live.holdings.find((item) => item.id === "btc")?.marketValueTry).toBe("4128032.26");
    expect(live.holdings.find((item) => item.id === "fon")?.marketValueTry).toBe("2500.00");
    expect(live.holdings.find((item) => item.id === "bist")?.marketValueTry).toBe("3000.00");
    expect(live.statusMessage).toBe("Canlı · 10:30");

    const fallback = await overlayLiveCryptoPrices(
      [btc],
      "36.50",
      (async () => jsonResponse([{ symbol: "BTCUSDT", price: "10" }, { symbol: "USDTTRY", price: "0" }])) as typeof fetch,
      AT,
    );
    expect(fallback.priceTryBySymbol.BTCUSDT).toBe("365.00");
    expect(fallback.badgeKind).toBe("live");
  });

  it("sifir ve NaN eski fiyati korur; ag kesintisi Cevrimdisi doner", async () => {
    const cases: Array<typeof fetch> = [
      (async () => jsonResponse([{ symbol: "BTCUSDT", price: "0" }, { symbol: "USDTTRY", price: "32.25" }])) as typeof fetch,
      (async () => jsonResponse([{ symbol: "BTCUSDT", price: "NaN" }, { symbol: "USDTTRY", price: "32.25" }])) as typeof fetch,
      (async () => jsonResponse([{ symbol: "BTCUSDT", price: "-4" }, { symbol: "USDTTRY", price: "32.25" }])) as typeof fetch,
      (async () => jsonResponse([{ symbol: "BTCUSDT", price: "" }, { symbol: "USDTTRY", price: "32.25" }])) as typeof fetch,
    ];

    for (const fetchImpl of cases) {
      const live = await overlayLiveCryptoPrices([btc], "32.25", fetchImpl, AT);
      expect(live.holdings[0]?.marketValueTry).toBe("1000.00");
      expect(live.priceTryBySymbol).toEqual({});
      expect(live.statusMessage).toBe("Önbellek · 10:30");
      expect(live.badgeKind).toBe("cache");
    }

    const networkCases: Array<typeof fetch> = [
      (async () => {
        throw new Error("offline");
      }) as typeof fetch,
      (async () => jsonResponse({ code: -1 }, 500)) as typeof fetch,
    ];
    for (const fetchImpl of networkCases) {
      const live = await overlayLiveCryptoPrices([btc], "32.25", fetchImpl, AT);
      expect(live.holdings[0]?.marketValueTry).toBe("1000.00");
      expect(live.priceTryBySymbol).toEqual({});
      expect(live.statusMessage).toBe("Çevrimdışı · 10:30");
    }
  });

  it("AbortController zaman asiminda eski fiyatin uzerine yazmaz", async () => {
    vi.useFakeTimers();
    const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      })) as typeof fetch;

    const pending = overlayLiveCryptoPrices([btc], "32.25", fetchImpl, AT);
    await vi.advanceTimersByTimeAsync(LIVE_FETCH_TIMEOUT_MS);
    const live = await pending;
    expect(live.holdings[0]?.marketValueTry).toBe("1000.00");
    expect(live.statusMessage).toBe("Çevrimdışı · 10:30");
  });

  it("isBistMarketHours hafta ici seans icinde true, hafta sonu ve gece false doner", () => {
    expect(isBistMarketHours(MONDAY_OPEN)).toBe(true);
    expect(isBistMarketHours(MONDAY_NOON)).toBe(true);
    expect(isBistMarketHours(MONDAY_CLOSE)).toBe(true);
    expect(isBistMarketHours(MONDAY_BEFORE)).toBe(false);
    expect(isBistMarketHours(MONDAY_AFTER)).toBe(false);
    expect(isBistMarketHours(SATURDAY_NOON)).toBe(false);
    expect(isBistMarketHours(SUNDAY_NOON)).toBe(false);
    expect(isBistMarketHours(WEDNESDAY_NIGHT)).toBe(false);
    expect(LIVE_MARKET_INTERVAL_MS).toBe(900_000);
  });

  it("seans disi BIST lookup istemez, seans icinde ister; fon her zaman ic hattadir", async () => {
    const assets = [{ symbol: "AAK", market: "BEFAS", currency: "TRY", lastPrice: "4.50" }];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/lookup") || url.includes("symbol=")) {
        return jsonResponse({
          found: true,
          source: "cache",
          asset: { symbol: "THYAO.IS", market: "BIST", currency: "TRY", lastPrice: "999" },
        });
      }
      return jsonResponse({ fx: { usdTry: "36.00" }, assets });
    });
    vi.stubGlobal("fetch", fetchImpl);

    const closed = await syncMarketPricesFromApi([bist, fund], "36.00", SATURDAY_NOON);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes("/lookup"))).toBe(false);
    expect(closed.updatedHoldingsById.get("bist")?.marketValueTry).toBe("3000.00");
    expect(closed.updatedHoldingsById.get("fon")?.marketValueTry).toBe("450.00");
    expect(closed.statusMessage.startsWith("Piyasa Kapalı")).toBe(true);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes("binance"))).toBe(false);

    fetchImpl.mockClear();
    const open = await syncMarketPricesFromApi([bist, fund], "36.00", MONDAY_NOON);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes("THYAO.IS"))).toBe(true);
    expect(open.updatedHoldingsById.get("bist")?.marketValueTry).toBe("9990.00");
    expect(open.updatedHoldingsById.get("fon")?.marketValueTry).toBe("450.00");
  });

  it("rozet metninde saglayici kelimeleri gecmez ve cift tik kilitlenir", () => {
    const labels = [
      formatMarketBadge("live", AT),
      formatMarketBadge("closed", MONDAY_CLOSE),
      formatMarketBadge("offline", WEDNESDAY_NIGHT),
    ];
    expect(labels).toEqual(["Canlı · 10:30", "Piyasa Kapalı · 18:15", "Çevrimdışı · 02:00"]);

    for (const statusMessage of labels) {
      const html = renderToStaticMarkup(
        createElement(MarketRefreshBadge, { statusMessage, loading: false, onRefresh: () => undefined }),
      );
      expect(html).toContain(statusMessage);
      expect(html).toContain("Fiyatları Yenile");
      expect(html).toContain("tabular-nums");
      expect(html).not.toMatch(/Binance|Neon|Yahoo|TCMB/);
    }

    const lock = { current: false };
    expect(beginRefreshClick(lock)).toBe(true);
    expect(beginRefreshClick(lock)).toBe(false);
    endRefreshClick(lock);
    expect(beginRefreshClick(lock)).toBe(true);
  });
});
