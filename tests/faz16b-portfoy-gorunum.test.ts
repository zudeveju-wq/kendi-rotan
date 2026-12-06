// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { buildDashboardInsights } from "@/components/dashboard/dashboardInsights";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { buildDonutSlices, DONUT_OTHER_KEY } from "@/components/portfolio/portfolioPresentation";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  createAssetHolding,
  formatMoney,
  groupPortfolioHoldings,
  summarizeAssetAllocation,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function cryptoHolding(index: number, value: string) {
  return createAssetHolding({
    id: `c${index}`,
    symbol: `C${index}`,
    name: `Kripto ${index}`,
    assetClass: "CRYPTO",
    currency: "TRY",
    quantity: "2",
    marketValueTry: value,
    costTry: "10.00",
  });
}

const BIST = createAssetHolding({
  id: "b1",
  symbol: "THYAO.IS",
  name: "THY",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "1",
  marketValueTry: "100.00",
  costTry: "80.00",
});

const CRYPTO_VALUES = ["80.00", "70.00", "60.00", "50.00", "40.00", "30.00", "20.00", "5.00"];

function sampleHoldings() {
  return [...CRYPTO_VALUES.map((value, index) => cryptoHolding(index + 1, value)), BIST];
}

async function render(node: ReactNode): Promise<{ root: Root; host: HTMLDivElement }> {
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

describe("Faz 16B — portföy görünümü, dinamik donut ve TR etiketi", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("8+ dilimi ilk 7 + Diğer olarak toplar, 7 dilimi olduğu gibi bırakır", () => {
    const eight = CRYPTO_VALUES.map((value, index) => ({
      key: `c${index + 1}`,
      label: `C${index + 1}`,
      valueTry: value,
    })).reverse();
    const rolled = buildDonutSlices(eight);
    expect(rolled).toHaveLength(8);
    expect(rolled.map((slice) => slice.assetClass)).toEqual([
      "c1",
      "c2",
      "c3",
      "c4",
      "c5",
      "c6",
      "c7",
      DONUT_OTHER_KEY,
    ]);
    expect(rolled[7]).toMatchObject({ label: "Diğer", valueTry: "5.00" });
    expect(buildDonutSlices(eight.slice(0, 7))).toHaveLength(7);
    expect(buildDonutSlices(eight.slice(0, 7)).some((slice) => slice.assetClass === DONUT_OTHER_KEY)).toBe(
      false,
    );
  });

  it("Değer ve Kâr / Zarar geçişinde satır düzeni değişir; açık kategori donutu odaklar", async () => {
    const holdings = sampleHoldings();
    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(holdings),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    expect(host.querySelector('[data-testid="portfolio-view-value"]')?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(host.textContent).toContain("/USDT");
    expect(host.querySelector(".kr-holding-row")).toBeTruthy();
    expect(host.textContent).not.toContain("Birim Fiyat");
    expect(host.querySelector('[data-testid="allocation-donut-center"]')?.textContent).toContain("Toplam");
    expect(host.querySelector("[data-donut-scope]")?.getAttribute("data-donut-scope")).toBe("portfolio");

    await click(host, "portfolio-view-pnl");
    expect(host.querySelector('[data-testid="portfolio-view-pnl"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-view-mode="pnl"]')?.textContent).toContain("Net K/Z");
    expect(host.textContent).not.toContain("Birim Fiyat");
    expect(host.querySelector(".kr-pnl-pill")).toBeTruthy();

    await click(host, "portfolio-view-value");
    expect(host.querySelector(".kr-holding-row")).toBeTruthy();

    await click(host, "category-group-toggle-CRYPTO");
    expect(host.querySelector('[data-testid="allocation-donut-center"]')?.getAttribute("data-center-mode")).toBe(
      "total",
    );
    await click(host, "category-group-toggle-CRYPTO");
    const center = host.querySelector('[data-testid="allocation-donut-center"]');
    expect(center?.getAttribute("data-center-mode")).toBe("category");
    expect(center?.textContent).toContain("Kripto");
    expect(host.querySelector("[data-donut-scope]")?.getAttribute("data-donut-scope")).toBe("category");
    const donut = host.querySelector('[data-testid="allocation-donut-chart"]');
    expect(donut?.querySelector('[data-testid="allocation-donut-segment-DIGER"]')).toBeTruthy();
    expect(donut?.querySelector('[data-testid="allocation-donut-segment-c8"]')).toBeNull();
    expect(donut?.querySelector('[data-testid="allocation-donut-segment-c1"]')).toBeTruthy();

    await click(host, "portfolio-view-pnl");
    expect(center?.textContent).toContain("Kripto");
    expect(center?.textContent).not.toContain("Toplam");

    await click(host, "category-group-toggle-CRYPTO");
    expect(host.querySelector('[data-testid="allocation-donut-center"]')?.getAttribute("data-center-mode")).toBe(
      "total",
    );
    expect(host.querySelector('[data-testid="allocation-donut-segment-CRYPTO"]')).toBeTruthy();

    await act(async () => {
      root.unmount();
    });
  });

  it("Gizlilik Modu donut merkezini, birim fiyatı ve kategori tutarını maskeler", () => {
    const holdings = sampleHoldings();
    const summary = summarizeAssetAllocation(holdings);
    const group = groupPortfolioHoldings(holdings).find((item) => item.assetClass === "CRYPTO");
    const privateDonut = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(AssetAllocationCard, {
          summary,
          donutFocus: {
            label: "Kripto",
            amountTry: "355.00",
            slices: buildDonutSlices(
              CRYPTO_VALUES.map((value, index) => ({
                key: `c${index + 1}`,
                label: `C${index + 1}`,
                valueTry: value,
              })),
            ),
          },
        }),
      ),
    );
    expect(privateDonut).toContain(PRIVACY_MASK);
    expect(privateDonut).toContain('data-center-mode="category"');
    expect(privateDonut).not.toContain("355");
    expect(privateDonut).not.toContain("80,00");

    const privateGroup = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioCategoryGroup, {
          group: group!,
          isExpanded: true,
          onToggle: () => {},
          onSelectDetail: () => {},
          viewMode: "value",
        }),
      ),
    );
    expect(privateGroup).toContain(`${PRIVACY_MASK} adet`);
    expect(privateGroup).not.toContain("Birim Fiyat");
    expect(privateGroup).not.toContain("80,00");
    expect(privateGroup).not.toContain("1234");
  });

  it("Halka Arz kartı Hesaplayıcı rozeti taşır ve tutarı gizler", () => {
    const insights = buildDashboardInsights("420000");
    const profit = formatMoney(insights.ipoScenario.finalNetProfitTry, "TRY", false);
    const openHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(TrMarketSummaryCard, {
          dividendSummary: insights.dividendSummary,
          besSummary: insights.besSummary,
          realReturn: insights.realReturn,
          ipoScenario: insights.ipoScenario,
        }),
      ),
    );
    expect(openHtml).toContain('data-testid="ipo-calculator-badge"');
    expect(openHtml).toContain("Hesaplayıcı");
    expect(openHtml).toContain("Halka Arz");
    expect(openHtml).toContain(profit);

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(TrMarketSummaryCard, {
          dividendSummary: insights.dividendSummary,
          besSummary: insights.besSummary,
          realReturn: insights.realReturn,
          ipoScenario: insights.ipoScenario,
        }),
      ),
    );
    expect(privateHtml).toContain("Hesaplayıcı");
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain(profit);
  });
});
