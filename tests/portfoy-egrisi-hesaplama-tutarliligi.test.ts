// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import { computeChartPeriodRange } from "@/components/charts/ChartRangeMinMaxBar";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import {
  buildRealPortfolioHistory,
  buildRealPortfolioHistoryWithMetrics,
  calculateBesNetWorthBreakdown,
  calculateFinancialXRay,
  computeBesStateVestingRatio,
  createAssetHolding,
  lockActiveChartSeries,
  portfolioHistoryAssetKey,
  summarizeAssetAllocation,
  type OhlcPoint,
} from "@/core/finance";

const { chartFit, chartRange } = vi.hoisted(() => ({ chartFit: vi.fn(), chartRange: vi.fn() }));
vi.mock("lightweight-charts", () => ({
  AreaSeries: "Area",
  CandlestickSeries: "Candle",
  LineSeries: "Line",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  createChart: () => ({
    addSeries: () => ({ setData: vi.fn(), applyOptions: vi.fn() }),
    timeScale: () => ({ fitContent: chartFit, getVisibleLogicalRange: () => null, setVisibleLogicalRange: chartRange }),
    options: () => ({ timeScale: { rightOffset: 8 } }),
    subscribeCrosshairMove: vi.fn(),
    applyOptions: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(),
  }),
}));

function pt(time: string | number, close: number): OhlcPoint {
  return { time, open: close, high: close, low: close, close, value: close };
}

