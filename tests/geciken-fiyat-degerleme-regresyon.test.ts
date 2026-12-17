// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { toDecimal } from "@/core/finance";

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

function makeAftPayload(lastPrice: string, priceAsOf: string, usdTry = "36.00") {
  return {
    configured: true,
    fx: { usdTry, eurTry: "39.00", asOf: priceAsOf },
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

describe("QA-16-AFT-R1 · Geciken piyasa fiyatı değerleme ve F5 kalıcılık regresyonu", () => {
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
    await flushMicrotasks(2);
    return root;
  }

  async function flushMicrotasks(rounds = 4): Promise<void> {
    for (let i = 0; i < rounds; i += 1) {
      await act(async () => {
        await Promise.resolve();
      });
    }
  }

  it("1 AFT alış + uçuşta +499 alış + geciken 0,79442 yanıtı: 397,21 TL, +2,21 TL K/Z, kalıcılık ve F5", async () => {
    const t0 = "2026-12-16T14:00:00.000Z";
    const t1 = "2026-12-16T15:00:00.000Z";
    let fetchMode: "init" | "hold-race" | "hold-reload" = "init";
    let raceFetchCount = 0;
    const heldRace = createDeferred<Response>();
    const heldReload = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (fetchMode === "init") {
          return jsonResponse(makeAftPayload("0.79000", t0));
        }
        if (fetchMode === "hold-race") {
          raceFetchCount += 1;
          return heldRace.promise;
        }
        return heldReload.promise;
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    const root1 = await mountStore((s) => {
      store = s;
    });

    let createdId = "";
    await act(async () => {
      createdId = store.recordTrade(
        {
          symbol: "AFT",
          name: "Ak Portföy Yeni Teknolojiler",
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
      ).id;
    });
    await flushMicrotasks();

    // Yenilemeyi başlat ve ağ yanıtını havada beklet
    fetchMode = "hold-race";
    let refreshPromise!: Promise<void>;
    await act(async () => {
      refreshPromise = store.refreshMarketPrices();
    });
    expect(raceFetchCount).toBe(1);

    // Yanıt havadayken aynı kayda 499 pay daha 0,79 TL'den ekle
    await act(async () => {
      store.recordTrade({
        holdingId: createdId,
        symbol: "AFT",
        name: "Ak Portföy Yeni Teknolojiler",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "499",
        unitPrice: "0.79",
        currency: "TRY",
        fxAtTradeDate: "36.00",
      });
    });

    // Geçici işlem tahmini onaylanmış piyasa fiyatı (priceAsOf) taşımamalı
    const pendingAft = store.state.holdings.find((h) => h.id === createdId);
    expect(pendingAft?.quantity).toBe("500.00000000");
    expect(pendingAft?.costTry).toBe("395.00");
    expect(pendingAft?.priceAsOf).toBeNull();

    // Geciken 0,79442 TL yanıtını serbest bırak — tek yanıtla doğru sonuca ulaşmalı
    await act(async () => {
      heldRace.resolve(jsonResponse(makeAftPayload("0.79442", t1)));
      await refreshPromise;
    });
    await flushMicrotasks();

    // İkinci bir ağ yanıtı ilk hatayı gizlememiş olmalı
    expect(raceFetchCount).toBe(1);

    const aft = store.state.holdings.find((h) => h.id === createdId);
    expect(aft).toBeDefined();
    expect(aft!.quantity).toBe("500.00000000");
    expect(aft!.trades).toHaveLength(2);
    expect(aft!.costTry).toBe("395.00");
    expect(aft!.marketValueTry).toBe("397.21");
    expect(toDecimal(aft!.marketValueTry).minus(toDecimal(aft!.costTry)).toFixed(2)).toBe("2.21");
    expect(aft!.priceAsOf).toBe(t1);

    // Yeni ağ yanıtı olmadan yerel depolama doğrulaması
    const rawSaved = window.localStorage.getItem(STORAGE_KEY);
    expect(rawSaved).toBeTruthy();
    const persisted = JSON.parse(rawSaved!) as StoredAppState;
    const savedAft = persisted.holdings.find((h) => h.id === createdId);
    expect(savedAft?.marketValueTry).toBe("397.21");
    expect(savedAft?.costTry).toBe("395.00");
    expect(savedAft?.trades).toHaveLength(2);
    expect(savedAft?.priceAsOf).toBe(t1);

    // F5 simülasyonu: yeniden mount et, yeni ağ yanıtı GELMEDEN önce kalıcı durumu doğrula
    await act(async () => {
      root1.unmount();
    });
    roots.length = 0;

    fetchMode = "hold-reload";
    let reloadedStore!: ReturnType<typeof usePortfolioStore>;
    await mountStore((s) => {
      reloadedStore = s;
    });

    const reloadedAft = reloadedStore.state.holdings.find((h) => h.id === createdId);
    expect(reloadedAft?.quantity).toBe("500.00000000");
    expect(reloadedAft?.trades).toHaveLength(2);
    expect(reloadedAft?.costTry).toBe("395.00");
    expect(reloadedAft?.marketValueTry).toBe("397.21");
    expect(reloadedAft?.priceAsOf).toBe(t1);

    await act(async () => {
      heldReload.resolve(jsonResponse(makeAftPayload("0.79442", t1)));
      await Promise.resolve();
    });
    await flushMicrotasks();
  });

  it("uçuşta adet azalması (500 -> 3 pay AFT) ve USD varlık adet artışı (2 -> 12 VOO)", async () => {
    const t0 = "2026-12-16T14:00:00.000Z";
    const t1 = "2026-12-16T15:00:00.000Z";
    let holdNext = false;
    const held = createDeferred<Response>();

    const dualPayload = (asOf: string) => ({
      configured: true,
      fx: { usdTry: "36.00", eurTry: "39.00", asOf },
      assets: [
        {
          symbol: "AFT",
          market: "TEFAS",
          currency: "TRY",
          lastPrice: "0.79442",
          priceSource: "tefas",
          priceAsOf: asOf,
          staleSince: null,
        },
        {
          symbol: "VOO",
          market: "US",
          currency: "USD",
          lastPrice: "550",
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
        return jsonResponse(dualPayload(t0));
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    await mountStore((s) => {
      store = s;
    });

    let aftId = "";
    let vooId = "";
    await act(async () => {
      aftId = store.recordTrade(
        {
          symbol: "AFT",
          name: "AFT",
          assetClass: "FUND",
          subType: "MENKUL_KIYMET",
          side: "buy",
          tradeDate: "2026-12-16",
          quantity: "500",
          unitPrice: "0.79",
          currency: "TRY",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      ).id;
      vooId = store.recordTrade({
        symbol: "VOO",
        name: "VOO",
        assetClass: "US_EQUITY",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "2",
        unitPrice: "500",
        currency: "USD",
        fxAtTradeDate: "34.00",
      }).id;
    });
    await flushMicrotasks();

    holdNext = true;
    let refreshPromise!: Promise<void>;
    await act(async () => {
      refreshPromise = store.refreshMarketPrices();
    });

    await act(async () => {
      store.recordTrade({
        holdingId: aftId,
        symbol: "AFT",
        name: "AFT",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        side: "sell",
        tradeDate: "2026-12-16",
        quantity: "497",
        unitPrice: "0.80",
        currency: "TRY",
        fxAtTradeDate: "36.00",
      });
      store.recordTrade({
        holdingId: vooId,
        symbol: "VOO",
        name: "VOO",
        assetClass: "US_EQUITY",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "10",
        unitPrice: "500",
        currency: "USD",
        fxAtTradeDate: "34.00",
      });
    });

    await act(async () => {
      held.resolve(jsonResponse(dualPayload(t1)));
      await refreshPromise;
    });
    await flushMicrotasks();

    const aft = store.state.holdings.find((h) => h.id === aftId);
    const voo = store.state.holdings.find((h) => h.id === vooId);
    expect(aft?.quantity).toBe("3.00000000");
    expect(aft?.marketValueTry).toBe("2.38");
    expect(voo?.quantity).toBe("12.00000000");
    expect(voo?.marketValueTry).toBe("237600.00");
    expect(voo?.costTry).toBe("204000.00");
    expect(voo?.trades).toHaveLength(2);
  });
});
