// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  BENCHMARK_PORTFOLIO_COLOR,
  BENCHMARK_TARGET_COLOR,
  BENCHMARK_ZERO_COLOR,
} from "@/components/charts/BenchmarkCompareChartSvg";
import { PortfolioBenchmarkCompareCard } from "@/components/charts/PortfolioBenchmarkCompareCard";
import { RealPerformanceInflationCard } from "@/components/dashboard/RealPerformanceInflationCard";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { buildDefaultMacroCpiPayload } from "@/components/dashboard/useMacroCpiData";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  BENCHMARK_RANGES,
  PRIVACY_MASK,
  buildBenchmarkScopeOptions,
  calculateFinancialXRay,
  calculateTimeWeightedPurchasingPower,
  computeBenchmarkComparison,
  filterHoldingsByBenchmarkScope,
  mapBenchmarkRangeToHistoryTimeframe,
  type BenchmarkId,
  type CustomPortfolio,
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

describe("Paket C — Dolar Enflasyonu USD Katkı & Büyüme Senkronu", () => {
  const xray = calculateFinancialXRay({
    totalPortfolioTry: "400000",
    totalCostTry: "250000",
    totalCostUsdHistorical: "7500",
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
      marketValueTry: "400000.00", // 400000 / 40 = 10000 USD
      costTry: "250000.00",
      tradeDate: "2024-06-15",
      costUsdHistorical: "7500.00", // Katki 7500 USD -> Buyume 2500 USD (%75 Katki / %25 Piyasa)
    },
  ];

  it("Dolar Enflasyonu sekmesinde sağdaki Katkı/Büyüme kutusu otomatik USD'ye geçer ve oran çubuğu USD hesaplar", async () => {
    const cpiPayload = buildDefaultMacroCpiPayload();

    // Cekirdek Decimal dogrulamasi
    const usdRes = calculateTimeWeightedPurchasingPower({
      holdings,
      mode: "USD",
      cpiSeries: cpiPayload.usCpi,
      currentUsdTryRate: "40.00",
    });
    expect(usdRes.nominalCost).toBe("7500.00");
    expect(usdRes.currentValue).toBe("10000.00");
    expect(usdRes.marketGrowthAmount).toBe("2500.00");
    expect(usdRes.ownContributionSharePct).toBe("75.00");
    expect(usdRes.marketGrowthSharePct).toBe("25.00");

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

    // Varsayilan TL Enflasyonu modunda sag kutu TL gosterir (%62,50 Katki · %37,50 Piyasa)
    expect(host.querySelector('[data-testid="xray-contribution-amount"]')?.textContent).toContain("TL");
    expect(host.querySelector('[data-testid="xray-growth-amount"]')?.textContent).toContain("TL");
    expect(host.querySelector('[data-testid="xray-contribution-share"]')?.textContent).toContain("%62,50");

    // Dolar Enflasyonu sekmesine gecince sag kutu USD ve %75,00 / %25,00 olur
    await click(host.querySelector('[data-testid="inflation-mode-USD"]'));
    const contribText = host.querySelector('[data-testid="xray-contribution-amount"]')?.textContent ?? "";
    const growthText = host.querySelector('[data-testid="xray-growth-amount"]')?.textContent ?? "";
    const shareText = host.querySelector('[data-testid="xray-contribution-share"]')?.textContent ?? "";

    expect(contribText).toContain("USD");
    expect(contribText).toContain("7.500");
    expect(growthText).toContain("USD");
    expect(growthText).toContain("2.500");
    expect(shareText).toContain("%75,00");
    expect(shareText).toContain("%25,00");

    // Gizlilik Modu (****) USD modunda da maskeleme yapar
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
    await click(privateHost.querySelector('[data-testid="inflation-mode-USD"]'));
    expect(privateHost.querySelector('[data-testid="xray-contribution-amount"]')?.textContent).toContain(
      PRIVACY_MASK,
    );
    expect(privateHost.querySelector('[data-testid="xray-growth-amount"]')?.textContent).toContain(PRIVACY_MASK);
  });
});

