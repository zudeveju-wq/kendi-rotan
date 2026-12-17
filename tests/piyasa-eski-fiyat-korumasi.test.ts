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

function aftPayload(lastPrice: string, priceAsOf: string | null) {
  return {
    configured: true,
    fx: { usdTry: "36.00", eurTry: "39.00", asOf: priceAsOf ?? "2026-12-16T15:00:00.000Z" },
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
    updatedAt: priceAsOf ?? "2026-12-16T15:00:00.000Z",
  };
}

describe("QA-16-AFT-R1-EK · Adet değişiminde (işlem ve toplu giriş) eski/geçersiz tarihli fiyat reddi", () => {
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

  it("15:00Z onaylı fiyattan sonra uçuşta +499 eklenince 14:59Z eski fiyat reddedilir, 15:01Z ile 397,21 TL kalıcılaşır", async () => {
    const tConfirmed = "2026-12-16T15:00:00.000Z";
    const tStale = "2026-12-16T14:59:00.000Z";
    const tFresh = "2026-12-16T15:01:00.000Z";
    let mode: "init" | "race" | "reload" = "init";
    let raceCall = 0;
    const heldStale = createDeferred<Response>();
    const heldFresh = createDeferred<Response>();
    const heldReload = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("symbol=")) {
          return jsonResponse({ found: false });
        }
        if (mode === "init") {
          return jsonResponse(aftPayload("0.79442", tConfirmed));
        }
        if (mode === "race") {
          raceCall += 1;
          return raceCall === 1 ? heldStale.promise : heldFresh.promise;
        }
        return heldReload.promise;
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    const root1 = await mountStore((s) => {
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
          quantity: "1",
          unitPrice: "0.79",
          currency: "TRY",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      ).id;
    });
    await flushMicrotasks();
    expect(store.state.holdings.find((h) => h.id === aftId)?.priceAsOf).toBe(tConfirmed);

    mode = "race";
    let firstRefresh!: Promise<void>;
    await act(async () => {
      firstRefresh = store.refreshMarketPrices();
    });

    await act(async () => {
      store.recordTrade({
        holdingId: aftId,
        symbol: "AFT",
        name: "AFT",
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

    await act(async () => {
      heldStale.resolve(jsonResponse(aftPayload("0.70000", tStale)));
    });
    await flushMicrotasks(6);

    const afterStale = store.state.holdings.find((h) => h.id === aftId);
    expect(afterStale?.marketValueTry).toBe("395.00");
    expect(afterStale?.priceAsOf).toBeNull();
    expect(raceCall).toBe(2);

    await act(async () => {
      heldFresh.resolve(jsonResponse(aftPayload("0.79442", tFresh)));
      await firstRefresh;
    });
    await flushMicrotasks();

    const finalAft = store.state.holdings.find((h) => h.id === aftId);
    expect(finalAft?.quantity).toBe("500.00000000");
    expect(finalAft?.trades).toHaveLength(2);
    expect(finalAft?.costTry).toBe("395.00");
    expect(finalAft?.marketValueTry).toBe("397.21");
    expect(toDecimal(finalAft!.marketValueTry).minus(toDecimal(finalAft!.costTry)).toFixed(2)).toBe("2.21");
    expect(finalAft?.priceAsOf).toBe(tFresh);

    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as StoredAppState;
    expect(persisted.holdings.find((h) => h.id === aftId)?.marketValueTry).toBe("397.21");

    await act(async () => {
      root1.unmount();
    });
    roots.length = 0;

    mode = "reload";
    let reloadedStore!: ReturnType<typeof usePortfolioStore>;
    await mountStore((s) => {
      reloadedStore = s;
    });
    const reloadedAft = reloadedStore.state.holdings.find((h) => h.id === aftId);
    expect(reloadedAft?.marketValueTry).toBe("397.21");
    expect(reloadedAft?.costTry).toBe("395.00");
    expect(reloadedAft?.trades).toHaveLength(2);
    expect(reloadedAft?.priceAsOf).toBe(tFresh);

    await act(async () => {
      heldReload.resolve(jsonResponse(aftPayload("0.79442", tFresh)));
    });
    await flushMicrotasks();
  });

  it("toplu giriş (addBulkAssets) sonrası eksik/geçersiz tarihli yanıt reddedilir, 15:01Z ile 397,21 TL yazılır", async () => {
    const tConfirmed = "2026-12-16T15:00:00.000Z";
    const tFresh = "2026-12-16T15:01:00.000Z";
    let mode: "init" | "race" = "init";
    let raceCall = 0;
    const heldInvalidDate = createDeferred<Response>();
    const heldFresh = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("symbol=")) {
          return jsonResponse({ found: false });
        }
        if (mode === "init") {
          return jsonResponse(aftPayload("0.79442", tConfirmed));
        }
        raceCall += 1;
        return raceCall === 1 ? heldInvalidDate.promise : heldFresh.promise;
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
          quantity: "1",
          unitPrice: "0.79",
          currency: "TRY",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      ).id;
    });
    await flushMicrotasks();

    mode = "race";
    let firstRefresh!: Promise<void>;
    await act(async () => {
      firstRefresh = store.refreshMarketPrices();
    });

    await act(async () => {
      store.addBulkAssets([
        {
          symbol: "AFT",
          quantity: "499",
          unitPrice: "0.79",
          currency: "TRY",
          tradeDate: "2026-12-16",
          portfolioId: "pf-ana",
          portfolioName: "Ana Portföy",
        },
      ]);
    });

    await act(async () => {
      heldInvalidDate.resolve(jsonResponse(aftPayload("0.70000", null)));
    });
    await flushMicrotasks(6);

    const afterNullDate = store.state.holdings.find((h) => h.id === aftId);
    expect(afterNullDate?.marketValueTry).toBe("395.00");
    expect(afterNullDate?.priceAsOf).toBeNull();
    expect(raceCall).toBe(2);

    await act(async () => {
      heldFresh.resolve(jsonResponse(aftPayload("0.79442", tFresh)));
      await firstRefresh;
    });
    await flushMicrotasks();

    const finalAft = store.state.holdings.find((h) => h.id === aftId);
    expect(finalAft?.marketValueTry).toBe("397.21");
    expect(finalAft?.priceAsOf).toBe(tFresh);
  });
});
