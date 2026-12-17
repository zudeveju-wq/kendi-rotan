// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import {
  BENCHMARK_PORTFOLIO_COLOR,
  BENCHMARK_SVG_FRAME,
  BENCHMARK_TARGET_COLOR,
  formatAxisPctTr,
} from "@/components/charts/BenchmarkCompareChartSvg";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { PortfolioBenchmarkCompareCard } from "@/components/charts/PortfolioBenchmarkCompareCard";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { HoldingDetailBreakdown } from "@/components/portfolio/HoldingDetailBreakdown";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { HoldingInlineChart } from "@/components/portfolio/HoldingInlineChart";
import {
  dailyChangeLabel,
  formatTrQuantity,
  holdingDetailHeading,
} from "@/components/portfolio/portfolioPresentation";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { chartChromeOptions, chartPaletteFor } from "@/components/theme/themeTokens";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import {
  PRIVACY_MASK,
  chartSeriesPriceFormat,
  computeBenchmarkComparison,
  computeBenchmarkSvgGeometry,
  formatAxisQuote,
  type HoldingDailyPerformance,
  type OhlcPoint,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

function bar(time: string, close: number): OhlcPoint {
  return { time, open: close, high: close, low: close, close, value: close };
}

function holding(partial: Partial<HoldingRecord> & Pick<HoldingRecord, "id" | "symbol" | "assetClass">): HoldingRecord {
  return {
    name: partial.symbol,
    currency: "TRY",
    quantity: "1",
    costTry: "10.00",
    marketValueTry: "12.00",
    ...partial,
  };
}

function daily(partial: Partial<HoldingDailyPerformance> & Pick<HoldingDailyPerformance, "id" | "symbol" | "assetClass">): HoldingDailyPerformance {
  return {
    currency: "TRY",
    currentValue: "12.00",
    previousValue: "10.00",
    dailyDelta: "4.50",
    dailyChangePct: "1.25",
    rawChangePct: "1.25",
    fxApplied: false,
    fxFallbackUsed: false,
    ...partial,
  };
}

async function mount(node: ReactNode, isPrivate = false) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(createElement(PrivacyProvider, { defaultPrivate: isPrivate }, node));
  });
  return host;
}

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => root.unmount());
  }
  document.body.innerHTML = "";
});