describe("Paket C — Benchmark Aralıkları (1A..TÜMÜ), Kapsam Seçici, Renkli Lejant ve Y Ekseni", () => {
  const multiYearPortfolio: OhlcPoint[] = [
    { time: "2025-06-15", open: 80000, high: 80000, low: 80000, close: 80000, value: 80000 },
    { time: "2025-12-30", open: 95000, high: 95000, low: 95000, close: 95000, value: 95000 },
    { time: "2026-01-05", open: 100000, high: 100000, low: 100000, close: 100000, value: 100000 },
    { time: "2026-06-15", open: 110000, high: 110000, low: 110000, close: 110000, value: 110000 },
    { time: "2026-11-15", open: 115000, high: 115000, low: 115000, close: 115000, value: 115000 },
    { time: "2026-12-10", open: 120000, high: 120000, low: 120000, close: 120000, value: 120000 },
  ];

  const multiYearGold: OhlcPoint[] = [
    { time: "2025-06-15", open: 2000, high: 2000, low: 2000, close: 2000, value: 2000 },
    { time: "2025-12-30", open: 2400, high: 2400, low: 2400, close: 2400, value: 2400 },
    { time: "2026-01-05", open: 2500, high: 2500, low: 2500, close: 2500, value: 2500 },
    { time: "2026-06-15", open: 2700, high: 2700, low: 2700, close: 2700, value: 2700 },
    { time: "2026-11-15", open: 2800, high: 2800, low: 2800, close: 2800, value: 2800 },
    { time: "2026-12-10", open: 3000, high: 3000, low: 3000, close: 3000, value: 3000 },
  ];

  const bistOnlyPoints: OhlcPoint[] = [
    { time: "2026-11-15", open: 50000, high: 50000, low: 50000, close: 50000, value: 50000 },
    { time: "2026-12-10", open: 60000, high: 60000, low: 60000, close: 60000, value: 60000 }, // +%20
  ];

  const customPortfolioPoints: OhlcPoint[] = [
    { time: "2026-11-15", open: 100000, high: 100000, low: 100000, close: 100000, value: 100000 },
    { time: "2026-12-10", open: 130000, high: 130000, low: 130000, close: 130000, value: 130000 }, // +%30
  ];

  const portfolios: CustomPortfolio[] = [
    { id: "portfolio-default", name: "Genel Portföy" },
    { id: "p-tech", name: "Teknoloji Sepeti" },
  ];

  const holdings: HoldingRecord[] = [
    {
      id: "h-bist",
      symbol: "THYAO.IS",
      name: "THY",
      assetClass: "BIST",
      currency: "TRY",
      quantity: "100",
      marketValueTry: "60000",
      costTry: "50000",
      portfolioId: "portfolio-default",
    },
    {
      id: "h-us",
      symbol: "VOO",
      name: "Vanguard S&P 500",
      assetClass: "US_EQUITY",
      currency: "USD",
      quantity: "5",
      marketValueTry: "130000",
      costTry: "100000",
      portfolioId: "p-tech",
    },
    {
      id: "h-gold",
      symbol: "GRAM-ALTIN",
      name: "Gram Altın",
      assetClass: "COMMODITY",
      currency: "TRY",
      quantity: "10",
      marketValueTry: "30000",
      costTry: "25000",
      portfolioId: "portfolio-default",
    },
  ];

  it("YBB (Yılbaşından Bugüne) kesimi 2026-01-01 sonrası noktaları %0,00 bazlı normalize eder", () => {
    expect(BENCHMARK_RANGES).toEqual(["1A", "3A", "6A", "YBB", "1Y", "TÜMÜ"]);
    expect(mapBenchmarkRangeToHistoryTimeframe("1A")).toBe("1A");
    expect(mapBenchmarkRangeToHistoryTimeframe("3A")).toBe("1Y");
    expect(mapBenchmarkRangeToHistoryTimeframe("6A")).toBe("1Y");
    expect(mapBenchmarkRangeToHistoryTimeframe("YBB")).toBe("1Y");
    expect(mapBenchmarkRangeToHistoryTimeframe("TÜMÜ")).toBe("TÜMÜ");

    const ytd = computeBenchmarkComparison({
      benchmarkId: "GOLD",
      portfolioPoints: multiYearPortfolio,
      benchmarkPoints: multiYearGold,
      range: "YBB",
    });
    expect(ytd.hasEnoughData).toBe(true);
    expect(ytd.startIsoDate).toBe("2026-01-05");
    expect(ytd.endIsoDate).toBe("2026-12-10");
    // 100000 -> 120000 = +%20.00; Altin 2500 -> 3000 = +%20.00 -> Alfa = 0.00
    expect(ytd.portfolioReturnPct).toBe("20.00");
    expect(ytd.benchmarkReturnPct).toBe("20.00");
    expect(ytd.alphaPct).toBe("0.00");

    const allTime = computeBenchmarkComparison({
      benchmarkId: "GOLD",
      portfolioPoints: multiYearPortfolio,
      benchmarkPoints: multiYearGold,
      range: "TÜMÜ",
    });
    expect(allTime.startIsoDate).toBe("2025-06-15");
    // 80000 -> 120000 = +%50.00; Altin 2000 -> 3000 = +%50.00
    expect(allTime.portfolioReturnPct).toBe("50.00");
  });

  it("Kapsam seçici yalnızca aktif sınıfları ve özel portföyleri listeler, geçişte eğriyi ve lejantı günceller", async () => {
    const scopeOpts = buildBenchmarkScopeOptions(holdings, portfolios);
    const scopeIds = scopeOpts.map((o) => o.id);
    expect(scopeIds).toContain("ALL");
    expect(scopeIds).toContain("CLASS:BIST");
    expect(scopeIds).toContain("CLASS:US_EQUITY");
    expect(scopeIds).toContain("CLASS:GOLD_FX");
    expect(scopeIds).toContain("PORTFOLIO:p-tech");
    // Bos siniflar (CRYPTO, FUND, BES) kalabalik yapmamak icin gosterilmez
    expect(scopeIds).not.toContain("CLASS:CRYPTO");
    expect(scopeIds).not.toContain("CLASS:FUND");
    expect(scopeIds).not.toContain("CLASS:BES");

    expect(filterHoldingsByBenchmarkScope(holdings, "PORTFOLIO:p-tech", portfolios)).toHaveLength(1);

    const overrides: Partial<Record<BenchmarkId, OhlcPoint[]>> = {
      GOLD: multiYearGold,
    };

    const { host } = await mount(
      createElement(PortfolioBenchmarkCompareCard, {
        portfolioPoints: multiYearPortfolio,
        defaultRange: "YBB",
        defaultBenchmarkId: "GOLD",
        holdings,
        customPortfolios: portfolios,
        benchmarkHistoriesOverride: overrides,
        scopePortfolioPointsOverride: {
          ALL: multiYearPortfolio,
          "CLASS:BIST": bistOnlyPoints,
          "PORTFOLIO:p-tech": customPortfolioPoints,
        },
      }),
    );

    // 6 zaman araligi butonu (1A · 3A · 6A · YBB · 1Y · TÜMÜ)
    expect(host.querySelectorAll('button[data-testid^="benchmark-range-"]')).toHaveLength(6);
    expect(host.querySelector('[data-testid="benchmark-range-YBB"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="benchmark-date-range"]')?.textContent).toContain("2026-01-05");

    // Sabit renkler, renkli lejant ve Y ekseni etiketleri
    const pLine = host.querySelector('[data-testid="benchmark-portfolio-line"]');
    const bLine = host.querySelector('[data-testid="benchmark-target-line"]');
    const zLine = host.querySelector('[data-testid="benchmark-zero-baseline"]');
    expect(pLine?.getAttribute("stroke")).toBe(BENCHMARK_PORTFOLIO_COLOR);
    expect(bLine?.getAttribute("stroke")).toBe(BENCHMARK_TARGET_COLOR);
    expect(zLine?.getAttribute("stroke")).toBe(BENCHMARK_ZERO_COLOR);

    expect(host.querySelector('[data-testid="benchmark-legend-portfolio"]')?.textContent).toContain("Portföy (Tümü)");
    expect(host.querySelector('[data-testid="benchmark-legend-target"]')?.textContent).toContain("Gram Altın");
    expect(host.querySelector('[data-testid="benchmark-legend-baseline"]')?.textContent).toContain("%0,00 başlangıç");

    expect(host.querySelector('[data-testid="benchmark-y-max"]')?.textContent).toContain("%");
    expect(host.querySelector('[data-testid="benchmark-y-zero"]')?.textContent).toBe("%0");
    expect(host.querySelector('[data-testid="benchmark-y-min"]')?.textContent).toContain("%");

    // 1A araligina gec (kapali acilir bolum varken de calisir)
    await click(host.querySelector('[data-testid="benchmark-range-1A"]'));
    expect(host.querySelector('[data-testid="benchmark-range-1A"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="benchmark-date-range"]')?.textContent).toContain("2026-11-15");

    // Kapsam ve kiyas secicileri icin acilir bolumu ac
    await click(host.querySelector('[data-testid="benchmark-toggle-selectors"]'));

    // BIST kapsamina gec
    await click(host.querySelector('[data-testid="benchmark-scope-CLASS:BIST"]'));
    expect(host.querySelector('[data-testid="benchmark-legend-portfolio"]')?.textContent).toContain("Portföy (BIST)");
    expect(host.querySelector('[data-testid="benchmark-portfolio-pct"]')?.textContent).toContain("+%20,00");

    // Ozel portfoy kapsamina gec
    await click(host.querySelector('[data-testid="benchmark-scope-PORTFOLIO:p-tech"]'));
    expect(host.querySelector('[data-testid="benchmark-legend-portfolio"]')?.textContent).toContain(
      "Portföy (Teknoloji Sepeti)",
    );
    expect(host.querySelector('[data-testid="benchmark-portfolio-pct"]')?.textContent).toContain("+%30,00");
  });
});
