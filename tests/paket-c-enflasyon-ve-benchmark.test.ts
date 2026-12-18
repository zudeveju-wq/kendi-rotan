// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { buildMacroCpiPayload } from "@/core/market/macroCpiService";
import { PortfolioBenchmarkCompareCard } from "@/components/charts/PortfolioBenchmarkCompareCard";
import { RealPerformanceInflationCard } from "@/components/dashboard/RealPerformanceInflationCard";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { buildDefaultMacroCpiPayload } from "@/components/dashboard/useMacroCpiData";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  BENCHMARK_DEFINITIONS,
  FALLBACK_TR_CPI_SERIES,
  FALLBACK_US_CPI_SERIES,
  PRIVACY_MASK,
  calculateFinancialXRay,
  calculateTimeWeightedPurchasingPower,
  computeBenchmarkComparison,
  deriveGramGoldTrySeries,
  mergeMacroCpiSeries,
  type BenchmarkId,
  type MacroCpiPoint,
  type OhlcPoint,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

async function mount(node: ReactNode, defaultPrivate = false) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(createElement(PrivacyProvider, { defaultPrivate }, node));
  });
  return { host, root };
}

async function click(el: Element | null) {
  if (!el) throw new Error("Tıklanacak öğe bulunamadı");
  await act(async () => {
    (el as HTMLElement).click();
  });
}

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
});

