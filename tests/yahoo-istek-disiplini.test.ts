import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchYahooQuote } from "@/core/market/providerQuotes";
import { clearYahooRequestCacheForTests } from "@/core/market/yahooRequestDiscipline";

function yahooJsonResponse(price: number | string, currency = "TRY", status = 200): Response {
  return new Response(
    JSON.stringify({
      chart: {
        result: [
          {
            meta: {
              regularMarketPrice: price,
              currency,
            },
          },
        ],
      },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

describe("Yahoo Finance Makul Istek Disiplini", () => {
  beforeEach(() => {
    clearYahooRequestCacheForTests();
  });

  it("ayni sembol icin eszamanli mukerrer istekleri tek HTTP cagrisinda birlestirir (in-flight dedupe)", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return yahooJsonResponse(312.5, "TRY");
    }) as unknown as typeof fetch;

    const [a, b, c] = await Promise.all([
      fetchYahooQuote("THYAO.IS", "BIST", fetchMock, { ttlMs: 0 }),
      fetchYahooQuote("THYAO.IS", "BIST", fetchMock, { ttlMs: 0 }),
      fetchYahooQuote("THYAO.IS", "BIST", fetchMock, { ttlMs: 0 }),
    ]);

    expect(calls).toBe(1);
    expect(a?.price).toBe("312.50000000");
    expect(b?.price).toBe("312.50000000");
    expect(c?.price).toBe("312.50000000");
  });

  it("toplu Yahoo cagrilarinda eszamanlilik sinirini (max 3) korur", async () => {
    let active = 0;
    let maxObserved = 0;

    const fetchMock = vi.fn(async () => {
      active += 1;
      maxObserved = Math.max(maxObserved, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      return yahooJsonResponse(100, "USD");
    }) as unknown as typeof fetch;

    const symbols = ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA"];
    const results = await Promise.all(
      symbols.map((sym) =>
        fetchYahooQuote(sym, "US", fetchMock, { maxConcurrency: 3, ttlMs: 0 }),
      ),
    );

    expect(maxObserved).toBeLessThanOrEqual(3);
    expect(results.every((r) => r?.price === "100.00000000")).toBe(true);
  });

  it("HTTP 429 yanitinda ustel geri cekilme ile tekrar dener ve basarili olur", async () => {
    const sleepDelays: number[] = [];
    let attempt = 0;

    const fetchMock = vi.fn(async () => {
      attempt += 1;
      if (attempt < 3) {
        return new Response("Too Many Requests", { status: 429 });
      }
      return yahooJsonResponse(250.75, "TRY");
    }) as unknown as typeof fetch;

    const result = await fetchYahooQuote("ASELS.IS", "BIST", fetchMock, {
      maxRetries: 2,
      baseDelayMs: 100,
      ttlMs: 0,
      randomFn: () => 0,
      sleepFn: async (ms) => {
        sleepDelays.push(ms);
      },
    });

    expect(attempt).toBe(3);
    expect(sleepDelays).toEqual([100, 200]);
    expect(result?.price).toBe("250.75000000");
  });

  it("basarisiz veya 0/NaN fiyat durumunda asla 0 veya NaN donmez (Poka-Yoke)", async () => {
    const zeroFetch = vi.fn(async () => yahooJsonResponse(0, "TRY")) as unknown as typeof fetch;
    const nanFetch = vi.fn(async () => yahooJsonResponse("NaN", "TRY")) as unknown as typeof fetch;
    const fail429Fetch = vi.fn(async () => new Response("rate limit", { status: 429 })) as unknown as typeof fetch;

    const rZero = await fetchYahooQuote("SASA.IS", "BIST", zeroFetch, { ttlMs: 0 });
    clearYahooRequestCacheForTests();
    const rNan = await fetchYahooQuote("SASA.IS", "BIST", nanFetch, { ttlMs: 0 });
    clearYahooRequestCacheForTests();
    const r429 = await fetchYahooQuote("SASA.IS", "BIST", fail429Fetch, {
      maxRetries: 1,
      baseDelayMs: 1,
      ttlMs: 0,
      sleepFn: async () => undefined,
    });

    expect(rZero).toBeNull();
    expect(rNan).toBeNull();
    expect(r429).toBeNull();
  });
});
