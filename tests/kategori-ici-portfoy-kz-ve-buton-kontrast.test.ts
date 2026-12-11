// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  createAssetHolding,
  PRIVACY_MASK,
  summarizeAssetAllocation,
  type CustomPortfolio,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, "..");
const mounted: Root[] = [];

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
  );
});

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function mountElement(node: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  act(() => {
    root.render(node);
  });
  return host;
}

const PORTFOLIOS: CustomPortfolio[] = [
  { id: "pf-btr", name: "BinanceTR" },
  { id: "pf-bin", name: "Binance" },
];

const MIXED_CRYPTO_HOLDINGS: HoldingRecord[] = [
  {
    id: "h-arb-btr",
    symbol: "ARBUSDT",
    name: "Arbitrum",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "1000",
    marketValueTry: "25000.00",
    costTry: "20000.00",
    tradeDate: "2026-01-10",
    fxAtTradeDate: "35.000000",
    portfolioId: "pf-btr",
  },
  {
    id: "h-arb-bin",
    symbol: "ARBUSDT",
    name: "Arbitrum",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "1000",
    marketValueTry: "25000.00",
    costTry: "50000.00",
    tradeDate: "2026-01-10",
    fxAtTradeDate: "35.000000",
    portfolioId: "pf-bin",
  },
  {
    id: "h-thyao-btr",
    symbol: "THYAO.IS",
    name: "Türk Hava Yolları",
    assetClass: "BIST",
    currency: "TRY",
    quantity: "100",
    marketValueTry: "30000.00",
    costTry: "24000.00",
    tradeDate: "2026-01-10",
    fxAtTradeDate: "35.000000",
    portfolioId: "pf-btr",
  },
];

describe("Kategori içi portföy bazlı K/Z ve alt filtre", () => {
  it("Tümü modunda Kripto kategorisi açılınca portföy çipleri çıkar ve seçilen portföyün bağımsız K/Z'si gösterilir", async () => {
    const host = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: MIXED_CRYPTO_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(MIXED_CRYPTO_HOLDINGS.map(createAssetHolding)),
          portfolios: PORTFOLIOS,
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    // K/Z görünümüne geç ve Kripto kategorisini aç
    const pnlSwitch = host.querySelector('[data-testid="portfolio-view-pnl"]') as HTMLElement;
    await click(pnlSwitch);

    const cryptoPnlHeader = host.querySelector('[data-testid="category-group-pnl-CRYPTO"]');
    expect(cryptoPnlHeader?.textContent).toContain("Net K/Z");
    // Genel toplam: 50.000 değer, 70.000 maliyet -> -20.000 TL (-28.57%)
    expect(cryptoPnlHeader?.textContent).toContain("-20.000,00");

    const toggleCrypto = host.querySelector('[data-testid="category-group-toggle-CRYPTO"]') as HTMLElement;
    await click(toggleCrypto);

    const filterBar = host.querySelector('[data-testid="category-portfolio-filter-CRYPTO"]');
    expect(filterBar).toBeTruthy();
    expect(host.querySelector('[data-testid="category-pf-chip-CRYPTO-ALL"]')?.textContent).toContain("Tümü (1)");
    expect(host.querySelector('[data-testid="category-pf-chip-CRYPTO-pf-btr"]')?.textContent).toContain("BinanceTR (1)");
    expect(host.querySelector('[data-testid="category-pf-chip-CRYPTO-pf-bin"]')?.textContent).toContain("Binance (1)");

    // Tümü seçiliyken konsolide satırda "2 portföy" rozeti görünür
    expect(host.textContent).toContain("2 portföy");

    // BinanceTR çipine tıkla -> yalnızca BinanceTR'nin pozitif K/Z'si (+5.000,00 / %25,00) ve tekil kaydı gösterilir
    const btrChip = host.querySelector('[data-testid="category-pf-chip-CRYPTO-pf-btr"]') as HTMLElement;
    await click(btrChip);

    const summary = host.querySelector('[data-testid="category-pf-summary-CRYPTO"]');
    expect(summary).toBeTruthy();
    expect(summary?.textContent).toContain("BinanceTR · Kripto");
    const metrics = summary?.querySelector(".kr-tabular");
    expect(metrics?.className).toContain("gap-x-3");
    expect(metrics?.className).toContain("gap-y-1");
    const orphanDots = Array.from(metrics?.children ?? []).filter((el) => el.textContent?.trim() === "·");
    expect(orphanDots).toHaveLength(0);
    expect(metrics?.innerHTML ?? "").not.toContain(">·<");
    expect(summary?.textContent).toContain("5.000,00");
    expect(summary?.textContent).toContain("25");
    expect(host.querySelector('[data-testid="holding-row-h-arb-btr"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="holding-row-h-arb-bin"]')).toBeNull();
    expect(host.querySelector('[data-testid="holding-consolidated-badge-h-arb-btr"]')).toBeNull();

    // Binance çipine tıkla -> yalnızca Binance'in negatif K/Z'si (-25.000,00 / %-50,00) gösterilir
    const binChip = host.querySelector('[data-testid="category-pf-chip-CRYPTO-pf-bin"]') as HTMLElement;
    await click(binChip);

    const binSummary = host.querySelector('[data-testid="category-pf-summary-CRYPTO"]');
    expect(binSummary?.textContent).toContain("Binance · Kripto");
    expect(binSummary?.textContent).toContain("-25.000,00");
    expect(host.querySelector('[data-testid="holding-row-h-arb-bin"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="holding-row-h-arb-btr"]')).toBeNull();
  });

  it("PortfolioSelectorSheet içinde her portföyün Net K/Z özeti görünür ve Gizlilik Modunda maskelenir", async () => {
    const hostOpen = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: MIXED_CRYPTO_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(MIXED_CRYPTO_HOLDINGS.map(createAssetHolding)),
          portfolios: PORTFOLIOS,
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    const trigger = hostOpen.querySelector('[data-testid="portfolio-selector-trigger"]') as HTMLElement;
    await click(trigger);

    const btrPnl = document.body.querySelector('[data-testid="portfolio-pnl-pf-btr"]');
    const binPnl = document.body.querySelector('[data-testid="portfolio-pnl-pf-bin"]');
    expect(btrPnl?.textContent).toContain("11.000,00");
    expect(binPnl?.textContent).toContain("-25.000,00");

    // İlk bileşeni temizle (portal çakışmasını önlemek için)
    for (const root of mounted.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }

    // Gizlilik modu açıkken maskeleme
    const hostPrivate = renderCard(MIXED_CRYPTO_HOLDINGS, true);

    const triggerPrivate = hostPrivate.querySelector('[data-testid="portfolio-selector-trigger"]') as HTMLElement;
    await click(triggerPrivate);

    const btrPnlPrivate = document.body.querySelector('[data-testid="portfolio-pnl-pf-btr"]');
    expect(btrPnlPrivate?.textContent).toContain(PRIVACY_MASK);
    expect(btrPnlPrivate?.textContent).not.toContain("11.000,00");
  });
});