describe("Benchmark kartı eksen, lejant ve dar aralık", () => {
  const portfolio = [bar("2026-11-02", 100), bar("2026-11-06", 100.2), bar("2026-11-10", 100.5)];
  const usd = [bar("2026-11-02", 40), bar("2026-11-06", 40.1), bar("2026-11-10", 40.2)];

  it("eksen yüzdeleri TR biçimindedir ve dar aralıkta NaN üretmez", () => {
    expect(formatAxisPctTr("12.4")).toBe("+%12,4");
    expect(formatAxisPctTr("0")).toBe("%0");
    expect(formatAxisPctTr("-4.2")).toBe("-%4,2");
    expect(formatAxisPctTr("0.5")).toBe("+%0,5");
    expect(formatAxisPctTr("NaN")).toBe("%0");

    const comparison = computeBenchmarkComparison({
      benchmarkId: "USD",
      portfolioPoints: portfolio,
      benchmarkPoints: usd,
      range: "1A",
    });
    const geometry = computeBenchmarkSvgGeometry(
      comparison.points,
      BENCHMARK_SVG_FRAME.width,
      BENCHMARK_SVG_FRAME.height,
      BENCHMARK_SVG_FRAME.padding,
    );
    for (const value of [geometry.zeroY, geometry.plotLeft, geometry.plotRight, geometry.plotTop, geometry.plotBottom]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(geometry.zeroY).toBeGreaterThanOrEqual(geometry.plotTop);
    expect(geometry.zeroY).toBeLessThanOrEqual(geometry.plotBottom);
    expect(geometry.portfolioPolyline).not.toContain("NaN");
    expect(geometry.benchmarkPolyline).not.toContain("NaN");
  });

  it("lejant renkleri çizgiyle aynıdır, eksenler çakışmaz ve gizlilik fiyatı maskeler", async () => {
    const node = createElement(PortfolioBenchmarkCompareCard, {
      portfolioPoints: portfolio,
      defaultBenchmarkId: "USD",
      defaultRange: "1A",
      benchmarkHistoriesOverride: { USD: usd },
    });
    const host = await mount(node);
    const yMax = host.querySelector('[data-testid="benchmark-y-max"]');
    const yMin = host.querySelector('[data-testid="benchmark-y-min"]');
    const xStart = host.querySelector('[data-testid="benchmark-x-start"]');
    const xEnd = host.querySelector('[data-testid="benchmark-x-end"]');
    expect(yMax?.textContent).toMatch(/%/);
    expect(yMax?.textContent).not.toMatch(/\d\.\d/);
    expect(yMin?.textContent).not.toMatch(/\d\.\d/);
    expect(Number(xStart?.getAttribute("y"))).toBeGreaterThan(Number(yMin?.getAttribute("y")));
    expect(Number(xEnd?.getAttribute("x"))).toBeLessThanOrEqual(BENCHMARK_SVG_FRAME.width);
    expect(Number(yMax?.getAttribute("x"))).toBeGreaterThan(0);
    expect(host.querySelector('[data-testid="benchmark-legend-portfolio-swatch"] rect')?.getAttribute("fill")).toBe(
      host.querySelector('[data-testid="benchmark-portfolio-line"]')?.getAttribute("stroke"),
    );
    expect(host.querySelector('[data-testid="benchmark-legend-target-swatch"] rect')?.getAttribute("fill")).toBe(
      BENCHMARK_TARGET_COLOR,
    );
    expect(host.querySelector('[data-testid="benchmark-portfolio-line"]')?.getAttribute("stroke")).toBe(
      BENCHMARK_PORTFOLIO_COLOR,
    );

    const privateHost = await mount(node, true);
    const confirm = privateHost.querySelector('[data-testid="benchmark-price-confirm"]')?.textContent ?? "";
    expect(confirm).toContain(PRIVACY_MASK);
    expect(confirm).not.toContain("40,00");
  });
});

describe("Varlık detay çekmecesi başlık, 24s değişim ve TR sayı", () => {
  it("ARBUSDT başlığı tekrar etmez; fon, BIST ve altın başlıkları sade kalır", () => {
    expect(holdingDetailHeading({ symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO" })).toEqual({
      title: "ARB",
      subtitle: "Arbitrum",
      chip: "Kripto · USDT",
    });
    expect(holdingDetailHeading({ symbol: "ARBUSDT", name: "ARBUSDT", assetClass: "CRYPTO" }).subtitle).toBe(
      "Kripto · USDT",
    );
    expect(holdingDetailHeading({ symbol: "ARBUSDT", name: "ARB · ARBUSDT", assetClass: "CRYPTO" }).title).toBe("ARB");
    expect(holdingDetailHeading({ symbol: "ARBUSDT", name: "ARB · ARBUSDT", assetClass: "CRYPTO" }).subtitle).toBe(
      "Kripto · USDT",
    );
    expect(holdingDetailHeading({ symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST" })).toMatchObject({
      title: "THYAO",
      subtitle: "Türk Hava Yolları",
      chip: "BIST · TRY",
    });
    expect(holdingDetailHeading({ symbol: "AFT", name: "Ak Portföy", assetClass: "FUND", subType: "MENKUL_KIYMET" }).chip).toBe(
      "Fon · TRY",
    );
    expect(
      holdingDetailHeading({ symbol: "AEF", name: "Emeklilik", assetClass: "FUND", subType: "EMEKLILIK" }).chip,
    ).toBe("BEFAS · TRY");
    expect(holdingDetailHeading({ symbol: "GRAM-ALTIN", name: "Gram Altın", assetClass: "COMMODITY" }).chip).toBe(
      "Altın · TRY",
    );
    expect(dailyChangeLabel("CRYPTO")).toBe("24s Değişim");
    expect(dailyChangeLabel("BIST")).toBe("Günlük Değişim");
    expect(dailyChangeLabel("FUND")).toBe("Günlük Değişim");
    expect(formatTrQuantity("12.5")).toBe("12,5");
    expect(formatTrQuantity("0.0084")).toBe("0,0084");
  });

  it("kriptoda 24s, BIST'te günlük etiket ve küçük fiyatta TR biçimi kullanır", () => {
    const arb = holding({
      id: "h-arb",
      symbol: "ARBUSDT",
      name: "Arbitrum",
      assetClass: "CRYPTO",
      currency: "USD",
      quantity: "12.5",
      unitPrice: "0.4521",
      averageCostUsdHistorical: "0.00842",
      marketValueTry: "200.00",
      costTry: "180.00",
    });
    const row = daily({ id: "h-arb", symbol: "ARBUSDT", assetClass: "CRYPTO" });
    const openHtml = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(HoldingDetailSheet, {
        holding: arb,
        usdTryRate: "40.00",
        holdingDaily: row,
        onClose: () => {},
        portfolioBreakdown: [
          arb,
          holding({ id: "h-arb-2", symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO", currency: "USD", quantity: "2" }),
        ],
        dailyByHoldingId: new Map([["h-arb", row]]),
      })),
    );
    expect(openHtml).toContain(">ARB</h3>");
    expect(openHtml).toContain("Arbitrum");
    expect(openHtml).toContain("Kripto · USDT");
    expect(openHtml).not.toContain("ARBUSDT");
    expect(openHtml).not.toContain("ARB · ARBUSDT");
    expect(openHtml).toContain("24s Değişim");
    expect(openHtml).toContain("16,00");
    expect(openHtml).toContain("0,4000");
    expect(openHtml).toContain("0,00842");
    expect(openHtml).toContain("12,5");
    expect(openHtml).toContain("+%1,25");
    expect(openHtml).not.toContain("0.4521");
    expect(openHtml).not.toContain("0.00842");
    expect(openHtml).not.toContain("1.25");

    const bistHtml = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(HoldingDetailSheet, {
        holding: holding({
          id: "h-thy",
          symbol: "THYAO.IS",
          name: "Türk Hava Yolları",
          assetClass: "BIST",
          quantity: "10",
          unitPrice: "1245.80",
        }),
        usdTryRate: "40.00",
        onClose: () => {},
      })),
    );
    expect(bistHtml).toContain(">THYAO</h3>");
    expect(bistHtml).toContain("Günlük Değişim");
    expect(bistHtml).not.toContain("24s Değişim");
    expect(bistHtml).toContain("1,20");
    expect(bistHtml).not.toContain("1245.80");

    const privateHtml = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: true }, createElement(HoldingDetailSheet, {
        holding: arb,
        usdTryRate: "40.00",
        holdingDaily: row,
        onClose: () => {},
      })),
    );
    expect(privateHtml).toContain(`data-testid="detail-quantity">${PRIVACY_MASK}<`);
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain("16,00");
    expect(privateHtml).not.toContain("0,4000");
    expect(privateHtml).not.toContain("0,00842");
    expect(privateHtml).not.toContain("12,5");
  });

  it("kırılım satırı varlık sınıfına göre değişim etiketini basar", () => {
    const html = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(HoldingDetailBreakdown, {
        items: [
          holding({ id: "b1", symbol: "THYAO.IS", assetClass: "BIST", quantity: "3.5" }),
          holding({ id: "b2", symbol: "AFT", assetClass: "FUND", quantity: "1" }),
        ],
        portfolios: [],
        formatQty: formatTrQuantity,
      })),
    );
    expect(html).toContain("Günlük Değişim");
    expect(html).not.toContain("24s Değişim");
    expect(html).toContain("3,5");
    expect(html).not.toContain("3.5");
  });
});

