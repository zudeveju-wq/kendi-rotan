// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import {
  formatCompactPct,
  holdingCategorySharePct,
  holdingPortfolioSharePct,
} from "@/components/portfolio/portfolioPresentation";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  createAssetHolding,
  summarizeAssetAllocation,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HOLDINGS = [
  createAssetHolding({
    id: "bist-thyao",
    symbol: "THYAO.IS",
    name: "Türk Hava Yolları",
    assetClass: "BIST",
    currency: "TRY",
    quantity: "100",
    marketValueTry: "5000.00",
    costTry: "4000.00",
  }),
  createAssetHolding({
    id: "crypto-btc",
    symbol: "BTCUSDT",
    name: "Bitcoin",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "0.01",
    marketValueTry: "2225.00",
    costTry: "2000.00",
  }),
  createAssetHolding({
    id: "crypto-eth",
    symbol: "ETHUSDT",
    name: "Ethereum",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "0.1",
    marketValueTry: "1300.00",
    costTry: "1200.00",
  }),
  createAssetHolding({
    id: "crypto-sol",
    symbol: "SOLUSDT",
    name: "Solana",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "1",
    marketValueTry: "700.00",
    costTry: "600.00",
  }),
  createAssetHolding({
    id: "crypto-avax",
    symbol: "AVAXUSDT",
    name: "Avalanche",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "2",
    marketValueTry: "475.00",
    costTry: "400.00",
  }),
  createAssetHolding({
    id: "crypto-link",
    symbol: "LINKUSDT",
    name: "Chainlink",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "5",
    marketValueTry: "200.00",
    costTry: "180.00",
  }),
  createAssetHolding({
    id: "crypto-dot",
    symbol: "DOTUSDT",
    name: "Polkadot",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "10",
    marketValueTry: "100.00",
    costTry: "90.00",
  }),
];

async function render(node: ReactNode): Promise<{ root: Root; host: HTMLDivElement }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root, host };
}

async function click(host: HTMLElement, testId: string): Promise<void> {
  const target = host.querySelector(`[data-testid="${testId}"]`);
  expect(target, `${testId} bulunamadı`).toBeTruthy();
  await act(async () => {
    target!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("Kategori içi ürün dağılımı ve ağırlık çubuğu", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("holdingPortfolioSharePct ve holdingCategorySharePct sıfır/negatif toplamda Poka-Yoke 0.00 döner", () => {
    expect(holdingPortfolioSharePct("2225.00", "10000.00")).toBe("22.25");
    expect(holdingCategorySharePct("2225.00", "5000.00")).toBe("44.50");
    expect(formatCompactPct("44.50")).toBe("44,5");
    expect(holdingCategorySharePct("500.00", "0")).toBe("0.00");
    expect(holdingCategorySharePct("500.00", "-100")).toBe("0.00");
    expect(holdingPortfolioSharePct("-50", "1000")).toBe("0.00");
  });

  it("Tümü seçiliyken makro kategorileri, Kripto seçilince ilk 4 ürün + Diğer kırılımını gösterir ve sıfırlanabilir", async () => {
    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(HOLDINGS),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    const strip = () => host.querySelector('[data-testid="portfolio-allocation-strip"]');
    expect(strip()?.getAttribute("data-mode")).toBe("portfolio");
    expect(strip()?.textContent).toContain("BIST");
    expect(strip()?.textContent).toContain("Kripto");
    expect(strip()?.textContent).toContain("%50,0");

    // Kripto seçilince üst şerit ürün bazlı kırılıma (ilk 4 + Diğer) döner
    await click(host, "allocation-strip-item-CRYPTO");
    expect(strip()?.getAttribute("data-mode")).toBe("category");
    expect(strip()?.textContent).toContain("Kripto Dağılımı");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-crypto-btc"]')?.textContent).toContain("BTC");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-crypto-btc"]')?.textContent).toContain("%44,5");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-crypto-eth"]')?.textContent).toContain("%26,0");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-crypto-sol"]')?.textContent).toContain("%14,0");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-crypto-avax"]')?.textContent).toContain("%9,5");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-OTHER"]')?.textContent).toContain("Diğer");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-OTHER"]')?.textContent).toContain("%6,0");
    expect(host.querySelector('[data-testid="allocation-strip-product-item-crypto-link"]')).toBeNull();

    // Sağdaki Tümü sıfırlama etiketi ile makro görünüme geri döner
    await click(host, "allocation-strip-reset");
    expect(strip()?.getAttribute("data-mode")).toBe("portfolio");
    expect(host.querySelector('[data-testid="category-group-BIST"]')).toBeTruthy();

    await act(async () => {
      root.unmount();
    });
  });

  it("Akordeon açıldığında çift yüzde ve orantılı görsel ağırlık çubuğu render edilir", async () => {
    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(HOLDINGS),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    await click(host, "category-group-toggle-CRYPTO");

    const btcShare = host.querySelector('[data-testid="holding-portfolio-share-crypto-btc"]');
    expect(btcShare?.textContent).toContain("Portföy %22,3");
    expect(btcShare?.textContent).toContain("Kripto %44,5");

    const btcBar = host.querySelector('[data-testid="holding-weight-bar-crypto-btc"]');
    expect(btcBar?.getAttribute("role")).toBe("progressbar");
    expect(btcBar?.getAttribute("aria-valuenow")).toBe("44.5");

    const btcFill = host.querySelector('[data-testid="holding-weight-fill-crypto-btc"]') as HTMLElement | null;
    expect(btcFill?.style.width).toBe("44.50%");

    await act(async () => {
      root.unmount();
    });
  });

  it("Gizlilik Modu açıkken TL tutarları maskelenir, yüzdeler ve ağırlık çubuğu görünür kalır", async () => {
    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioManagerCard, {
          holdings: HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(HOLDINGS),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    await click(host, "allocation-strip-item-CRYPTO");
    const strip = host.querySelector('[data-testid="portfolio-allocation-strip"]');
    expect(strip?.textContent).toContain(PRIVACY_MASK);
    expect(strip?.textContent).not.toContain("5.000");
    expect(strip?.textContent).toContain("BTC");
    expect(strip?.textContent).toContain("%44,5");

    await click(host, "category-group-toggle-CRYPTO");
    const btcShare = host.querySelector('[data-testid="holding-portfolio-share-crypto-btc"]');
    expect(btcShare?.textContent).toContain("Portföy %22,3");
    expect(btcShare?.textContent).toContain("Kripto %44,5");

    const btcFill = host.querySelector('[data-testid="holding-weight-fill-crypto-btc"]') as HTMLElement | null;
    expect(btcFill?.style.width).toBe("44.50%");

    await act(async () => {
      root.unmount();
    });
  });
});
