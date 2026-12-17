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

function makePayload(
  assets: Array<{
    symbol: string;
    market: string;
    currency: "TRY" | "USD";
    lastPrice: string;
    priceSource: string;
    priceAsOf: string;
  }>,
  asOf: string,
) {
  return {
    configured: true,
    fx: { usdTry: "36.00", eurTry: "39.00", asOf },
    assets: assets.map((a) => ({ ...a, staleSince: null })),
    updatedAt: asOf,
  };
}

describe("QA-16-AFT-R1 · Yenileme kilidi kuyruklama, toplu giriş, silme ve hata kurtarma", () => {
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

  async function flushMicrotasks(rounds = 4): Promise<void> {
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
    await flushMicrotasks(2);
    return root;
  }

  it("kilit aktifken toplu giriş ve birden fazla varlık değişikliği tek kuyrukta birleşir, hata sonrası kilit açılır", async () => {
    const t0 = "2026-12-16T14:00:00.000Z";
    const t1 = "2026-12-16T15:00:00.000Z";
    let mode: "init" | "hold-first" | "fail-once" | "live" = "init";
    let inFlight = 0;
    let maxParallel = 0;
    const heldFirst = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        inFlight += 1;
        maxParallel = Math.max(maxParallel, inFlight);
        try {
          if (mode === "init") {
            return jsonResponse(
              makePayload(
                [{ symbol: "AFT", market: "TEFAS", currency: "TRY", lastPrice: "0.79442", priceSource: "tefas", priceAsOf: t0 }],
                t0,
              ),
            );
          }
          if (mode === "hold-first") {
            mode = "live";
            return await heldFirst.promise;
          }
          if (mode === "fail-once") {
            mode = "live";
            throw new Error("Ağ bağlantısı kesildi");
          }
          return jsonResponse(
            makePayload(
              [
                { symbol: "AFT", market: "TEFAS", currency: "TRY", lastPrice: "0.79442", priceSource: "tefas", priceAsOf: t1 },
                { symbol: "VOO", market: "US", currency: "USD", lastPrice: "550", priceSource: "yahoo", priceAsOf: t1 },
                { symbol: "THYAO.IS", market: "BIST", currency: "TRY", lastPrice: "310", priceSource: "yahoo", priceAsOf: t1 },
              ],
              t1,
            ),
          );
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
          quantity: "1",
          unitPrice: "0.79",
          currency: "TRY",
          fxAtTradeDate: "36.00",
        },
        { clearDemoFirst: true },
      ).id;
    });
    await flushMicrotasks();

    mode = "hold-first";
    let firstRefresh!: Promise<void>;
    await act(async () => {
      firstRefresh = store.refreshMarketPrices();
    });

    // Kilit aktifken eşzamanlı toplu giriş + ayrı varlık ekleme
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
        {
          symbol: "VOO",
          quantity: "12",
          unitPrice: "500",
          currency: "USD",
          fxAtTradeDate: "34.00",
          tradeDate: "2026-12-16",
          portfolioId: "pf-ana",
          portfolioName: "Ana Portföy",
        },
      ]);
      store.recordTrade({
        symbol: "THYAO",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        side: "buy",
        tradeDate: "2026-12-16",
        quantity: "10",
        unitPrice: "250",
        currency: "TRY",
        fxAtTradeDate: "36.00",
      });
    });

    await act(async () => {
      heldFirst.resolve(
        jsonResponse(
          makePayload(
            [{ symbol: "AFT", market: "TEFAS", currency: "TRY", lastPrice: "0.79442", priceSource: "tefas", priceAsOf: t1 }],
            t1,
          ),
        ),
      );
      await firstRefresh;
    });
    await flushMicrotasks(6);

    // Paralel yarış oluşmamalı (single-flight)
    expect(maxParallel).toBe(1);

    const aft = store.state.holdings.find((h) => h.id === aftId);
    const voo = store.state.holdings.find((h) => h.symbol === "VOO");
    const thyao = store.state.holdings.find((h) => h.symbol === "THYAO");
    expect(aft?.quantity).toBe("500.00000000");
    expect(aft?.marketValueTry).toBe("397.21");
    expect(voo?.marketValueTry).toBe("237600.00");
    expect(voo?.costTry).toBe("204000.00");
    expect(voo?.trades).toHaveLength(1);
    expect(voo?.portfolioId).toBeTruthy();
    expect(thyao?.marketValueTry).toBe("3100.00");
    expect(thyao?.costTry).toBe("2500.00");

    // Ağ hatası mevcut değerleri korur ve kilidi serbest bırakır
    mode = "fail-once";
    await act(async () => {
      await store.refreshMarketPrices();
    });
    await flushMicrotasks();

    expect(store.state.holdings.find((h) => h.id === aftId)?.marketValueTry).toBe("397.21");
    expect(store.state.holdings.find((h) => h.symbol === "VOO")?.marketValueTry).toBe("237600.00");

    await act(async () => {
      await store.refreshMarketPrices();
    });
    await flushMicrotasks();
    expect(store.marketSyncInfo.loading).toBe(false);
    expect(store.state.holdings.find((h) => h.id === aftId)?.marketValueTry).toBe("397.21");
  });

  it("uçuşta silinen ve yeniden oluşturulan kayıt: eski yanıt yeni kaydı ezmez, yeni kayıt fiyatlanır", async () => {
    const t0 = "2026-12-16T14:00:00.000Z";
    const t1 = "2026-12-16T15:00:00.000Z";
    let holdNext = false;
    const held = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (holdNext) {
          holdNext = false;
          return held.promise;
        }
        return jsonResponse(
          makePayload(
            [{ symbol: "AFT", market: "TEFAS", currency: "TRY", lastPrice: "0.79442", priceSource: "tefas", priceAsOf: t1 }],
            t1,
          ),
        );
      }),
    );

    let store!: ReturnType<typeof usePortfolioStore>;
    await mountStore((s) => {
      store = s;
    });

    let oldId = "";
    await act(async () => {
      oldId = store.recordTrade(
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

    holdNext = true;
    let firstRefresh!: Promise<void>;
    await act(async () => {
      firstRefresh = store.refreshMarketPrices();
    });

    let newId = "";
    await act(async () => {
      store.deleteHolding(oldId);
      newId = store.recordTrade({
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
      }).id;
    });

    await act(async () => {
      held.resolve(
        jsonResponse(
          makePayload(
            [{ symbol: "AFT", market: "TEFAS", currency: "TRY", lastPrice: "0.50000", priceSource: "tefas", priceAsOf: t0 }],
            t0,
          ),
        ),
      );
      await firstRefresh;
    });
    await flushMicrotasks(6);

    expect(store.state.holdings.find((h) => h.id === oldId)).toBeUndefined();
    const recreated = store.state.holdings.find((h) => h.id === newId);
    expect(recreated?.quantity).toBe("500.00000000");
    expect(recreated?.marketValueTry).toBe("397.21");
    expect(recreated?.priceAsOf).toBe(t1);
  });
});