describe("Buton kontrastı, HoldingListRow ve PortfolioAllocationStrip cilası", () => {
  it("PortfolioAllocationStrip etiketleri buton pilli değil sade rounded-md yüzey etiketidir ve HoldingListRow başında/sonunda boşta · bulunmaz", async () => {
    const host = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: MIXED_CRYPTO_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(MIXED_CRYPTO_HOLDINGS.map(createAssetHolding)),
          portfolios: PORTFOLIOS,
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    const stripItem = host.querySelector('[data-testid="allocation-strip-item-CRYPTO"]');
    expect(stripItem?.className).toContain("rounded-md");
    expect(stripItem?.className).not.toContain("rounded-full");

    const toggleBist = host.querySelector('[data-testid="category-group-toggle-BIST"]') as HTMLElement;
    await click(toggleBist);
    const subLine = host.querySelector('[data-testid="holding-row-h-thyao-btr"] .kr-holding-sub');
    expect(subLine).toBeTruthy();
    const standaloneDots = Array.from(subLine?.children ?? []).filter(
      (el) => el.textContent?.trim() === "·",
    );
    expect(standaloneDots.length).toBe(0);
  });

  it("globals.css içinde --kr-btn-border, --kr-btn-surface, .kr-btn-secondary, .kr-market-tab ve .kr-view-switch kontrast kuralları tanımlıdır", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("--kr-btn-surface:");
    expect(css).toContain("--kr-btn-border:");
    expect(css).toContain("--kr-btn-hover:");
    expect(css).toContain("border: 1.5px solid var(--kr-btn-border);");
    expect(css).toContain(".kr-view-switch");
    expect(css).toContain("button.kr-market-tab");
    expect(css).toContain("background-color: var(--kr-btn-surface);");
    expect(css).toContain(".gap-x-2 { column-gap: 0.5rem; }");
    expect(css).toContain("border: 1.5px solid var(--accent-primary);");
  });
});

