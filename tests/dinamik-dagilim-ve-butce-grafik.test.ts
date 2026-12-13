// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { CashflowBarAndCategoryCard } from "@/components/fire/CashflowBarAndCategoryCard";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { OTHER_SLICE_COLOR } from "@/components/portfolio/allocationChartHelpers";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  createAssetHolding,
  summarizeAssetAllocation,
  summarizeCashflows,
  type CustomPortfolio,
  type MonthlyCashflowSummary,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PORTFOLIOS: CustomPortfolio[] = [
  { id: "pf-btr", name: "BinanceTR" },
  { id: "pf-bin", name: "Binance" },
];

function makeHolding(
  id: string,
  symbol: string,
  assetClass: HoldingRecord["assetClass"],
  marketValueTry: string,
  portfolioId = "pf-btr",
): HoldingRecord {
  return {
    ...createAssetHolding({
      id,
      symbol,
      name: symbol,
      assetClass,
      currency: assetClass === "BIST" ? "TRY" : "USD",
      quantity: "10",
      marketValueTry,
      costTry: "1000.00",
    }),
    portfolioId,
  };
}

const SEVEN_HOLDINGS: HoldingRecord[] = [
  makeHolding("h-bist", "THYAO.IS", "BIST", "8000.00", "pf-btr"),
  makeHolding("h-btc", "BTCUSDT", "CRYPTO", "5000.00", "pf-btr"),
  makeHolding("h-eth", "ETHUSDT", "CRYPTO", "3000.00", "pf-btr"),
  makeHolding("h-sol", "SOLUSDT", "CRYPTO", "2000.00", "pf-btr"),
  makeHolding("h-avax", "AVAXUSDT", "CRYPTO", "1500.00", "pf-btr"),
  makeHolding("h-arb", "ARBUSDT", "CRYPTO", "1000.00", "pf-btr"),
  makeHolding("h-link", "LINKUSDT", "CRYPTO", "500.00", "pf-bin"),
];

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

async function render(node: ReactNode): Promise<HTMLDivElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  await act(async () => {
    root.render(node);
  });
  return host;
}