describe("Paket C — Zaman Ağırlıklı Alım Gücü (TR_CPI & US_CPI) ve API Fallback", () => {
  it("TR_CPI ve US_CPI için farklı alış tarihlerinde decimal.js ile kümülatif alım gücü hesaplar", () => {
    const trSeries: MacroCpiPoint[] = [
      { seriesCode: "TR_CPI", periodYm: "2025-01", indexValue: "100.000000", monthlyPct: null, source: "test" },
      { seriesCode: "TR_CPI", periodYm: "2025-06", indexValue: "125.000000", monthlyPct: "25.0000", source: "test" },
      { seriesCode: "TR_CPI", periodYm: "2026-01", indexValue: "150.000000", monthlyPct: "20.0000", source: "test" },
    ];
    const usSeries: MacroCpiPoint[] = [
      { seriesCode: "US_CPI", periodYm: "2025-01", indexValue: "300.000000", monthlyPct: null, source: "test" },
      { seriesCode: "US_CPI", periodYm: "2025-06", indexValue: "306.000000", monthlyPct: "2.0000", source: "test" },
      { seriesCode: "US_CPI", periodYm: "2026-01", indexValue: "315.000000", monthlyPct: "2.9412", source: "test" },
    ];

    const holdings = [
      {
        id: "h-1",
        quantity: "10",
        marketValueTry: "180000.00",
        costTry: "100000.00",
        tradeDate: "2025-01-15",
        costUsdHistorical: "3000.00",
      },
      {
        id: "h-2",
        quantity: "5",
        marketValueTry: "140000.00",
        costTry: "100000.00",
        tradeDate: "2025-06-10",
        fxAtTradeDate: "40.00", // 2500 USD
      },
    ];

    // TL modu: h-1 (100k * 150/100 = 150k) + h-2 (100k * 150/125 = 120k) = 270k gereken; guncel = 320k -> fark = +50k
    const trRes = calculateTimeWeightedPurchasingPower({
      holdings,
      mode: "TRY",
      cpiSeries: trSeries,
      currentUsdTryRate: "40.00",
    });
    expect(trRes.hasData).toBe(true);
    expect(trRes.inflationAdjustedCost).toBe("270000.00");
    expect(trRes.currentValue).toBe("320000.00");
    expect(trRes.realGapAmount).toBe("50000.00");
    expect(trRes.realReturnPct).toBe("18.52");
    expect(trRes.beatInflation).toBe(true);
    expect(trRes.elapsedMonths).toBe(12);

    // USD modu: h-1 (3000 * 315/300 = 3150) + h-2 (2500 * 315/306 = 2573.53) = 5723.53; guncel = 320000/40 = 8000
    const usRes = calculateTimeWeightedPurchasingPower({
      holdings,
      mode: "USD",
      cpiSeries: usSeries,
      currentUsdTryRate: "40.00",
    });
    expect(usRes.hasData).toBe(true);
    expect(usRes.currency).toBe("USD");
    expect(usRes.inflationAdjustedCost).toBe("5723.53");
    expect(usRes.currentValue).toBe("8000.00");
    expect(usRes.realGapAmount).toBe("2276.47");
    expect(usRes.beatInflation).toBe(true);
  });

  it("eksik ay durumunda en yakın önceki geçerli aya düşer ve boş portföyde güvenli sıfır döner", () => {
    const sparseSeries: MacroCpiPoint[] = [
      { seriesCode: "TR_CPI", periodYm: "2025-01", indexValue: "200.000000", monthlyPct: null, source: "test" },
      // 2025-02 ve 2025-03 eksik
      { seriesCode: "TR_CPI", periodYm: "2025-04", indexValue: "240.000000", monthlyPct: "20.0000", source: "test" },
    ];
    const res = calculateTimeWeightedPurchasingPower({
      holdings: [{ id: "h-gap", quantity: "1", marketValueTry: "120000", costTry: "100000", tradeDate: "2025-03-12" }],
      mode: "TRY",
      cpiSeries: sparseSeries,
      currentUsdTryRate: "36.00",
    });
    // 2025-03 eksik -> 2025-01 (200) kullanilir -> carpan 240/200 = 1.2 -> 120000 gereken, fark 0
    expect(res.inflationAdjustedCost).toBe("120000.00");
    expect(res.realGapAmount).toBe("0.00");

    const emptyRes = calculateTimeWeightedPurchasingPower({
      holdings: [],
      mode: "TRY",
      cpiSeries: FALLBACK_TR_CPI_SERIES,
      currentUsdTryRate: "36.00",
    });
    expect(emptyRes.hasData).toBe(false);
    expect(emptyRes.inflationAdjustedCost).toBe("0.00");
  });

  it("offline fallback 2020-01..2026-11 serisini eksiksiz içerir ve Neon DB ile birleşir", async () => {
    expect(FALLBACK_TR_CPI_SERIES[0]?.periodYm).toBe("2020-01");
    expect(FALLBACK_TR_CPI_SERIES[FALLBACK_TR_CPI_SERIES.length - 1]?.periodYm).toBe("2026-11");
    expect(FALLBACK_US_CPI_SERIES[0]?.periodYm).toBe("2020-01");
    expect(FALLBACK_US_CPI_SERIES[FALLBACK_US_CPI_SERIES.length - 1]?.periodYm).toBe("2026-11");

    const merged = mergeMacroCpiSeries("TR_CPI", FALLBACK_TR_CPI_SERIES, [
      { periodYm: "2026-12", indexValue: "4210.000000", source: "fred_tuik_turcpi" },
    ]);
    expect(merged[merged.length - 1]?.periodYm).toBe("2026-12");

    const offlinePayload = await buildMacroCpiPayload(null);
    expect(offlinePayload.source).toBe("fallback");
    expect(offlinePayload.trCpi.length).toBe(FALLBACK_TR_CPI_SERIES.length);
  });

  it("RealPerformanceInflationCard [TL Enflasyonu | Dolar Enflasyonu] sekme geçişi ve **** gizlilik modunu destekler", async () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "400000",
      totalCostTry: "250000",
      usdTryRate: "40.00",
      annualInflationPct: "44.00",
      fireTargetTry: "6000000",
      fireProgressPct: "6.67",
      fireYearsPart: 10,
      fireMonthsPart: 0,
    });
    const holdings: HoldingRecord[] = [
      {
        id: "h-1",
        symbol: "VOO",
        name: "Vanguard S&P 500",
        assetClass: "US_EQUITY",
        currency: "USD",
        quantity: "10",
        marketValueTry: "400000.00",
        costTry: "250000.00",
        tradeDate: "2024-06-15",
        costUsdHistorical: "7600.00",
      },
    ];
    const cpiPayload = buildDefaultMacroCpiPayload();

    const { host } = await mount(
      createElement(RealPerformanceInflationCard, {
        xray,
        displayCurrency: "TRY",
        usdTryRate: "40.00",
        holdings,
        cpiPayload,
      }),
      false,
    );

    expect(host.textContent).toContain("Alım Gücünü Korumak İçin Gereken");
    expect(host.textContent).toContain("Güncel Portföy Değeri");
    expect(host.textContent).toContain("Reel Alım Gücü Farkı");
    expect(host.querySelector('[data-testid="inflation-source-footer"]')?.textContent).toContain(
      "Kaynak: Resmi Aylık TÜFE · Güncel: Kas 2026",
    );

    // Dolar Enflasyonu sekmesine geç
    await click(host.querySelector('[data-testid="inflation-mode-USD"]'));
    expect(host.querySelector('[data-testid="inflation-mode-USD"]')?.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-testid="inflation-source-footer"]')?.textContent).toContain(
      "Kaynak: Resmi Aylık ABD CPI · Güncel: Kas 2026",
    );
    expect(host.querySelector('[data-testid="inflation-current-value"]')?.textContent).toContain("USD");

    // Gizlilik Modu (****)
    const { host: privateHost } = await mount(
      createElement(RealPerformanceInflationCard, {
        xray,
        displayCurrency: "TRY",
        usdTryRate: "40.00",
        holdings,
        cpiPayload,
      }),
      true,
    );
    const reqText = privateHost.querySelector('[data-testid="inflation-required-cost"]')?.textContent ?? "";
    const curText = privateHost.querySelector('[data-testid="inflation-current-value"]')?.textContent ?? "";
    expect(reqText).toContain(PRIVACY_MASK);
    expect(curText).toContain(PRIVACY_MASK);
    expect(curText).not.toContain("400.000");
  });
});

