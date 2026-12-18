import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { PortfolioPerformanceSection } from "@/components/portfolio/PortfolioPerformanceSection";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  summarizeAssetAllocation,
} from "@/core/finance";

describe("Faz 15B — Özet hiyerarşisi", () => {
  it("röntgen, dağılım, değer eğrisi, kapalı hızlı giriş ve alt blok sırasını korur", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "100000",
      totalCostTry: "80000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "1000000",
      fireProgressPct: "10.00",
      fireYearsPart: 8,
      fireMonthsPart: 2,
    });
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewTab, {
          financialXRay: xray,
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          displayNetCashflow: "12000",
          savingsRatePct: "25.00",
          quickEntrySlot: createElement("p", { "data-testid": "quick-entry-marker" }, "2 Dokunuşlu Giriş"),
          allocation: summarizeAssetAllocation([]),
          onOpenPortfolioTab: () => {},
          onOpenFireTab: () => {},
        }),
      ),
    );

    const order = [
      'data-testid="financial-xray-card"',
      'data-testid="overview-compass-card"',
      'data-testid="overview-debt-card"',
      'data-testid="overview-allocation-card"',
      'data-testid="overview-recent-records-card"',
    ].map((token) => html.indexOf(token));

    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).not.toContain('data-testid="overview-month-card"');
    expect(html).not.toContain('data-testid="overview-primary-visuals"');
    expect(html).not.toContain('data-testid="overview-performance-inflation-card"');
    expect(html).not.toContain('data-testid="asset-allocation-card"');
    expect(html).not.toContain('data-testid="overview-action-strip"');
    expect(html).not.toContain('data-testid="overview-secondary-block"');
    expect(html).not.toContain("crypto-watch-toggle");
    expect(html).not.toContain("Birikim Hedef Projeksiyonu");
    expect(html).not.toContain("quick-entry-marker");
    expect(html).not.toContain("stacked-allocation-card");
    expect(html).not.toContain('data-testid="holdings-market-list"');
    expect(html).not.toContain('data-testid="overview-holdings"');

    const perfHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioPerformanceSection, {
          financialXRay: xray,
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          portfolioOhlcPoints: buildPortfolioValueHistory("100000", "80000", "1A"),
          portfolioTimeframe: "1A",
          onPortfolioTimeframeChange: () => {},
          allocation: summarizeAssetAllocation([]),
          onOpenPortfolioTab: () => {},
        }),
      ),
    );
    const perfOrder = [
      'data-testid="overview-primary-visuals"',
      "Portföy Değer Eğrisi",
      'data-testid="overview-performance-inflation-card"',
      'data-testid="asset-allocation-card"',
    ].map((token) => perfHtml.indexOf(token));
    expect(perfOrder.every((index) => index >= 0)).toBe(true);
    expect([...perfOrder].sort((a, b) => a - b)).toEqual(perfOrder);
    expect(perfHtml.match(/asset-allocation-card/g)).toHaveLength(1);
  });
});
