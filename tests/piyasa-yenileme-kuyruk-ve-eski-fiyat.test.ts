// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function aftPayload(lastPrice: string, priceAsOf: string, extraAssets: unknown[] = []) {
  return {
    configured: true,
    fx: { usdTry: "36.00", eurTry: "39.00", asOf: priceAsOf },
    assets: [
      {
        symbol: "AFT",
        market: "TEFAS",
        currency: "TRY",
        lastPrice,
        priceSource: "tefas",
        priceAsOf,
        staleSince: null,
      },
      ...extraAssets,
    ],
    updatedAt: priceAsOf,
  };
}

describe("QA-16-AFT-R1-EK · Altıncı tur sonrası güvenli kuyruk devamı, hata koruması ve unmount temizliği", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    // 16.12.2026 Çarşamba 20:00 İstanbul (17:00Z): testteki 16.12 fiyatlarıyla aynı İstanbul günü ve TEFAS yayın penceresi dışı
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

  it("altıncı tur öncesinde eklenen yedinci yenileme kaybolmaz, loading=false olur, kilit açılır ve trafik durur", async () => {
    let stage: "init" | "chain" | "after" = "init";
    let chainCallCount = 0;
    let inFlight = 0;
    let maxParallel = 0;
    const barriers: Array<Deferred<Response>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (stage === "init") {
          return jsonResponse(aftPayload("0.79000", "2026-12-16T14:00:00.000Z"));
        }
        if (stage === "after") {
          return jsonResponse(aftPayload("0.81000", "2026-12-16T15:10:00.000Z"));
        }
        inFlight += 1;
        maxParallel = Math.max(maxParallel, inFlight);
        const idx = chainCallCount;
        chainCallCount += 1;
        const d = createDeferred<Response>();
        barriers[idx] = d;
        try {
          return await d.promise;
        } finally {
          inFlight -= 1;
        }
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    await mountStore((s) => {
      store = s;
    });

    let aftId = "";
    await act(async () => {
      aftId = store.recordTrade(
        {
          symbol: "AFT",
          name: "AFT",
          assetClass: "FUND",
          subType: "MENKUL_KIYMET",
          side: "buy",
          tradeDate: "2026-12-16",
          quantity: "100",
          unitPrice: "0.79",
          currency: "TRY",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      ).id;
    });
    await flushMicrotasks();

    stage = "chain";
    let firstPromise!: Promise<void>;
    await act(async () => {
      firstPromise = store.refreshMarketPrices();
    });
    expect(chainCallCount).toBe(1);

    for (let pass = 1; pass <= 6; pass += 1) {
      await act(async () => {
        void store.refreshMarketPrices();
      });
      const minute = String(pass).padStart(2, "0");
      await act(async () => {
        barriers[pass - 1].resolve(
          jsonResponse(aftPayload(`0.7900${pass}`, `2026-12-16T15:${minute}:00.000Z`)),
        );
      });
      await flushMicrotasks(6);
    }

    expect(chainCallCount).toBe(7);
    await act(async () => {
      barriers[6].resolve(jsonResponse(aftPayload("0.80000", "2026-12-16T15:07:00.000Z")));
      await firstPromise;
    });
    await flushMicrotasks(8);

    expect(chainCallCount).toBe(7);
    expect(maxParallel).toBe(1);
    expect(store.marketSyncInfo.loading).toBe(false);
    const aft = store.state.holdings.find((h) => h.id === aftId);
    expect(aft?.marketValueTry).toBe("80.00");
    expect(aft?.priceAsOf).toBe("2026-12-16T15:07:00.000Z");

    stage = "after";
    await act(async () => {
      await store.refreshMarketPrices();
    });
    await flushMicrotasks();
    expect(store.state.holdings.find((h) => h.id === aftId)?.marketValueTry).toBe("81.00");
  });

  it("ilk tur ağ hatasında kuyrukta bekleyen farklı geçerli hedef (VOO) kaybolmaz ve unmount bekleyen devamı iptal eder", async () => {
    let mode: "init" | "fail-first" | "live" | "unmount-hold" = "init";
    let unmountFetchCount = 0;
    const heldFirst = createDeferred<Response>();
    const heldUnmount = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (mode === "init") {
          return jsonResponse(aftPayload("0.79442", "2026-12-16T14:00:00.000Z"));
        }
        if (mode === "fail-first") {
          mode = "live";
          return await heldFirst.promise;
        }
        if (mode === "unmount-hold") {
          if (url === "/api/market-prices") {
            unmountFetchCount += 1;
            return await heldUnmount.promise;
          }
          return jsonResponse({ found: false });
        }
        return jsonResponse(
          aftPayload("0.79442", "2026-12-16T15:00:00.000Z", [
            {
              symbol: "VOO",
              market: "US",
              currency: "USD",
              lastPrice: "550",
              priceSource: "yahoo",
              priceAsOf: "2026-12-16T15:00:00.000Z",
              staleSince: null,
            },
          ]),
        );
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    const root = await mountStore((s) => {
      store = s;
    });

    await act(async () => {
      store.recordTrade(
        {
          symbol: "AFT",
          name: "AFT",
          assetClass: "FUND",
          subType: "MENKUL_KIYMET",
          side: "buy",
          tradeDate: "2026-12-16",
          quantity: "1",
          unitPrice: "0.79",
          currency: "TRY",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      );
    });
    await flushMicrotasks();

    mode = "fail-first";
    let firstRefresh!: Promise<void>;
    await act(async () => {
      firstRefresh = store.refreshMarketPrices();
    });

    await act(async () => {
      store.recordTrade({
        symbol: "VOO",
        name: "VOO",
        assetClass: "US_EQUITY",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "12",
        unitPrice: "500",
        currency: "USD",
        fxAtTradeDate: "34.00",
      });
    });

    await act(async () => {
      heldFirst.reject(new Error("Geçici ağ hatası"));
      await firstRefresh;
    });
    await flushMicrotasks(8);

    const voo = store.state.holdings.find((h) => h.symbol === "VOO");
    expect(voo?.marketValueTry).toBe("237600.00");
    expect(voo?.priceAsOf).toBe("2026-12-16T15:00:00.000Z");
    expect(store.marketSyncInfo.loading).toBe(false);

    // Unmount sırasında bekleyen devam isteği başlatılmamalı
    mode = "unmount-hold";
    await act(async () => {
      void store.refreshMarketPrices();
      void store.refreshMarketPrices();
    });
    await act(async () => {
      root.unmount();
    });
    roots.length = 0;
    await act(async () => {
      heldUnmount.resolve(jsonResponse(aftPayload("0.80000", "2026-12-16T15:05:00.000Z")));
    });
    await flushMicrotasks(6);
    expect(unmountFetchCount).toBe(1);
  });
});