describe("Sağ fiyat ekseni ve basamak hassasiyeti", () => {
  it("dar mobil ekseni görünür tutar ve küçük fiyatı 0,00 yapmaz", () => {
    for (const theme of ["dark", "light"] as const) {
      const palette = chartPaletteFor(theme);
      const scale = chartChromeOptions(palette).rightPriceScale;
      expect(scale.visible).toBe(true);
      expect(scale.autoScale).toBe(true);
      expect(scale.minimumWidth).toBeGreaterThanOrEqual(72);
      expect(scale.scaleMargins.top).toBeGreaterThan(0);
      expect(scale.scaleMargins.bottom).toBeGreaterThan(0);
      expect(palette.text.startsWith("#")).toBe(true);
      expect(palette.background.startsWith("#")).toBe(true);
      expect(palette.text).not.toBe(palette.background);
    }
    expect(formatAxisQuote("0.4521", "USD")).toBe("0,4521 $");
    expect(formatAxisQuote("0.00842", "USD")).toBe("0,00842 $");
    expect(formatAxisQuote("0.0084", "USD")).toBe("0,0084 $");
    expect(formatAxisQuote("1245.8", "TRY")).toBe("1.245,80 ₺");
    const fine = chartSeriesPriceFormat([
      { open: 0.00842, high: 0.0085, low: 0.0083, close: 0.00842, value: 0.00842 },
    ]);
    expect(fine.precision).toBeGreaterThanOrEqual(5);
    expect(fine.minMove).toBeLessThanOrEqual(0.00001);
    expect(chartSeriesPriceFormat([{ open: 1245.8, high: 1250, low: 1240, close: 1245.8, value: 1245.8 }]).precision).toBe(2);

    const chartHtml = renderToStaticMarkup(
      createElement(ThemeProvider, null, createElement(PrivacyProvider, { defaultPrivate: false }, createElement(LightweightMarketChart, {
        title: "ARB",
        points: [{ time: "2026-12-01", open: 0.4521, high: 0.46, low: 0.44, close: 0.4521, value: 0.4521 }],
        currency: "USD",
        timeframe: "1A",
        onTimeframeChange: () => {},
      }))),
    );
    expect(chartHtml).toContain('data-right-price-scale="visible"');
    expect(chartHtml).toContain("0,4521");
    expect(chartHtml).not.toContain("0.4521");

    const inlineHtml = renderToStaticMarkup(
      createElement(ThemeProvider, null, createElement(PrivacyProvider, { defaultPrivate: false }, createElement(HoldingInlineChart, {
        holding: holding({ id: "h-arb", symbol: "ARBUSDT", name: "Arbitrum", assetClass: "CRYPTO", currency: "USD" }),
        usdTryRate: "40",
      }))),
    );
    expect(inlineHtml).toContain('data-right-price-scale="visible"');
  });
});
