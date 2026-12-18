// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { PortfolioPerformanceSection } from "@/components/portfolio/PortfolioPerformanceSection";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  calculateFinancialXRay,
  createAssetHolding,
  summarizeAssetAllocation,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const BIST = createAssetHolding({
  id: "b1",
  symbol: "THYAO.IS",
  name: "Türk Hava Yolları",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "10",
  marketValueTry: "320000",
  costTry: "250000",
});

const CRYPTO = createAssetHolding({
  id: "c1",
  symbol: "BTCUSDT",
  name: "Bitcoin",
  assetClass: "CRYPTO",
  currency: "USD",
  quantity: "0.5",
  marketValueTry: "240000",
  costTry: "180000",
});

function xray() {
  return calculateFinancialXRay({
    totalPortfolioTry: "560000",
    totalCostTry: "430000",
    usdTryRate: "36.00",
    annualInflationPct: "44.00",
    fireTargetTry: "1000000",
    fireProgressPct: "56.00",
    fireYearsPart: 4,
    fireMonthsPart: 2,
  });
}

function overview(holdings = [BIST, CRYPTO]) {
  return createElement(
    PrivacyProvider,
    { defaultPrivate: false },
    createElement(OverviewTab, {
      financialXRay: xray(),
      displayCurrency: "TRY",
      usdTryRate: "36.00",
      displayNetCashflow: "1000",
      savingsRatePct: "10.00",
      holdings,
      allocation: summarizeAssetAllocation(holdings),
      onOpenPortfolioTab: () => {},
      onOpenFireTab: () => {},
    }),
  );
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root, host };
}

async function click(host: ParentNode, testId: string) {
  const button = host.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  if (!button) throw new Error(`${testId} bulunamadı`);
  await act(async () => {
    button.click();
  });
}

describe("Faz 16K — üst dağılım ve Binance liste", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("özette Net Varlık, Borç, Dağılım şeridi ve Son İşlemler yer alır; Varlıklarım Performans'ta grafikler sırayı korur", () => {
    const html = renderToStaticMarkup(overview());
    const overviewOrder = [
      'data-testid="financial-xray-card"',
      'data-testid="overview-debt-card"',
      'data-testid="overview-allocation-card"',
      'data-testid="overview-recent-records-card"',
    ].map((token) => html.indexOf(token));
    expect(overviewOrder.every((index) => index >= 0)).toBe(true);
    expect([...overviewOrder].sort((a, b) => a - b)).toEqual(overviewOrder);
    expect(html).not.toContain('data-testid="overview-month-card"');
    expect(html).not.toContain('data-testid="holdings-market-list"');
    expect(html).not.toContain('data-testid="overview-holdings"');

    const perfHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioPerformanceSection, {
          financialXRay: xray(),
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          portfolioTimeframe: "1A",
          onPortfolioTimeframeChange: () => {},
          holdings: [BIST, CRYPTO],
          allocation: summarizeAssetAllocation([BIST, CRYPTO]),
          onOpenPortfolioTab: () => {},
        }),
      ),
    );
    const perfOrder = [
      'data-testid="overview-primary-visuals"',
      'data-testid="overview-performance-inflation-card"',
      'data-testid="asset-allocation-card"',
    ].map((token) => perfHtml.indexOf(token));
    expect(perfOrder.every((index) => index >= 0)).toBe(true);
    expect([...perfOrder].sort((a, b) => a - b)).toEqual(perfOrder);
  });

  it("portföy kartında kompakt dağılım çubuğu, varlık listesi ve kategori gruplarından önce render edilir", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: [BIST, CRYPTO],
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation([BIST, CRYPTO]),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );
    const allocationAt = html.indexOf('data-testid="portfolio-allocation-strip"');
    const marketListAt = html.indexOf('data-testid="holdings-market-list"');
    const listAt = html.indexOf('data-testid="category-group-');
    expect(allocationAt).toBeGreaterThanOrEqual(0);
    expect(marketListAt).toBeGreaterThan(allocationAt);
    expect(listAt).toBeGreaterThan(marketListAt);
  });

  it("portföy sekmesinde kategori sekmesi listeyi süzer, sıralama başlığı seçilir ve detay sheet açılır", async () => {
    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: [BIST, CRYPTO],
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation([BIST, CRYPTO]),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );
    expect(host.querySelector('[data-testid="holdings-market-list"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="portfolio-sort-value"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="category-group-BIST"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="category-group-CRYPTO"]')).toBeTruthy();

    await click(host, "category-filter-BIST");
    expect(host.querySelector('[data-testid="category-filter-BIST"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="category-group-BIST"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="category-group-CRYPTO"]')).toBeNull();

    await click(host, "portfolio-sort-symbol");
    expect(host.querySelector('[data-testid="portfolio-sort-symbol"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(
      host.querySelector('[data-testid="category-group-toggle-BIST"]')?.getAttribute("aria-expanded"),
    ).toBe("true");
    expect(host.querySelector('[data-testid="holding-row-b1"]')?.getAttribute("data-symbol")).toBe("THYAO.IS");

    await click(host, "holding-detail-trigger-b1");
    expect(document.querySelector('[data-testid="holding-detail-sheet"]')).toBeTruthy();

    await act(async () => {
      root.unmount();
    });
  });

  it("lejant rengi dilimle eşleşir, tıklama vurgular, gizlilik tutarı maskeler", async () => {
    const summary = summarizeAssetAllocation([BIST, CRYPTO]);
    const { root, host } = await render(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(AssetAllocationCard, { summary })),
    );
    const swatch = host.querySelector('[data-testid="allocation-swatch-BIST"]');
    const segment = host.querySelector('[data-testid="allocation-donut-segment-BIST"]');
    expect(swatch?.getAttribute("data-segment-color")).toBe(segment?.getAttribute("data-segment-color"));
    expect(host.querySelector('[data-testid="allocation-pct-BIST"]')?.textContent).toMatch(/%\d+,\d{2}/);

    await click(host, "allocation-legend-BIST");
    expect(host.querySelector('[data-testid="allocation-legend-BIST"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="allocation-donut-segment-BIST"]')?.getAttribute("data-selected")).toBe(
      "true",
    );

    await act(async () => {
      root.unmount();
    });

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(AssetAllocationCard, { summary }),
      ),
    );
    expect(privateHtml).toContain("BIST");
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).toMatch(/%\d+,\d{2}/);
    expect(privateHtml).not.toContain("320.000");
    expect(privateHtml).not.toContain("240.000");
  });
});
