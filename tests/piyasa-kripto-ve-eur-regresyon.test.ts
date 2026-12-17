// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("QA-16-AFT-R1-EK-R2 · Kripto canlı fiyat bağlamı ve EUR kurlu varlık regresyonu", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    // 16.12.2026 Çarşamba 20:00 İstanbul (17:00Z): 16.12 fiyatlarıyla aynı İstanbul günü, ABD seansı açık
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T17:00:00.000Z"));
    window.localStorage.clear();
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function flushMicrotasks(rounds = 6): Promise<void> {
    for (let i = 0; i < rounds; i += 1) {
      await act(async () => {
        await Promise.resolve();
      });
    }
  }

  async function mountStore(
    onUpdate: (store: ReturnType<typeof usePortfolioStore>) => void,
  ): Promise<Root> {
    function Harness() {
      const store = usePortfolioStore();
      useEffect(() => {
        onUpdate(store);
      });
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => {
      root.render(React.createElement(Harness));
    });
    await flushMicrotasks(3);
    return root;
  }

  it("4b: kripto canlı fiyat yenilemesi havadayken adet 1 -> 2,5 BTC olunca güncel adet × canlı TRY fiyatı uygulanır", async () => {
    const t0 = "2026-12-16T16:55:00.000Z";
    let holdLiveCrypto = false;
    const heldCrypto = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("binance.vision")) {
          if (holdLiveCrypto) {
            holdLiveCrypto = false;
            return heldCrypto.promise;
          }
          return jsonResponse([
            { symbol: "BTCUSDT", price: "90000" },
            { symbol: "USDTTRY", price: "36.00" },
          ]);
        }
        return jsonResponse({
          configured: true,
          fx: { usdTry: "36.00", eurTry: "40.00", asOf: t0 },
          assets: [],
          updatedAt: t0,
        });
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    await mountStore((s) => {
      store = s;
    });

    let btcId = "";
    await act(async () => {
      btcId = store.recordTrade(
        {
          symbol: "BTC",
          name: "Bitcoin",
          assetClass: "CRYPTO",
          side: "buy",
          tradeDate: "2026-12-16",
          quantity: "1",
          unitPrice: "90000",
          currency: "USD",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      ).id;
    });
    await flushMicrotasks();

    holdLiveCrypto = true;
    let refreshPromise!: Promise<void>;
    await act(async () => {
      refreshPromise = store.refreshMarketPrices();
    });
    await flushMicrotasks(2);

    // Canlı Binance yanıtı havadayken +1,5 BTC daha ekle (toplam 2,5 BTC)
    await act(async () => {
      store.recordTrade({
        holdingId: btcId,
        symbol: "BTC",
        name: "Bitcoin",
        assetClass: "CRYPTO",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "1.5",
        unitPrice: "90000",
        currency: "USD",
        fxAtTradeDate: "36.00",
      });
    });

    await act(async () => {
      heldCrypto.resolve(
        jsonResponse([
          { symbol: "BTCUSDT", price: "100000" },
          { symbol: "USDTTRY", price: "36.50" },
        ]),
      );
      await refreshPromise;
    });
    await flushMicrotasks();

    const btc = store.state.holdings.find((h) => h.id === btcId);
    // Elle hesap: canlı TRY birim fiyat = 100000 × 36.50 = 3650000.00 TL; 2.5 × 3650000.00 = 9125000.00 TL
    expect(btc?.quantity).toBe("2.50000000");
    expect(btc?.marketValueTry).toBe("9125000.00");
    expect(btc?.priceAsOf).toBe("2026-12-16T17:00:00.000Z");
  });

  it("4c: EUR kurlu varlıkta uçuşta adet 2 -> 5 olunca adet × fiyat × EUR/TRY (yalnızca bir kez) uygulanır", async () => {
    const t0 = "2026-12-16T16:55:00.000Z";
    const t1 = "2026-12-16T16:59:00.000Z";
    let holdNext = false;
    const held = createDeferred<Response>();

    const eurPayload = (lastPrice: string, eurTry: string, asOf: string) => ({
      configured: true,
      fx: { usdTry: "36.00", eurTry, asOf },
      assets: [
        {
          symbol: "SXRV",
          market: "US",
          currency: "EUR",
          lastPrice,
          priceSource: "yahoo",
          priceAsOf: asOf,
          staleSince: null,
        },
      ],
      updatedAt: asOf,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (holdNext) {
          holdNext = false;
          return held.promise;
        }
        return jsonResponse(eurPayload("120.00", "39.00", t0));
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    await mountStore((s) => {
      store = s;
    });

    let eurId = "";
    await act(async () => {
      eurId = store.recordTrade(
        {
          symbol: "SXRV",
          name: "iShares NASDAQ 100 EUR",
          assetClass: "US_EQUITY",
          side: "buy",
          tradeDate: "2026-12-16",
          quantity: "2",
          unitPrice: "100",
          currency: "EUR",
          fxAtTradeDate: "39.00",
        },
        { clearDemoFirst: true },
      ).id;
    });
    await flushMicrotasks();

    holdNext = true;
    let refreshPromise!: Promise<void>;
    await act(async () => {
      refreshPromise = store.refreshMarketPrices();
    });

    await act(async () => {
      store.recordTrade({
        holdingId: eurId,
        symbol: "SXRV",
        name: "iShares NASDAQ 100 EUR",
        assetClass: "US_EQUITY",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "3",
        unitPrice: "100",
        currency: "EUR",
        fxAtTradeDate: "39.00",
      });
    });

    await act(async () => {
      held.resolve(jsonResponse(eurPayload("125.50", "40.00", t1)));
      await refreshPromise;
    });
    await flushMicrotasks();

    const eurHolding = store.state.holdings.find((h) => h.id === eurId);
    // Elle hesap: 5 × 125.50 × 40.00 = 25100.00 TL (EUR kuru iki kez çarpılsaydı 1004000.00 TL olurdu)
    expect(eurHolding?.quantity).toBe("5.00000000");
    expect(eurHolding?.marketValueTry).toBe("25100.00");
    expect(eurHolding?.priceAsOf).toBe(t1);
  });
});