async function click(host: HTMLElement, testId: string): Promise<void> {
  const el = host.querySelector(`[data-testid="${testId}"]`);
  expect(el, `${testId} bulunamadı`).toBeTruthy();
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

afterEach(async () => {
  while (mounted.length > 0) {
    const item = mounted.pop();
    if (item) {
      await act(async () => {
        item.root.unmount();
      });
      item.host.remove();
    }
  }
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("Dinamik Dağılım Çubuğu, Özet Halka, Bütçe Combo Grafik & Mikro Cilalar", () => {
  it("PortfolioAllocationStrip Kripto sekmesinde ve BinanceTR alt portföyünde dinamik başlık, ilk 5 + Diğer, renk noktası ve dokun-vurgula sunar", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
    );

    const host = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: SEVEN_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(SEVEN_HOLDINGS.map(createAssetHolding)),
          portfolios: PORTFOLIOS,
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    const strip = () => host.querySelector('[data-testid="portfolio-allocation-strip"]');
    expect(strip()?.querySelector('[data-testid="allocation-strip-title"]')?.textContent).toBe("Portföy Dağılımı");

    // Kripto sekmesine geç -> 6 kripto varlığı ilk 5 + Diğer dilimine toplanır
    await click(host, "category-filter-CRYPTO");
    expect(strip()?.querySelector('[data-testid="allocation-strip-title"]')?.textContent).toBe("Kripto Dağılımı");
    const otherSeg = host.querySelector('[data-testid="allocation-strip-segment-DIGER"]') as HTMLElement | null;
    expect(otherSeg).toBeTruthy();
    expect(otherSeg?.getAttribute("data-segment-color")).toBe(OTHER_SLICE_COLOR);

    const btcDot = host.querySelector('[data-testid="allocation-strip-dot-BTC"]') as HTMLElement | null;
    const btcSeg = host.querySelector('[data-testid="allocation-strip-segment-BTC"]') as HTMLElement | null;
    expect(btcDot?.style.backgroundColor).toBe(btcSeg?.style.backgroundColor);

    // Dokununca vurgula, tekrar dokununca sıfırla
    await click(host, "allocation-strip-item-BTC");
    expect(host.querySelector('[data-testid="allocation-strip-item-BTC"]')?.getAttribute("aria-pressed")).toBe("true");
    expect((host.querySelector('[data-testid="allocation-strip-segment-ETH"]') as HTMLElement | null)?.style.opacity).toBe("0.35");
    await click(host, "allocation-strip-item-BTC");
    expect(host.querySelector('[data-testid="allocation-strip-item-BTC"]')?.getAttribute("aria-pressed")).toBe("false");

    // Kategori içi BinanceTR portföyü seçilince başlık "Kripto · BinanceTR Dağılımı" olur (5 öğe -> Diğer yok)
    await click(host, "category-pf-chip-CRYPTO-pf-btr");
    expect(strip()?.querySelector('[data-testid="allocation-strip-title"]')?.textContent).toBe(
      "Kripto · BinanceTR Dağılımı",
    );
    expect(host.querySelector('[data-testid="allocation-strip-segment-DIGER"]')).toBeNull();
  });

  it("AssetAllocationCard tek toplamı merkezde gösterir, seçilen dilimde ad+tutar+ağırlık güncellenir ve yatay satır-içi çizgi yoktur", async () => {
    const summary = summarizeAssetAllocation(SEVEN_HOLDINGS.map(createAssetHolding));
    const host = await render(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(AssetAllocationCard, { summary })),
    );

    // Toplam tutar yalnızca halka merkezinde yer alır (21.000,00 TL)
    const center = host.querySelector('[data-testid="allocation-donut-center"]');
    expect(center?.textContent).toContain("21.000,00 TL");
    const totalMatches = host.textContent?.match(/21\.000,00 TL/g) ?? [];
    expect(totalMatches).toHaveLength(1);

    // Dilime dokununca merkez seçili kategori adı, tutarı ve ağırlığıyla güncellenir
    await click(host, "allocation-donut-segment-CRYPTO");
    expect(center?.getAttribute("data-center-mode")).toBe("slice");
    expect(center?.textContent).toContain("Kripto");
    expect(center?.textContent).toContain("13.000,00 TL");
    expect(center?.textContent).toContain("%61.90");

    // Tekrar dokununca toplama döner
    await click(host, "allocation-donut-segment-CRYPTO");
    expect(center?.getAttribute("data-center-mode")).toBe("total");

    const svg = host.querySelector('[data-testid="allocation-donut-chart"] svg');
    expect(svg?.innerHTML).toContain("rotate(-90 94 94)");
    expect(svg?.querySelector('[data-testid="allocation-donut-center"]')).toBeNull();
    expect(center?.textContent).toContain("Toplam");

    const swatch = host.querySelector('[data-testid="allocation-swatch-BIST"]') as HTMLElement | null;
    expect(swatch?.parentElement?.className).toContain("flex");
    const rows = host.querySelectorAll(".kr-alloc-legend-row");
    expect(rows.length).toBeGreaterThan(1);

    // CSS içinde button.kr-alloc-legend satır ortası border-bottom içermez
    const css = fs.readFileSync(path.resolve(__dirname, "..", "src/app/globals.css"), "utf8");
    const ruleBlock = css.slice(css.indexOf("button.kr-alloc-legend"), css.indexOf("button.kr-alloc-legend") + 320);
    expect(ruleBlock).not.toContain("border-bottom");
    const swatchRule = css.slice(css.indexOf(".kr-alloc-swatch {"), css.indexOf(".kr-alloc-swatch {") + 220);
    expect(swatchRule).toContain("margin-right: 0.5rem");
    expect(css).toContain(".kr-alloc-legend-list > .kr-alloc-legend-row + .kr-alloc-legend-row");
    expect(css).toContain("border-top: 1px solid var(--border-subtle)");
  });

  it("Bütçe sekmesi sıralaması ve Combo Chart (negatif net + tek ay koruması + gizlilik) doğru çalışır", async () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FireAndCashflowPanel, {
          annualExpense: "300000",
          expectedRealReturn: "0.05",
          cashflows: [],
          recurringTemplates: [],
          onUpdateFireSettings: () => {},
          onAddCashflow: () => {},
          onRemoveCashflow: () => {},
          onUpdateCashflow: () => {},
        }),
      ),
    );
    const headerIdx = html.indexOf('data-testid="monthly-budget-header"');
    const catIdx = html.indexOf('data-testid="cashflow-category-breakdown-card"');
    const chartIdx = html.indexOf('data-testid="cashflow-bar-chart-card"');
    const listIdx = html.indexOf('data-testid="budget-unified-list-card"');
    expect(headerIdx).toBeGreaterThan(-1);
    expect(catIdx).toBeGreaterThan(headerIdx);
    expect(chartIdx).toBeGreaterThan(catIdx);
    expect(listIdx).toBeGreaterThan(chartIdx);

    const onSelectMonth = vi.fn();
    const summaries: MonthlyCashflowSummary[] = [
      { period: "2026-10", currency: "TRY", totalIncome: "40000", totalExpense: "55000", netCashflow: "-15000", savingsRatePct: "-37.50" },
      { period: "2026-11", currency: "TRY", totalIncome: "75000", totalExpense: "50000", netCashflow: "25000", savingsRatePct: "33.33" },
    ];
    const host = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(CashflowBarAndCategoryCard, {
          monthlySummaries: summaries,
          selectedMonth: "2026-11",
          selectedMonthSummary: summarizeCashflows([], { currency: "TRY" }),
          onSelectMonth,
        }),
      ),
    );
    expect(host.querySelector('[data-testid="cashflow-net-trend-line"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="cashflow-combo-selected-summary"]')?.textContent).toContain("75.000,00 TL");

    await click(host, "cashflow-month-group-2026-10");
    expect(onSelectMonth).toHaveBeenCalledWith("2026-10");

    // Tek ay normal mod: nokta görünür, trend çizgisi yok
    const singleNormalHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(CashflowBarAndCategoryCard, {
          monthlySummaries: [summaries[1]!],
          selectedMonth: "2026-11",
          selectedMonthSummary: summarizeCashflows([], { currency: "TRY" }),
        }),
      ),
    );
    expect(singleNormalHtml).toContain('data-testid="cashflow-net-node-2026-11"');
    expect(singleNormalHtml).not.toContain("cashflow-net-trend-line");
    expect(singleNormalHtml).toContain("75.000,00 TL");

    // Tek ay gizlilik modu: grafik ve noktalar DOM'da yok, açıklama var
    const singlePrivateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(CashflowBarAndCategoryCard, {
          monthlySummaries: [summaries[1]!],
          selectedMonth: "2026-11",
          selectedMonthSummary: summarizeCashflows([], { currency: "TRY" }),
        }),
      ),
    );
    expect(singlePrivateHtml).toContain("Grafik gizlilik modunda gizlendi.");
    expect(singlePrivateHtml).not.toContain("cashflow-net-node-2026-11");
    expect(singlePrivateHtml).not.toContain("cashflow-net-trend-line");
    expect(singlePrivateHtml).not.toContain("<svg");
    expect(singlePrivateHtml).toContain(PRIVACY_MASK);
    expect(singlePrivateHtml).not.toContain("75.000");
  });

  it("Mikro cilalar: CustomPortfolioBar ve PortfolioCategoryGroup yetim nokta içermez, sıralama seçici pr-8 taşır", async () => {
    const host = await render(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: SEVEN_HOLDINGS,
          usdTryRate: "36.00",
          allocation: summarizeAssetAllocation(SEVEN_HOLDINGS.map(createAssetHolding)),
          portfolios: PORTFOLIOS,
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    const triggerHtml = host.querySelector('[data-testid="portfolio-selector-trigger"]')?.innerHTML ?? "";
    expect(triggerHtml).not.toContain(">·<");

    const catPnlHtml = host.querySelector('[data-testid="category-group-pnl-BIST"]')?.innerHTML ?? "";
    expect(catPnlHtml).not.toContain(">·<");

    const sortSelect = host.querySelector('[data-testid="portfolio-sort-select"]');
    expect(sortSelect?.className).toContain("pr-8");
    expect(sortSelect?.className).toContain("min-w-[12rem]");
    expect(sortSelect?.className).toContain("kr-sort-select");
    const optionLabels = Array.from(sortSelect?.querySelectorAll("option") ?? []).map((option) => option.textContent);
    expect(optionLabels).toEqual([
      "Güncel Değer (Azalan)",
      "Getiri % (Azalan)",
      "Maliyet (Azalan)",
      "Sembol (A-Z)",
    ]);
    const css = fs.readFileSync(path.resolve(__dirname, "..", "src/app/globals.css"), "utf8");
    expect(css).toContain("select.kr-sort-select.input-field");
    expect(css).toContain("@media (max-width: 390px)");
    expect(css).toMatch(/select\.kr-sort-select\.input-field\s*\{[^}]*max-width:\s*none/);
  });
});