describe("Paket C — %0 Başlangıç Bazlı Benchmark Kıyaslama Motoru ve UI", () => {
  const samplePortfolio: OhlcPoint[] = [
    { time: "2026-11-02", open: 100000, high: 100000, low: 100000, close: 100000, value: 100000 },
    { time: "2026-11-07", open: 106000, high: 106000, low: 106000, close: 106000, value: 106000 }, // Cumartesi
    { time: "2026-11-10", open: 112000, high: 112000, low: 112000, close: 112000, value: 112000 },
  ];

  const makeBench = (v1: number, v2: number, v3: number): OhlcPoint[] => [
    { time: "2026-11-02", open: v1, high: v1, low: v1, close: v1, value: v1 },
    { time: "2026-11-06", open: v2, high: v2, low: v2, close: v2, value: v2 }, // Cuma (Cumartesi forward-fill)
    { time: "2026-11-10", open: v3, high: v3, low: v3, close: v3, value: v3 },
  ];

  it("5 benchmark için %0,00 başlangıç normalizasyonu, hafta sonu forward-fill ve Alfa doğruluğu üretir", () => {
    expect(BENCHMARK_DEFINITIONS.map((b) => b.id)).toEqual(["GOLD", "USD", "BIST100", "SP500", "BTC"]);

    const benchById: Record<BenchmarkId, OhlcPoint[]> = {
      GOLD: makeBench(3000, 3090, 3150), // +%5.00 -> Alfa = +7.00
      USD: makeBench(35, 35.35, 35.7), // +%2.00 -> Alfa = +10.00
      BIST100: makeBench(10000, 10400, 10800), // +%8.00 -> Alfa = +4.00
      SP500: makeBench(6000, 6120, 6300), // +%5.00 -> Alfa = +7.00
      BTC: makeBench(80000, 88000, 96000), // +%20.00 -> Alfa = -8.00
    };

    const expectedAlpha: Record<BenchmarkId, string> = {
      GOLD: "7.00",
      USD: "10.00",
      BIST100: "4.00",
      SP500: "7.00",
      BTC: "-8.00",
    };

    for (const def of BENCHMARK_DEFINITIONS) {
      const res = computeBenchmarkComparison({
        benchmarkId: def.id,
        portfolioPoints: samplePortfolio,
        benchmarkPoints: benchById[def.id],
      });
      expect(res.hasEnoughData).toBe(true);
      expect(res.points[0]?.portfolioPct).toBe("0.00");
      expect(res.points[0]?.benchmarkPct).toBe("0.00");
      expect(res.points[1]?.isoDate).toBe("2026-11-07"); // Cumartesi forward-fill ile Cuma fiyati eslesti
      expect(res.portfolioReturnPct).toBe("12.00");
      expect(res.alphaPct).toBe(expectedAlpha[def.id]);
    }

    // 2 noktadan az veri korumasi
    const insufficient = computeBenchmarkComparison({
      benchmarkId: "USD",
      portfolioPoints: samplePortfolio,
      benchmarkPoints: [samplePortfolio[0]!],
    });
    expect(insufficient.hasEnoughData).toBe(false);
    expect(insufficient.points).toEqual([]);

    // Ons + USD/TRY -> Gram Altin TL serisi
    const gramSeries = deriveGramGoldTrySeries(
      [{ time: "2026-11-02", open: 3110.34768, high: 3110.34768, low: 3110.34768, close: 3110.34768, value: 3110.34768 }],
      [{ time: "2026-11-02", open: 35, high: 35, low: 35, close: 35, value: 35 }],
    );
    expect(gramSeries[0]?.close).toBe(3500);
  });

  it("PortfolioBenchmarkCompareCard 5 chip ile render olur ve chip geçişinde Alfa rozetini günceller", async () => {
    const overrides: Partial<Record<BenchmarkId, OhlcPoint[]>> = {
      GOLD: makeBench(3000, 3090, 3150), // +%5 -> Alfa +7
      BTC: makeBench(80000, 88000, 96000), // +%20 -> Alfa -8
    };

    const { host } = await mount(
      createElement(PortfolioBenchmarkCompareCard, {
        portfolioPoints: samplePortfolio,
        timeframe: "1A",
        portfolioScopeLabel: "Özel Teknoloji Portföyü",
        defaultBenchmarkId: "GOLD",
        benchmarkHistoriesOverride: overrides,
      }),
    );

    expect(host.querySelector('[data-testid="benchmark-compare-svg"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="benchmark-zero-baseline"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="benchmark-portfolio-line"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="benchmark-target-line"]')).not.toBeNull();
    await click(host.querySelector('[data-testid="benchmark-toggle-selectors"]'));
    expect(host.querySelectorAll('button[data-testid^="benchmark-chip-"]')).toHaveLength(5);
    expect(host.querySelector('[data-testid="benchmark-alpha-pct"]')?.textContent).toContain("+%7,00");

    await click(host.querySelector('[data-testid="benchmark-chip-BTC"]'));
    expect(host.querySelector('[data-testid="benchmark-chip-BTC"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="benchmark-alpha-pct"]')?.textContent).toContain("-%8,00");
  });
});
