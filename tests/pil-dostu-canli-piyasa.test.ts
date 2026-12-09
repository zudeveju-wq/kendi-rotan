// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCryptoLiveFeed } from "@/components/charts/useCryptoLiveFeed";
import { usePortfolioChartFeed } from "@/components/charts/usePortfolioChartFeed";
import {
  installVisibleMarketRefresh,
  LIVE_MARKET_INTERVAL_MS,
  MARKET_RESUME_COOLDOWN_MS,
} from "@/components/dashboard/clientLiveMarketSync";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  closed = false;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  close() {
    this.closed = true;
    this.onclose?.();
  }
}

function PortfolioFeedProbe({ holdings }: { holdings: HoldingRecord[] }) {
  const feed = usePortfolioChartFeed(holdings, "35.00", null);
  return createElement("div", { "data-testid": "feed-status" }, feed.cryptoFeed.status);
}

function DirectCryptoProbe({ enabled }: { enabled: boolean }) {
  const feed = useCryptoLiveFeed("35.00", "BTCUSDT", enabled);
  return createElement("div", { "data-testid": "crypto-status" }, feed.status);
}

describe("Pil Dostu Canli Piyasa ve WebSocket Disiplini", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    container?.remove();
    container = null;
    MockWebSocket.instances = [];
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("portfoyde hic kripto varlik yokken Binance WebSocket hic acilmaz", () => {
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ found: false }), { status: 200 })));

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const bistOnly: HoldingRecord[] = [
      {
        id: "h-1",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10",
        costTry: "3000.00",
        marketValueTry: "3100.00",
      },
    ];

    act(() => {
      root?.render(createElement(PortfolioFeedProbe, { holdings: [] }));
    });
    expect(MockWebSocket.instances).toHaveLength(0);

    act(() => {
      root?.render(createElement(PortfolioFeedProbe, { holdings: bistOnly }));
    });
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it("son kripto varlik silindiginde acik WebSocket hemen kapatilir", () => {
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ found: false }), { status: 200 })));

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const withCrypto: HoldingRecord[] = [
      {
        id: "btc-1",
        symbol: "BTC",
        name: "Bitcoin",
        assetClass: "CRYPTO",
        currency: "USD",
        quantity: "0.5",
        costTry: "500000.00",
        marketValueTry: "550000.00",
      },
    ];

    act(() => {
      root?.render(createElement(PortfolioFeedProbe, { holdings: withCrypto }));
    });
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0]?.closed).toBe(false);

    act(() => {
      root?.render(createElement(PortfolioFeedProbe, { holdings: [] }));
    });
    expect(MockWebSocket.instances[0]?.closed).toBe(true);
  });

  it("document.hidden gecisinde WebSocket kapanir ve on plana donuste tekrar baglanir", () => {
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(createElement(DirectCryptoProbe, { enabled: true }));
    });
    expect(MockWebSocket.instances).toHaveLength(1);
    const firstSocket = MockWebSocket.instances[0]!;

    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(firstSocket.closed).toBe(true);

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1]?.closed).toBe(false);
  });

  it("arka planda polling durur, on plana donuste 60s cooldown korunur", () => {
    vi.useFakeTimers();
    let nowMs = 1_000_000;
    let lastSuccessMs: number | null = nowMs;
    const refresh = vi.fn(() => {
      lastSuccessMs = nowMs;
    });

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });

    const cleanup = installVisibleMarketRefresh(refresh, {
      cooldownMs: MARKET_RESUME_COOLDOWN_MS,
      getLastSuccessAtMs: () => lastSuccessMs,
      nowMs: () => nowMs,
    });

    // Arka plana gecis -> interval durur
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));

    nowMs += LIVE_MARKET_INTERVAL_MS + 5_000;
    vi.advanceTimersByTime(LIVE_MARKET_INTERVAL_MS + 5_000);
    expect(refresh).toHaveBeenCalledTimes(0);

    // 20 saniye sonra on plana donus (son basaridan beri 20s gecmis olsun -> cooldown engeli)
    lastSuccessMs = nowMs - 20_000;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(refresh).toHaveBeenCalledTimes(0);

    // 65 saniye sonra tekrar arka plandan on plana donus -> yenileme tetiklenir
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    nowMs += 65_000;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(refresh).toHaveBeenCalledTimes(1);

    cleanup();
  });
});