function renderCard(holdings: HoldingRecord[], defaultPrivate = false, extra?: Partial<React.ComponentProps<typeof PortfolioManagerCard>>) {
  return mountElement(
    createElement(
      PrivacyProvider,
      { defaultPrivate },
      createElement(PortfolioManagerCard, {
        holdings,
        usdTryRate: "36.00",
        allocation: summarizeAssetAllocation(holdings.map(createAssetHolding)),
        portfolios: PORTFOLIOS,
        onRemoveHolding: () => {},
        onUpdateHolding: () => {},
        ...extra,
      }),
    ),
  );
}

describe("Portföy çubuğu, doğrudan ad düzenleme ve sadeleştirme cilaları", () => {
  it("Tam genişlikli portfolio-selector-trigger içinde Portföy etiketi, toplam tutar, Net K/Z özeti ve Değiştir görünür, Gizlilik Modunda maskelenir", async () => {
    const host = renderCard(MIXED_CRYPTO_HOLDINGS, false);

    const trigger = host.querySelector('[data-testid="portfolio-selector-trigger"]') as HTMLElement;
    expect(trigger).toBeTruthy();
    expect(trigger.className).toContain("w-full");
    expect(trigger.textContent).toContain("Portföy");
    expect(trigger.textContent).toContain("Değiştir");
    expect(host.querySelector('[data-testid="portfolio-selector-total"]')?.textContent).toContain("80.000,00");
    expect(host.querySelector('[data-testid="portfolio-selector-pnl"]')?.textContent).toContain("Net K/Z");
    expect(host.querySelector('[data-testid="portfolio-selector-pnl"]')?.textContent).toContain("-14.000,00");

    for (const root of mounted.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }

    const hostPrivate = renderCard(MIXED_CRYPTO_HOLDINGS, true);
    expect(hostPrivate.querySelector('[data-testid="portfolio-selector-total"]')?.textContent).toContain(PRIVACY_MASK);
    expect(hostPrivate.querySelector('[data-testid="portfolio-selector-pnl"]')?.textContent).toContain(PRIVACY_MASK);
    expect(hostPrivate.querySelector('[data-testid="portfolio-selector-pnl"]')?.textContent).not.toContain("-14.000,00");
  });

  it("Tümü modundayken PortfolioSelectorSheet içindeki portfolio-row-rename-<id> ile BinanceTR adı değiştirilebilir", async () => {
    const onRenamePortfolio = vi.fn();
    const host = renderCard(MIXED_CRYPTO_HOLDINGS, false, { onRenamePortfolio });

    await click(host.querySelector('[data-testid="portfolio-selector-trigger"]') as HTMLElement);
    const renameRowBtn = document.body.querySelector('[data-testid="portfolio-row-rename-pf-btr"]') as HTMLElement;
    expect(renameRowBtn).toBeTruthy();
    await click(renameRowBtn);

    const input = host.querySelector('[data-testid="portfolio-rename-input"]') as HTMLInputElement;
    const form = host.querySelector('[data-testid="portfolio-rename-form"]') as HTMLFormElement;
    expect(input).toBeTruthy();
    expect(input.value).toBe("BinanceTR");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Binance TR Güncel");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(onRenamePortfolio).toHaveBeenCalledWith("pf-btr", "Binance TR Güncel");
  });

  it("FUND sınıfında 2 portföy varken yalnızca category-portfolio-filter-FUND gösterilir, ikinci fund-filter-bar gizlenir", async () => {
    const fundHoldings: HoldingRecord[] = [
      { id: "h-fund-1", symbol: "MAC", name: "Marmara Capital", assetClass: "FUND", subType: "MENKUL_KIYMET", currency: "TRY", quantity: "100", marketValueTry: "15000.00", costTry: "12000.00", tradeDate: "2026-01-10", fxAtTradeDate: "35.000000", portfolioId: "pf-btr" },
      { id: "h-fund-2", symbol: "AFT", name: "Ak Portföy Emeklilik", assetClass: "FUND", subType: "EMEKLILIK", currency: "TRY", quantity: "200", marketValueTry: "20000.00", costTry: "18000.00", tradeDate: "2026-01-10", fxAtTradeDate: "35.000000", portfolioId: "pf-bin" },
    ];

    const host = renderCard(fundHoldings, false);

    // Tek kategorili portföyde portfolio-category-tabs gizlenmeli
    expect(host.querySelector('[data-testid="portfolio-category-tabs"]')).toBeNull();

    await click(host.querySelector('[data-testid="category-group-toggle-FUND"]') as HTMLElement);
    expect(host.querySelector('[data-testid="category-portfolio-filter-FUND"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="fund-filter-bar"]')).toBeNull();
  });
});
