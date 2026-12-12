// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ChartRangeMinMaxBar,
  computeChartPeriodRange,
} from "@/components/charts/ChartRangeMinMaxBar";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { RealPerformanceInflationCard } from "@/components/dashboard/RealPerformanceInflationCard";
import { ToolsTab } from "@/components/dashboard/ToolsTab";
import {
  buildDashboardInsights,
  buildHumanOverviewSummary,
} from "@/components/dashboard/dashboardInsights";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  calculateFinancialXRay,
  createAssetHolding,
  formatApproxUsd,
  PRIVACY_MASK,
  summarizeAssetAllocation,
  type OhlcPoint,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountElement(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push({ host, root });
  act(() => {
    root.render(element);
  });
  return { host, root };
}

afterEach(() => {
  while (mountedRoots.length > 0) {
    const entry = mountedRoots.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
});

describe("Özet Ana Kart Cilası, Grafik En Düşük/En Yüksek ve Ayarlar Şeffaflık Kutusu", () => {
  it("formatApproxUsd decimal.js ile doğru dolar karşılığı üretir ve gizlilik modunda **** döndürür", () => {
    expect(formatApproxUsd("360000", "36.00", false)).toBe("≈ $10.000");
    expect(formatApproxUsd("1530", "36.00", false)).toBe("≈ $42,50");
    expect(formatApproxUsd("360000", "36.00", true)).toBe(PRIVACY_MASK);
  });

  it("FinancialXRayCard TL tutar altında soluk ≈ $ karşılığını, günlük değişimi ve insan dili özeti gösterir; gizlilik modunda maskeler", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "360000",
      totalCostTry: "300000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "10500000",
      fireProgressPct: "3.43",
      fireYearsPart: 12,
      fireMonthsPart: 4,
      dailyPerformance: {
        currency: "TRY",
        currentValue: "360000.00",
        previousValue: "355800.00",
        dailyDelta: "4200.00",
        dailyChangePct: "1.18",
        coveredCount: 2,
        ignoredCount: 0,
        fxFallbackUsed: false,
        usdTryChangePct: "0.10",
      },
    });

    const summaryLines = [
      "Portföyünün %60'ı ABD Borsaları tarafında.",
      "Son dönemde birikimin pozitif yönde ilerledi.",
    ];

    const { host } = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(
          "div",
          null,
          createElement(FinancialXRayCard, {
            xray,
            displayCurrency: "TRY",
            usdTryRate: "36.00",
            humanSummary: summaryLines,
          }),
          createElement(RealPerformanceInflationCard, {
            xray,
            displayCurrency: "TRY",
            usdTryRate: "36.00",
          }),
        ),
      ),
    );

    expect(host.querySelector('[data-testid="xray-approx-usd"]')?.textContent).toBe("≈ $10.000");
    expect(host.querySelector('[data-testid="xray-daily-pct"]')?.textContent).toBe("+%1,18");
    expect(host.querySelector('[data-testid="overview-human-summary"]')?.textContent).toContain(
      "Portföyünün %60'ı ABD Borsaları tarafında.",
    );

    // Enflasyona karşı alım gücü hesapları (360.000 TL / 1.44 = 250.000 TL; erime = 110.000 TL; başabaş = 432.000 TL; fark = -72.000 TL)
    expect(xray.purchasingPowerTry).toBe("250000.00");
    expect(xray.purchasingPowerErosionTry).toBe("110000.00");
    expect(xray.inflationBreakevenTry).toBe("432000.00");
    expect(xray.inflationGapTry).toBe("-72000.00");
    const inflationCardText = host.querySelector('[data-testid="xray-inflation-card"]')?.textContent ?? "";
    expect(inflationCardText).toContain("Enflasyona Karşı Durum");
    expect(inflationCardText).toContain("Alım gücü kaybı");
    expect(inflationCardText).toContain("Alım gücü karşılığı");
    expect(inflationCardText).toContain("Enflasyon erimesi");

    const { host: privateHost } = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(
          "div",
          null,
          createElement(FinancialXRayCard, {
            xray,
            displayCurrency: "TRY",
            usdTryRate: "36.00",
            humanSummary: summaryLines,
          }),
          createElement(RealPerformanceInflationCard, {
            xray,
            displayCurrency: "TRY",
            usdTryRate: "36.00",
          }),
        ),
      ),
    );

    const maskedUsd = privateHost.querySelector('[data-testid="xray-approx-usd"]');
    expect(maskedUsd?.textContent).toBe(PRIVACY_MASK);
    expect(maskedUsd?.getAttribute("data-privacy-masked")).toBe("true");
    expect(privateHost.querySelector('[data-testid="xray-daily-amt"]')?.textContent).toContain(
      PRIVACY_MASK,
    );
    const maskedInflation = privateHost.querySelector('[data-testid="xray-inflation-card"]')?.textContent ?? "";
    expect(maskedInflation).toContain(PRIVACY_MASK);
    expect(maskedInflation).not.toContain("250.000");
    expect(maskedInflation).not.toContain("110.000");
    expect(maskedInflation).not.toContain("72.000");
  });

  it("ChartRangeMinMaxBar seçili dönem için En Düşük ve En Yüksek değerlerini decimal.js ile hesaplar ve gizlilik modunda maskeler", () => {
    const points: OhlcPoint[] = [
      { time: "2026-11-01", open: 100000, high: 105000, low: 98500.25, close: 102000, value: 102000 },
      { time: "2026-11-15", open: 102000, high: 124500.75, low: 101000, close: 120000, value: 120000 },
    ];

    const range = computeChartPeriodRange(points);
    expect(range).toEqual({ min: "98500.25", max: "124500.75" });

    const { host } = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(ChartRangeMinMaxBar, { points, currency: "TRY" }),
      ),
    );

    const bar = host.querySelector('[data-testid="chart-period-minmax"]');
    expect(bar?.textContent).toContain("En Düşük:");
    expect(bar?.textContent).toContain("98.500,25 TL");
    expect(bar?.textContent).toContain("En Yüksek:");
    expect(bar?.textContent).toContain("124.500,75 TL");

    const { host: maskedHost } = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(ChartRangeMinMaxBar, { points, currency: "TRY" }),
      ),
    );
    expect(maskedHost.querySelector('[data-testid="chart-period-min"]')?.textContent).toContain(
      PRIVACY_MASK,
    );
    expect(maskedHost.querySelector('[data-testid="chart-period-max"]')?.textContent).toContain(
      PRIVACY_MASK,
    );
  });

  it("buildHumanOverviewSummary veri varken 2 sade Türkçe özet cümlesi, veri yokken sakin boş durum döndürür", () => {
    const emptySummary = buildHumanOverviewSummary({
      allocation: summarizeAssetAllocation([]),
      netWorthTry: "0",
      totalCostTry: "0",
    });
    expect(emptySummary).toHaveLength(1);
    expect(emptySummary[0]).toContain("Henüz kayıtlı birikimin yok");

    const holdings = [
      createAssetHolding({
        id: "h-1",
        symbol: "VOO",
        name: "Vanguard S&P 500",
        assetClass: "US_EQUITY",
        currency: "USD",
        quantity: "10",
        marketValueTry: "700000",
        costTry: "550000",
      }),
      createAssetHolding({
        id: "h-2",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "300000",
        costTry: "250000",
      }),
    ];

    const positiveLines = buildHumanOverviewSummary({
      allocation: summarizeAssetAllocation(holdings),
      netWorthTry: "1000000",
      totalCostTry: "800000",
    });
    expect(positiveLines).toHaveLength(2);
    expect(positiveLines[0]).toBe("Portföyünün %70'i ABD Borsaları tarafında.");
    expect(positiveLines[1]).toContain("pozitif seyir izledi");

    const negativeLines = buildHumanOverviewSummary({
      allocation: summarizeAssetAllocation(holdings),
      netWorthTry: "700000",
      totalCostTry: "800000",
    });
    expect(negativeLines[1]).toContain("negatif seyir izledi");
  });

  it("ToolsTab içinde 6 satırlık 'Verin nereye gidiyor?' şeffaflık tablosunu gösterir", () => {
    const state = createDefaultState();
    const { host } = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(ToolsTab, {
          state,
          insights: buildDashboardInsights("420000"),
          besSettings: state.besSettings!,
          isAndroidApp: false,
          onUpdateBesSettings: vi.fn(),
          onResetToDemo: vi.fn(),
          onClearAll: vi.fn(),
          onRestoreState: vi.fn(),
        }),
      ),
    );

    const box = host.querySelector('[data-testid="data-transparency-box"]');
    expect(box).not.toBeNull();
    expect(box?.textContent).toContain("Verin nereye gidiyor?");

    const items = box?.querySelectorAll('[data-testid="transparency-item"]');
    expect(items?.length).toBe(6);
    expect(items?.[0]?.textContent).toContain("Portföy, işlemler, bütçe, BES ve özel kategoriler");
    expect(items?.[0]?.textContent).toContain("localStorage");
    expect(items?.[1]?.textContent).toContain("drive.appdata");
    expect(items?.[3]?.textContent).toContain("kr_blackbox_v1");
    expect(items?.[4]?.textContent).toContain("anonymous_daily_error_counts");
    expect(items?.[5]?.textContent).toContain("Neon/CDN");
  });
});
