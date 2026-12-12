// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardChrome } from "@/components/dashboard/DashboardChrome";
import { ToolsAppearanceGroup } from "@/components/dashboard/ToolsTabSections";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import {
  formatSharePctLabel,
  holdingPortfolioSharePct,
} from "@/components/portfolio/portfolioPresentation";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import {
  PRIVACY_MASK,
  createAssetHolding,
  summarizeAssetAllocation,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const BIST_HOLDING = createAssetHolding({
  id: "bist-thyao",
  symbol: "THYAO.IS",
  name: "Türk Hava Yolları",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "10",
  marketValueTry: "4170.00",
  costTry: "3500.00",
});

const CRYPTO_HOLDING = createAssetHolding({
  id: "crypto-btc",
  symbol: "BTCUSDT",
  name: "Bitcoin",
  assetClass: "CRYPTO",
  currency: "USD",
  quantity: "0.01",
  marketValueTry: "4140.00",
  costTry: "3800.00",
});

const FUND_HOLDING = createAssetHolding({
  id: "fund-aft",
  symbol: "AFT",
  name: "Ak Portföy Yeni Teknolojiler",
  assetClass: "FUND",
  subType: "MENKUL_KIYMET",
  currency: "TRY",
  quantity: "100",
  marketValueTry: "1690.00",
  costTry: "1500.00",
});

const SAMPLE_HOLDINGS = [BIST_HOLDING, CRYPTO_HOLDING, FUND_HOLDING];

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

describe("Paket B — Mobil ferahlık, kompakt dağılım ve ürün bazlı portföy payı", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("Portföy görünümünde duplicate Donut yerine PortfolioAllocationStrip render edilir ve kategori filtreler", async () => {
    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: SAMPLE_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(SAMPLE_HOLDINGS),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    expect(host.querySelector('[data-testid="asset-allocation-card"]')).toBeNull();
    expect(host.querySelector('[data-testid="allocation-donut-chart"]')).toBeNull();

    const strip = host.querySelector('[data-testid="portfolio-allocation-strip"]');
    expect(strip).toBeTruthy();
    expect(strip?.textContent).toContain("%41,7");
    expect(strip?.textContent).toContain("%41,4");
    expect(strip?.textContent).toContain("%16,9");

    // Mobilde ikinci + İşlem Ekle gizli (kr-desktop-only + hidden md:inline-flex)
    const addBtn = host.querySelector('[data-testid="open-trade-entry-button"]');
    expect(addBtn?.className).toContain("kr-desktop-only");
    expect(addBtn?.className).toContain("hidden");
    expect(addBtn?.className).toContain("md:inline-flex");

    // Dilim/etikete tıklayınca ilgili öğe vurgulanır, tekrar tıklayınca sıfırlanır
    await click(host, "allocation-strip-item-CRYPTO");
    expect(host.querySelector('[data-testid="allocation-strip-item-CRYPTO"]')?.getAttribute("aria-pressed")).toBe("true");
    await click(host, "allocation-strip-item-CRYPTO");
    expect(host.querySelector('[data-testid="allocation-strip-item-CRYPTO"]')?.getAttribute("aria-pressed")).toBe("false");

    // Kategori sekmesine tıklayınca ilgili kategori filtrelenir, şerit Kripto Dağılımı'nı gösterir ve akordeon otomatik açılır
    await click(host, "category-filter-CRYPTO");
    expect(host.querySelector('[data-testid="portfolio-allocation-strip"]')?.textContent).toContain("Kripto Dağılımı");
    expect(host.querySelector('[data-testid="category-group-CRYPTO"]')).toBeTruthy();
    expect(
      host.querySelector('[data-testid="category-group-toggle-CRYPTO"]')?.getAttribute("aria-expanded"),
    ).toBe("true");
    expect(host.querySelector('[data-testid="category-group-BIST"]')).toBeNull();

    // Tümü seçilince filtre kalkar ve dağılım şeridi geri gelir
    await click(host, "category-filter-ALL");
    expect(host.querySelector('[data-testid="portfolio-allocation-strip"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="category-group-BIST"]')).toBeTruthy();

    await act(async () => {
      root.unmount();
    });
  });

  it("Gizlilik Modu açıkken PortfolioAllocationStrip toplam tutarı maskeler", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioManagerCard, {
          holdings: SAMPLE_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(SAMPLE_HOLDINGS),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );
    expect(html).toContain(PRIVACY_MASK);
    expect(html).not.toContain("10.000");
  });

  it("Varlık satırında ve HoldingDetailSheet içinde ürün bazlı portföy payı decimal.js ile doğru hesaplanır", async () => {
    expect(holdingPortfolioSharePct("4170.00", "10000.00")).toBe("41.70");
    expect(formatSharePctLabel("41.70")).toBe("%41,70");
    expect(holdingPortfolioSharePct("0", "10000.00")).toBe("0.00");

    const { root, host } = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: SAMPLE_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(SAMPLE_HOLDINGS),
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    await click(host, "category-group-toggle-BIST");
    const rowShare = host.querySelector('[data-testid="holding-portfolio-share-bist-thyao"]');
    expect(rowShare?.textContent).toContain("Pay %41,70");

    await act(async () => {
      root.unmount();
    });

    const detailHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(HoldingDetailSheet, {
          holding: CRYPTO_HOLDING,
          usdTryRate: "36.00",
          totalPortfolioTry: "10000.00",
          onClose: () => {},
        }),
      ),
    );
    expect(detailHtml).toContain('data-testid="detail-portfolio-share"');
    expect(detailHtml).toContain("Portföy Payı %41,40");
  });

  it("Üst barda tema düğmesi yoktur; Ayarlar seçicisi dark light system geçişini yapar", async () => {
    window.matchMedia = (() => ({
      matches: true,
      media: "(prefers-color-scheme: dark)",
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    const { root, host } = await render(
      createElement(
        ThemeProvider,
        null,
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(DashboardChrome, {
            activeTab: "ozet",
            onSelectTab: () => {},
            onAddTrade: () => {},
            tradeEntryBlocked: false,
            displayCurrency: "TRY",
            onToggleCurrency: () => {},
            syncBadge: createElement("span", { "data-testid": "sync-badge" }, "Bulut Güncel"),
          }),
        ),
      ),
    );

    expect(host.querySelector('[data-testid="theme-cycle-button"]')).toBeNull();
    expect(host.querySelector('[data-testid="theme-switcher"]')).toBeNull();
    await act(async () => {
      root.unmount();
    });

    const settings = await render(
      createElement(
        ThemeProvider,
        null,
        createElement(ToolsAppearanceGroup, {
          displayCurrency: "TRY",
          onToggleCurrency: () => {},
          isAndroidApp: false,
        }),
      ),
    );
    expect(settings.host.querySelector('[data-testid="settings-theme-row"]')).toBeTruthy();
    expect(settings.host.querySelector('[data-testid="theme-option-dark"]')?.getAttribute("aria-checked")).toBe("true");
    await click(settings.host, "theme-option-light");
    expect(settings.host.querySelector('[data-testid="theme-option-light"]')?.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    await click(settings.host, "theme-option-system");
    expect(settings.host.querySelector('[data-testid="theme-option-system"]')?.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.getAttribute("data-theme-preference")).toBe("system");
    await click(settings.host, "theme-option-dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await act(async () => {
      settings.root.unmount();
    });
  });
});
