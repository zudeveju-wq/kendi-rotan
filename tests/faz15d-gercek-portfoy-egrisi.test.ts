// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { PortfolioWatchlistChart } from "@/components/charts/PortfolioWatchlistChart";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import {
  buildRealPortfolioHistory,
  portfolioHistoryAssetKey,
  sanitizeSeriesPoints,
  type OhlcPoint,
} from "@/core/finance";

const { chartCreateMock } = vi.hoisted(() => ({ chartCreateMock: vi.fn() }));
vi.mock("lightweight-charts", () => ({
  AreaSeries: "Area", CandlestickSeries: "Candle", LineSeries: "Line",
  ColorType: { Solid: "solid" }, CrosshairMode: { Normal: 0 },
  createChart: (...args: unknown[]) => chartCreateMock(...args),
}));

function pt(time: string | number, close: number): OhlcPoint {
  return { time, open: close, high: close, low: close, close, value: close };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Faz 15D — Gerçek Tarihsel Portföy Değer Eğrisi", () => {
  it("farklı tarihlerde alınmış BIST ve USD kripto varlıklar için alış öncesi 0, alış sonrası gerçek kapanış + USD/TRY kuru ile doğru Decimal toplam üretir", () => {
    const holdings = [
      {
        id: "h-thyao",
        symbol: "THYAO",
        assetClass: "BIST" as const,
        currency: "TRY" as const,
        quantity: "80",
        marketValueTry: "26000.00",
        costTry: "22000.00",
        trades: [
          { side: "buy" as const, tradeDate: "2026-11-10", quantity: "100" },
          { side: "sell" as const, tradeDate: "2026-11-20", quantity: "20" },
        ],
      },
      {
        id: "h-btc",
        symbol: "BTC",
        assetClass: "CRYPTO" as const,
        currency: "USD" as const,
        quantity: "0.5",
        marketValueTry: "1800000.00",
        costTry: "1500000.00",
        tradeDate: "2026-11-15",
      },
    ];

    const priceHistories = {
      [portfolioHistoryAssetKey("BIST", "THYAO.IS")]: [
        pt("2026-11-05", 280),
        pt("2026-11-10", 300),
        pt("2026-11-15", 310),
        pt("2026-11-20", 320),
      ],
      [portfolioHistoryAssetKey("CRYPTO", "BTCUSDT")]: [
        pt("2026-11-05", 85000),
        pt("2026-11-10", 88000),
        pt("2026-11-15", 90000),
        pt("2026-11-20", 95000),
      ],
    };

    // 2026-11-20 için USD/TRY kapanışı yok -> en yakın önceki gün (2026-11-15 = 35.00) fallback'i kullanılmalı
    const usdTryHistory = [
      pt("2026-11-05", 34.0),
      pt("2026-11-15", 35.0),
    ];

    const series = buildRealPortfolioHistory({
      holdings,
      priceHistories,
      usdTryHistory,
      currentUsdTryRate: "36.00",
      currentPortfolioTry: "1826000.00",
      displayCurrency: "TRY",
      todayIsoDate: "2026-11-25",
    });

    // 2026-11-05: iki varlık da alınmamış -> 0
    expect(series[0]).toMatchObject({ time: "2026-11-05", close: 0 });
    // 2026-11-10: yalnızca THYAO (100 * 300 = 30000), BTC henüz alınmamış (0)
    expect(series[1]).toMatchObject({ time: "2026-11-10", close: 30000 });
    // 2026-11-15: THYAO (100 * 310 = 31000) + BTC (0.5 * 90000 * 35 = 1575000) = 1606000
    expect(series[2]).toMatchObject({ time: "2026-11-15", close: 1606000 });
    // 2026-11-20: THYAO kısmi satış sonrası (80 * 320 = 25600) + BTC (0.5 * 95000 * 35 = 1662500) = 1688100
    expect(series[3]).toMatchObject({ time: "2026-11-20", close: 1688100 });
    // Son nokta (bugün): canlı Toplam Net Varlık ile tutarlı
    expect(series[4]).toMatchObject({ time: "2026-11-25", close: 1826000 });

    // Sentetik doğrusal/düz çizgi değil: gerçek sıçramaları yansıtır
    expect(series[1]!.close).not.toBe(series[2]!.close);
  });

  it("BIST tarih stringi ile kripto Unix saniyesi karışınca tek tip, benzersiz ve kesin artan zaman ekseni üretir", () => {
    const cryptoSec = 1762732800;
    const sameDaySec = Math.floor(Date.parse("2026-11-10T00:00:00Z") / 1000);
    const series = buildRealPortfolioHistory({
      holdings: [
        {
          id: "h-thyao",
          symbol: "THYAO",
          assetClass: "BIST" as const,
          currency: "TRY" as const,
          quantity: "10",
          marketValueTry: "3200.00",
          costTry: "3000.00",
          tradeDate: "2025-01-01",
        },
        {
          id: "h-btc",
          symbol: "BTC",
          assetClass: "CRYPTO" as const,
          currency: "USD" as const,
          quantity: "0.5",
          marketValueTry: "1800000.00",
          costTry: "1500000.00",
          tradeDate: "2025-01-01",
        },
      ],
      priceHistories: {
        [portfolioHistoryAssetKey("BIST", "THYAO.IS")]: [
          pt("2026-11-10", 300),
          pt("2026-11-12", 310),
        ],
        [portfolioHistoryAssetKey("CRYPTO", "BTCUSDT")]: [
          pt(cryptoSec, 90000),
          pt(cryptoSec, 91000),
          pt(sameDaySec, 92000),
        ],
      },
      usdTryHistory: [pt("2026-11-10", 36)],
      currentUsdTryRate: "36.00",
      currentPortfolioTry: "1826000.126",
      displayCurrency: "TRY",
      todayIsoDate: "2026-11-20",
    });

    const todaySec = Math.floor(Date.parse("2026-11-20T00:00:00Z") / 1000);
    const times = series.map((point) => point.time);
    expect(times).toEqual([
      cryptoSec,
      sameDaySec,
      Math.floor(Date.parse("2026-11-12T00:00:00Z") / 1000),
      todaySec,
    ]);
    expect(new Set(times.map((time) => typeof time)).size).toBe(1);
    expect(times.every((time) => typeof time === "number")).toBe(true);
    expect(new Set(times).size).toBe(times.length);
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i] as number).toBeGreaterThan(times[i - 1] as number);
    }
    expect(series[series.length - 1]).toMatchObject({ time: todaySec, close: 1826000.13 });
  });

  it("tarihçesi gelmeyen varlıkta Poka-Yoke fallback portföyü sıfıra düşürmez", () => {
    const holdings = [
      {
        id: "h-manual",
        symbol: "OZEL-FON",
        assetClass: "FUND" as const,
        currency: "TRY" as const,
        quantity: "100",
        marketValueTry: "45000.00",
        costTry: "40000.00",
        tradeDate: "2026-11-01",
      },
      {
        id: "h-bist",
        symbol: "ASELS",
        assetClass: "BIST" as const,
        currency: "TRY" as const,
        quantity: "10",
        marketValueTry: "750.00",
        costTry: "700.00",
        tradeDate: "2026-11-01",
      },
    ];

    const series = buildRealPortfolioHistory({
      holdings,
      priceHistories: {
        // OZEL-FON tarihçesi yok (boş / API hatası), yalnızca ASELS var
        [portfolioHistoryAssetKey("BIST", "ASELS.IS")]: [
          pt("2026-11-10", 70),
          pt("2026-11-15", 72),
        ],
      },
      currentUsdTryRate: "36.00",
      currentPortfolioTry: "45750.00",
      displayCurrency: "TRY",
      todayIsoDate: "2026-11-20",
    });

    // OZEL-FON 45000 TL sabit taşınır, portföy asla sıfıra düşmez
    expect(series[0]!.close).toBe(45700);
    expect(series[1]!.close).toBe(45720);
    expect(series[2]!.close).toBe(45750);
  });

  it("FinancialChartCard yüklenirken sakin gösterge ve hazır olunca grafik render eder", () => {
    const loadingHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FinancialChartCard, {
          title: "Portföy Değer Eğrisi",
          series: sanitizeSeriesPoints([]),
          loading: true,
        }),
      ),
    );
    expect(loadingHtml).toContain('data-chart-state="loading"');
    expect(loadingHtml).toContain("Tarihsel portföy verisi hesaplanıyor...");

    const readyHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FinancialChartCard, {
          title: "Portföy Değer Eğrisi",
          series: sanitizeSeriesPoints([
            { label: "2026-11-10", value: "100000" },
            { label: "2026-11-20", value: "125000" },
          ]),
          loading: false,
        }),
      ),
    );
    expect(readyHtml).toContain('data-chart-state="series"');
    expect(readyHtml).not.toContain("Tarihsel portföy verisi hesaplanıyor...");
  });

  it("PortfolioWatchlistChart sol/sağ kaydırma oklarını taşmada render eder ve tıklamayla kaydırır", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ found: false, points: [] }),
      }),
    );
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});

    const holdings: HoldingRecord[] = [
      "MOGAN", "THYAO", "ASELS", "TUPRS", "KCHOL", "BIMAS", "SISE", "EREGL",
    ].map((symbol, idx) => ({
      id: `h-${idx}`,
      symbol,
      name: symbol,
      assetClass: "BIST",
      currency: "TRY",
      quantity: "10",
      marketValueTry: String(10000 - idx * 100),
      costTry: "5000",
    }));

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(
          ThemeProvider,
          null,
          createElement(
            PrivacyProvider,
            { defaultPrivate: false },
            createElement(PortfolioWatchlistChart, {
              holdings,
              usdTryRate: "36.00",
            }),
          ),
        ),
      );
    });

    expect(scrollIntoView).not.toHaveBeenCalled();
    const strip = container.querySelector<HTMLDivElement>('[data-testid="watchlist-symbol-group"]');
    expect(strip).not.toBeNull();

    // Taşma simülasyonu: clientWidth = 200, scrollWidth = 600
    Object.defineProperty(strip!, "clientWidth", { value: 200, configurable: true });
    Object.defineProperty(strip!, "scrollWidth", { value: 600, configurable: true });

    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });

    // İlk açılışta scrollLeft = 0 -> yalnızca sağ ok görünür
    expect(strip!.scrollLeft).toBe(0);
    expect(container.querySelector('[data-testid="watchlist-scroll-left"]')).toBeNull();
    const rightBtn = container.querySelector<HTMLButtonElement>('[data-testid="watchlist-scroll-right"]');
    expect(rightBtn).not.toBeNull();
    expect(rightBtn!.getAttribute("aria-label")).toBe("Sonraki semboller");

    // Sağ oka tıkla -> scrollLeft artar ve sol ok da aktifleşir
    await act(async () => {
      rightBtn!.click();
    });
    expect(strip!.scrollLeft).toBeGreaterThan(0);

    const leftBtn = container.querySelector<HTMLButtonElement>('[data-testid="watchlist-scroll-left"]');
    expect(leftBtn).not.toBeNull();
    expect(leftBtn!.getAttribute("aria-label")).toBe("Önceki semboller");

    // Sol oka tıkla -> scrollLeft 0'a döner
    await act(async () => {
      leftBtn!.click();
    });
    expect(strip!.scrollLeft).toBe(0);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("hover tarih slotu sabit kalır ve points güncellemesi createChart ile grafiği yıkmaz", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.removeItem("kendi_rotan_privacy");
    const setData = vi.fn();
    const remove = vi.fn();
    const fitContent = vi.fn();
    const series = { setData, applyOptions: vi.fn() };
    let onCrosshair: ((param: { time?: string; seriesData?: { get: (key: unknown) => { value?: number } | undefined } }) => void) | null = null;
    chartCreateMock.mockReset();
    chartCreateMock.mockImplementation(() => ({
      addSeries: () => series,
      timeScale: () => ({ fitContent, getVisibleLogicalRange: () => null, setVisibleLogicalRange: vi.fn() }),
      subscribeCrosshairMove: (cb: NonNullable<typeof onCrosshair>) => { onCrosshair = cb; },
      applyOptions: vi.fn(), resize: vi.fn(), remove,
    }));
    const points = [pt("2026-11-10", 100), pt("2026-11-11", 110)];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const draw = (next: OhlcPoint[]) => root.render(createElement(ThemeProvider, null, createElement(
      PrivacyProvider, { defaultPrivate: false }, createElement(LightweightMarketChart, {
        title: "Portföy", points: next, currency: "TRY", timeframe: "1A", onTimeframeChange: () => {},
      }),
    )));
    await act(async () => { draw(points); });
    const slot = container.querySelector('[data-testid="chart-readout-slot"]');
    const date = container.querySelector('[data-testid="chart-hover-time"]');
    const priceCol = container.querySelector('[data-testid="chart-price-column"]');
    const header = container.querySelector('[data-testid="lightweight-chart-card"] > div');
    const dateClass = String(date?.className);
    expect(header?.className).toContain("justify-between");
    expect(header?.className).not.toContain("flex-wrap");
    expect(String(slot?.className)).toContain("min-h-[2.75rem]");
    expect(slot?.childElementCount).toBe(2);
    expect(date?.textContent).toBe("Tarih: —");
    expect(dateClass).toContain("invisible");
    expect(dateClass).toContain("whitespace-nowrap");
    expect(dateClass).toContain("kr-tabular");
    expect(priceCol?.className).toContain("shrink-0");
    const kids = priceCol?.childElementCount ?? 0;
    await act(async () => {
      onCrosshair?.({ time: "2026-11-10", seriesData: { get: (key) => (key === series ? { value: 105 } : undefined) } });
    });
    expect(priceCol?.childElementCount).toBe(kids);
    expect(slot?.childElementCount).toBe(2);
    expect(String(date?.className)).not.toContain("invisible");
    expect(date?.textContent).toBe("Tarih: 2026-11-10");
    const before = [
      chartCreateMock.mock.calls.length, remove.mock.calls.length, setData.mock.calls.length, fitContent.mock.calls.length,
    ];
    expect(before[0]).toBeGreaterThan(0);
    await act(async () => { draw([...points, pt("2026-11-12", 120)]); });
    expect(chartCreateMock).toHaveBeenCalledTimes(before[0]!);
    expect(remove).toHaveBeenCalledTimes(before[1]!);
    expect(setData.mock.calls.length).toBeGreaterThan(before[2]!);
    expect(fitContent).toHaveBeenCalledTimes(before[3]!);
    expect(date?.textContent).toBe("Tarih: 2026-11-10");
    expect(String(slot?.className)).toContain("min-h-[2.75rem]");
    await act(async () => { root.unmount(); });
    expect(remove).toHaveBeenCalledTimes(before[1]! + 1);
    container.remove();
  });
});
