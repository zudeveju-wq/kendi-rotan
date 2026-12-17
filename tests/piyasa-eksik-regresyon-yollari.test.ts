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

function aftPayload(lastPrice: string, priceAsOf: string) {
  return {
    configured: true,
    fx: { usdTry: "36.00", eurTry: "40.00", asOf: priceAsOf },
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
    ],
    updatedAt: priceAsOf,
  };
}

describe("QA-16-AFT-R1-EK-R2 · Eksik regresyon yolları (işlem düzenleme ve silme)", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    // 16.12.2026 Çarşamba 20:00 İstanbul (17:00Z): 16.12 fiyatlarıyla aynı İstanbul günü, TEFAS penceresi dışı, ABD seansı açık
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

  it("4a-1: uçuşta updateTradeInHolding (adet 100 -> 500) priceAsOf=null yapar, 14:59Z reddedilir, 15:01Z ile 397,21 TL yazılır", async () => {
    const tConfirmed = "2026-12-16T15:00:00.000Z";
    const tStale = "2026-12-16T14:59:00.000Z";
    const tFresh = "2026-12-16T15:01:00.000Z";
    let mode: "init" | "race" = "init";
    let raceCall = 0;
    const heldStale = createDeferred<Response>();
    const heldFresh = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (mode === "init") {
          return jsonResponse(aftPayload("0.79442", tConfirmed));
        }
        raceCall += 1;
        return raceCall === 1 ? heldStale.promise : heldFresh.promise;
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

    const initialAft = store.state.holdings.find((h) => h.id === aftId)!;
    const tradeId = initialAft.trades![0].id;
    expect(initialAft.priceAsOf).toBe(tConfirmed);

    mode = "race";
    let refreshPromise!: Promise<void>;
    await act(async () => {
      refreshPromise = store.refreshMarketPrices();
    });

    await act(async () => {
      store.updateTrade(aftId, tradeId, { quantity: "500" });
    });

    const afterEdit = store.state.holdings.find((h) => h.id === aftId);
    // Elle hesap: 100 pay onaylı değer = 79.44 TL -> geçici tahmin 79.44 / 100 × 500 = 397.20 TL
    expect(afterEdit?.quantity).toBe("500.00000000");
    expect(afterEdit?.marketValueTry).toBe("397.20");
    expect(afterEdit?.priceAsOf).toBeNull();

    // 14:59Z eski yanıt onaylı 15:00Z tabanından küçük olduğu için reddedilir
    await act(async () => {
      heldStale.resolve(jsonResponse(aftPayload("0.70000", tStale)));
    });
    await flushMicrotasks(6);

    const afterStale = store.state.holdings.find((h) => h.id === aftId);
    // Elle hesap: 14:59Z reddedilir; geçici tahmin 397.20 TL korunur (500 × 0.70 = 350.00 TL yazılmaz)
    expect(afterStale?.marketValueTry).toBe("397.20");
    expect(afterStale?.priceAsOf).toBeNull();

    // 15:01Z yeni yanıt güncel adet (500) × ham fiyat (0.79442) ile değerlenir
    await act(async () => {
      heldFresh.resolve(jsonResponse(aftPayload("0.79442", tFresh)));
      await refreshPromise;
    });
    await flushMicrotasks();

    const finalAft = store.state.holdings.find((h) => h.id === aftId);
    // Elle hesap: 500 × 0.79442 = 397.21 TL
    expect(finalAft?.quantity).toBe("500.00000000");
    expect(finalAft?.marketValueTry).toBe("397.21");
    expect(finalAft?.priceAsOf).toBe(tFresh);
  });

  it("4a-2: uçuşta deleteTradeFromHolding (500 -> 200 pay) priceAsOf=null yapar, 14:59Z reddedilir, 15:01Z ile 162,47 TL yazılır", async () => {
    const tConfirmed = "2026-12-16T15:00:00.000Z";
    const tStale = "2026-12-16T14:59:00.000Z";
    const tFresh = "2026-12-16T15:01:00.000Z";
    let mode: "init" | "race" = "init";
    let raceCall = 0;
    const heldStale = createDeferred<Response>();
    const heldFresh = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (mode === "init") {
          return jsonResponse(aftPayload("0.79442", tConfirmed));
        }
        raceCall += 1;
        return raceCall === 1 ? heldStale.promise : heldFresh.promise;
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
          quantity: "200",
          unitPrice: "0.79",
          currency: "TRY",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      ).id;
      store.recordTrade({
        holdingId: aftId,
        symbol: "AFT",
        name: "AFT",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "300",
        unitPrice: "0.79",
        currency: "TRY",
        fxAtTradeDate: "36.00",
      });
    });
    await flushMicrotasks();

    const initialAft = store.state.holdings.find((h) => h.id === aftId)!;
    const secondTradeId = initialAft.trades![1].id;
    expect(initialAft.quantity).toBe("500.00000000");
    expect(initialAft.priceAsOf).toBe(tConfirmed);

    mode = "race";
    let refreshPromise!: Promise<void>;
    await act(async () => {
      refreshPromise = store.refreshMarketPrices();
    });

    await act(async () => {
      store.deleteTrade(aftId, secondTradeId);
    });

    const afterDelete = store.state.holdings.find((h) => h.id === aftId);
    // Elle hesap: 500 pay onaylı değer = 397.21 TL -> geçici tahmin 397.21 / 500 × 200 = 158.884 -> 158.88 TL
    expect(afterDelete?.quantity).toBe("200.00000000");
    expect(afterDelete?.marketValueTry).toBe("158.88");
    expect(afterDelete?.priceAsOf).toBeNull();

    // 14:59Z eski yanıt onaylı 15:00Z tabanından küçük olduğu için reddedilir
    await act(async () => {
      heldStale.resolve(jsonResponse(aftPayload("0.70000", tStale)));
    });
    await flushMicrotasks(6);

    const afterStale = store.state.holdings.find((h) => h.id === aftId);
    // Elle hesap: 14:59Z reddedilir; geçici tahmin 158.88 TL korunur (200 × 0.70 = 140.00 TL yazılmaz)
    expect(afterStale?.marketValueTry).toBe("158.88");
    expect(afterStale?.priceAsOf).toBeNull();

    // 15:01Z yeni yanıt güncel adet (200) × ham fiyat (0.81234) ile değerlenir
    await act(async () => {
      heldFresh.resolve(jsonResponse(aftPayload("0.81234", tFresh)));
      await refreshPromise;
    });
    await flushMicrotasks();

    const finalAft = store.state.holdings.find((h) => h.id === aftId);
    // Elle hesap: 200 × 0.81234 = 162.468 -> ROUND_HALF_UP = 162.47 TL
    expect(finalAft?.quantity).toBe("200.00000000");
    expect(finalAft?.marketValueTry).toBe("162.47");
    expect(finalAft?.priceAsOf).toBe(tFresh);
  });
});