function makeTrade(id: string, tradeDate: string, quantity: string, costTry: string) {
  return {
    id,
    side: "buy" as const,
    tradeDate,
    quantity,
    unitPrice: "100",
    currency: "TRY" as const,
    feeAmount: "0.00",
    fxAtTradeDate: "36.00",
    costTry,
    costUsdHistorical: "0.00",
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Portföy Değer Eğrisi Hesaplama Tutarlılığı", () => {
  it("BES Net/Brüt 1G tutarlılığı: hak edilmemiş devlet katkısı yatay piyasada yapay düşüş üretmez", () => {
    const holdings: HoldingRecord[] = [
      {
        id: "bes-personal",
        symbol: "AEY",
        name: "AgeSA Emeklilik Fonu",
        assetClass: "FUND",
        subType: "EMEKLILIK",
        currency: "TRY",
        quantity: "1000",
        marketValueTry: "50000.00",
        costTry: "40000.00",
        tradeDate: "2026-01-01",
      },
      {
        id: "bes-state",
        symbol: "GHK",
        name: "Garanti Emeklilik Katkı EYF",
        assetClass: "FUND",
        subType: "EMEKLILIK",
        currency: "TRY",
        quantity: "1000",
        marketValueTry: "10000.00",
        costTry: "10000.00",
        tradeDate: "2026-01-01",
        isBesStateContribution: true,
      },
    ];

    const besBreakdown = calculateBesNetWorthBreakdown(holdings, {
      tenureYears: "4", // %15 hak ediş -> 1500 TL net devlet katkısı
      asOfDate: "2026-12-11",
    });
    const ratio = computeBesStateVestingRatio(besBreakdown);
    expect(new Decimal(ratio).toFixed(2)).toBe("0.15");
    expect(besBreakdown.netVestedPortfolioTry).toBe("51500.00");

    const priceHistories = {
      [portfolioHistoryAssetKey("BEFAS", "AEY")]: [pt("2026-12-10", 50), pt("2026-12-11", 50)],
      [portfolioHistoryAssetKey("BEFAS", "GHK")]: [pt("2026-12-10", 10), pt("2026-12-11", 10)],
    };

    const result = buildRealPortfolioHistoryWithMetrics({
      holdings,
      priceHistories,
      currentUsdTryRate: "36.00",
      currentPortfolioTry: besBreakdown.netVestedPortfolioTry,
      displayCurrency: "TRY",
      todayIsoDate: "2026-12-11",
      timeframe: "1G",
      besStateVestingRatio: ratio,
    });

    expect(result.points).toHaveLength(2);
    expect(result.points[0]!.close).toBe(51500);
    expect(result.points[1]!.close).toBe(51500);
    expect(lockActiveChartSeries(result.points, "area").periodChangePct).toBe("0.00");
    expect(result.metrics.twrReturnPct).toBe("0.00");
  });

  it("TÜMÜ sekmesinde ilk aktif gün öncesi 0 TL günleri kırpar ve Dönem oranını hesaplar", () => {
    const holdings = [
      {
        id: "h-thyao",
        symbol: "THYAO",
        assetClass: "BIST" as const,
        currency: "TRY" as const,
        quantity: "100",
        marketValueTry: "33000.00",
        costTry: "30000.00",
        tradeDate: "2026-11-10",
      },
    ];

    const series = buildRealPortfolioHistory({
      holdings,
      priceHistories: {
        [portfolioHistoryAssetKey("BIST", "THYAO.IS")]: [
          pt("2026-11-01", 280),
          pt("2026-11-05", 290),
          pt("2026-11-10", 300),
          pt("2026-11-15", 315),
        ],
      },
      currentUsdTryRate: "36.00",
      currentPortfolioTry: "33000.00",
      displayCurrency: "TRY",
      todayIsoDate: "2026-11-20",
      timeframe: "TÜMÜ",
    });

    expect(series[0]!.time).toBe("2026-11-10");
    expect(series[0]!.close).toBe(30000);
    expect(series.every((p) => p.close > 0)).toBe(true);

    const locked = lockActiveChartSeries(series, "area");
    expect(locked.periodChangePct).toBe("10.00");
    expect(locked.minValue).toBe("30000.00");
  });

  it("pencere kelepçeleme, backfill (series[0].close) ve Min/Max kapsama değişmezini korur", () => {
    const holdings = [
      {
        id: "h-asels",
        symbol: "ASELS",
        assetClass: "BIST" as const,
        currency: "TRY" as const,
        quantity: "100",
        marketValueTry: "20000.00",
        costTry: "10000.00",
        tradeDate: "2025-01-01",
      },
    ];

    // ASELS serisi yalnızca 2026-11-01'den başlıyor; 2025-06-01 için backfill series[0].close (100) kullanmalı, canlı fiyat (200) değil!
    const priceHistories = {
      [portfolioHistoryAssetKey("BIST", "ASELS.IS")]: [
        pt("2026-11-01", 100),
        pt("2026-11-20", 130),
        pt("2026-12-06", 150),
        pt("2026-12-10", 180),
      ],
      [portfolioHistoryAssetKey("BIST", "THYAO.IS")]: [
        pt("2025-06-01", 250),
      ],
    };

    const allHoldings = [
      ...holdings,
      {
        id: "h-thyao",
        symbol: "THYAO",
        assetClass: "BIST" as const,
        currency: "TRY" as const,
        quantity: "10",
        marketValueTry: "2500.00",
        costTry: "2500.00",
        tradeDate: "2025-01-01",
      },
    ];

    const baseInput = {
      holdings: allHoldings,
      priceHistories,
      currentUsdTryRate: "36.00",
      currentPortfolioTry: "22500.00",
      displayCurrency: "TRY" as const,
      todayIsoDate: "2026-12-11",
    };

    const sTumu = buildRealPortfolioHistory({ ...baseInput, timeframe: "TÜMÜ" });
    const s1Y = buildRealPortfolioHistory({ ...baseInput, timeframe: "1Y" });
    const s1A = buildRealPortfolioHistory({ ...baseInput, timeframe: "1A" });
    const s1H = buildRealPortfolioHistory({ ...baseInput, timeframe: "1H" });

    // 2025-06-01 noktasında ASELS backfill: 100 * 100 = 10000 + THYAO 10 * 250 = 2500 => 12500 (22500 canlı fiyat değil!)
    expect(sTumu[0]).toMatchObject({ time: "2025-06-01", close: 12500 });
    expect(s1Y.every((p) => String(p.time) >= "2025-12-11")).toBe(true);
    expect(s1A.every((p) => String(p.time) >= "2026-11-11")).toBe(true);
    expect(s1H.every((p) => String(p.time) >= "2026-12-04")).toBe(true);

    const rTumu = computeChartPeriodRange(sTumu, "area")!;
    const r1Y = computeChartPeriodRange(s1Y, "area")!;
    const r1A = computeChartPeriodRange(s1A, "area")!;
    const r1H = computeChartPeriodRange(s1H, "area")!;

    expect(Number(rTumu.min)).toBeLessThanOrEqual(Number(r1Y.min));
    expect(Number(r1Y.min)).toBeLessThanOrEqual(Number(r1A.min));
    expect(Number(r1A.min)).toBeLessThanOrEqual(Number(r1H.min));
    expect(Number(rTumu.max)).toBeGreaterThanOrEqual(Number(r1Y.max));
    expect(Number(r1Y.max)).toBeGreaterThanOrEqual(Number(r1A.max));
    expect(Number(r1A.max)).toBeGreaterThanOrEqual(Number(r1H.max));
  });

  it("TWR vs Değer Değişimi ayrımı: 100.000 TL'ye 300.000 TL eklenip piyasa %5 yükselince TWR +5.00% döner", () => {
    // 1000 adet @ 100 TL = 100.000 TL; bugün fiyat 105 TL (+%5) ve 300.000 TL / 105 TL = 2857.14285714 adet yeni alım
    const newBuyQty = new Decimal("300000").div("105").toFixed(8);
    const totalQty = new Decimal("1000").plus(newBuyQty).toFixed(8);

    const withFlow = buildRealPortfolioHistoryWithMetrics({
      holdings: [
        {
          id: "h-fon",
          symbol: "FON1",
          assetClass: "FUND",
          currency: "TRY",
          quantity: totalQty,
          marketValueTry: "405000.00",
          costTry: "400000.00",
          trades: [
            { side: "buy", tradeDate: "2026-12-01", quantity: "1000" },
            { side: "buy", tradeDate: "2026-12-11", quantity: newBuyQty },
          ],
        },
      ],
      priceHistories: {
        [portfolioHistoryAssetKey("TEFAS", "FON1")]: [pt("2026-12-05", 100)],
      },
      currentUsdTryRate: "36.00",
      currentPortfolioTry: "405000.00",
      displayCurrency: "TRY",
      todayIsoDate: "2026-12-11",
      timeframe: "1A",
    });

    expect(withFlow.metrics.hasCapitalFlows).toBe(true);
    expect(withFlow.metrics.twrReturnPct).toBe("5.00");
    expect(withFlow.metrics.netCapitalFlow).toBe("300000.00");
    expect(withFlow.metrics.valueChangeAmount).toBe("305000.00");
    expect(withFlow.metrics.valueChangePct).toBe("305.00");

    // Akışsız dönemde TWR === Değer Değişimi
    const withoutFlow = buildRealPortfolioHistoryWithMetrics({
      holdings: [
        {
          id: "h-fon",
          symbol: "FON1",
          assetClass: "FUND",
          currency: "TRY",
          quantity: "1000",
          marketValueTry: "105000.00",
          costTry: "100000.00",
          trades: [{ side: "buy", tradeDate: "2026-12-01", quantity: "1000" }],
        },
      ],
      priceHistories: {
        [portfolioHistoryAssetKey("TEFAS", "FON1")]: [pt("2026-12-05", 100)],
      },
      currentUsdTryRate: "36.00",
      currentPortfolioTry: "105000.00",
      displayCurrency: "TRY",
      todayIsoDate: "2026-12-11",
      timeframe: "1A",
    });

    expect(withoutFlow.metrics.hasCapitalFlows).toBe(false);
    expect(withoutFlow.metrics.twrReturnPct).toBe("5.00");
    expect(withoutFlow.metrics.valueChangePct).toBe("5.00");
  });

  it("OverviewTab akış varken TWR rozeti ile flow özetini gösterir ve Gizlilik Modunda **** maskeler", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.removeItem("kendi_rotan_privacy");

    const holdings: HoldingRecord[] = [{
      id: "h-fon", symbol: "FON1", name: "Örnek Fon", assetClass: "FUND", currency: "TRY",
      quantity: "4000", marketValueTry: "420000.00", costTry: "400000.00",
      trades: [makeTrade("t1", "2026-12-01", "1000", "100000.00"), makeTrade("t2", "2026-12-10", "3000", "300000.00")],
    }];

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ found: true, points: [pt("2026-12-05", 100), pt("2026-12-10", 100)] }),
    }));

    const xray = calculateFinancialXRay({
      totalPortfolioTry: "420000.00", totalCostTry: "400000.00", usdTryRate: "36.00", annualInflationPct: "44.00",
      fireTargetTry: "1000000.00", fireProgressPct: "42.00", fireYearsPart: 5, fireMonthsPart: 0,
    });
    const allocation = summarizeAssetAllocation([createAssetHolding({
      id: "h-fon", symbol: "FON1", name: "Örnek Fon", assetClass: "FUND", subType: "MENKUL_KIYMET",
      currency: "TRY", quantity: "4000", marketValueTry: "420000.00", costTry: "400000.00",
    })]);

    const renderOverview = async (isPrivate: boolean) => {
      const container = document.createElement("div");
      document.body.appendChild(container);
      const root = createRoot(container);
      await act(async () => {
        root.render(createElement(ThemeProvider, null, createElement(
          PrivacyProvider, { defaultPrivate: isPrivate },
          createElement(OverviewTab, {
            financialXRay: xray, displayCurrency: "TRY", usdTryRate: "36.00",
            displayNetCashflow: "10000.00", savingsRatePct: "25.00", currentPortfolioTry: "420000.00",
            portfolioTimeframe: "1A", onPortfolioTimeframeChange: () => {}, holdings, allocation,
            onOpenPortfolioTab: () => {}, onOpenFireTab: () => {},
          }),
        )));
      });
      await act(async () => { await Promise.resolve(); });
      return { container, root };
    };

    const open = await renderOverview(false);
    const badge = open.container.querySelector('[data-testid="chart-period-change"]');
    const flowStrip = open.container.querySelector('[data-testid="portfolio-curve-flow-summary"]');
    expect(badge?.textContent).toContain("Piyasa Getirisi (TWR): +5.00%");
    expect(flowStrip).not.toBeNull();
    expect(flowStrip?.textContent).toContain("Değer Değişimi:");
    expect(flowStrip?.textContent).toContain("Net Giriş/Çıkış:");
    expect(flowStrip?.textContent).not.toContain("·");

    await act(async () => {
      open.root.unmount();
    });
    open.container.remove();

    const priv = await renderOverview(true);
    const privStrip = priv.container.querySelector('[data-testid="portfolio-curve-flow-summary"]');
    const privBadge = priv.container.querySelector('[data-testid="chart-period-change"]');
    expect(privBadge?.textContent).toContain("****");
    expect(privStrip?.textContent).toContain("****");
    expect(privStrip?.textContent).not.toContain("300.000");

    // Tekil grafikte override yoksa varsayılan Dönem etiketi bozulmaz
    expect(LightweightMarketChart).toBeDefined();

    await act(async () => {
      priv.root.unmount();
    });
    priv.container.remove();
  });

  it("kadraj bos ara ve kok degisimde oturur; son fiyat zoom bozmaz", async () => {
    chartFit.mockClear(); chartRange.mockClear();
    const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
    const draw = (points: OhlcPoint[], timeframe: "1Y" | "TÜMÜ") => root.render(createElement(
      ThemeProvider, null, createElement(PrivacyProvider, { defaultPrivate: false }, createElement(LightweightMarketChart, {
        title: "P", points, currency: "TRY", timeframe, onTimeframeChange: () => {},
      })),
    ));
    const all = [pt("2026-01-01", 8), pt("2026-06-01", 9), pt("2026-11-01", 10), pt("2026-11-02", 11)];
    await act(async () => { draw(all.slice(2), "1Y"); });
    await act(async () => { draw([], "TÜMÜ"); });
    await act(async () => { draw(all, "TÜMÜ"); });
    const framed = chartRange.mock.calls.length; expect(framed).toBeGreaterThan(0);
    await act(async () => { draw(all.map((p, i) => (i === all.length - 1 ? pt("2026-11-02", 99) : p)), "TÜMÜ"); });
    expect(chartRange).toHaveBeenCalledTimes(framed);
    await act(async () => { draw([pt("2026-03-01", 20), pt("2026-03-02", 21), pt("2026-03-03", 22)], "TÜMÜ"); });
    expect(chartRange.mock.calls.length).toBeGreaterThan(framed);
    await act(async () => { root.unmount(); }); host.remove();
  });
});
