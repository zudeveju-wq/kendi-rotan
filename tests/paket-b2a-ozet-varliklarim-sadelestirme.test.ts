// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { PortfolioPerformanceSection } from "@/components/portfolio/PortfolioPerformanceSection";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { BesContractsSection } from "@/components/portfolio/BesContractsSection";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  PRIVACY_MASK,
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  formatQuotePrice,
  summarizeAssetAllocation,
  type BesContract,
  type CustomPortfolio,
  type PortfolioTradeRecord,
} from "@/core/finance";

vi.mock("lightweight-charts", () => ({
  createChart: () => ({
    addSeries: () => ({ setData: () => {}, applyOptions: () => {} }),
    applyOptions: () => {},
    timeScale: () => ({ fitContent: () => {}, getVisibleLogicalRange: () => null, setVisibleLogicalRange: () => {} }),
    subscribeCrosshairMove: () => {},
    unsubscribeCrosshairMove: () => {},
    resize: () => {},
    remove: () => {},
  }),
  AreaSeries: "AreaSeries",
  LineSeries: "LineSeries",
  CandlestickSeries: "CandlestickSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

async function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(
      createElement(
        ThemeProvider,
        null,
        createElement(PrivacyProvider, { defaultPrivate: false }, node),
      ),
    );
  });
  return { host, root };
}

async function click(el: Element | null) {
  if (!el) throw new Error("Tıklanacak öğe bulunamadı");
  await act(async () => {
    (el as HTMLElement).click();
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ found: true, points: [{ time: "2026-12-01", open: 7.230000019, high: 7.5, low: 7.1, close: 7.230000019, value: 7.230000019 }] }), { status: 200 })),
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

describe("Paket B2-A — Global Kabuk, Özet (4 Kart), Varlıklarım, Varlık Detayı ve BES Çekmecesi", () => {
  it("1. Üst barda $0/ay ve tab-scope-banner yoktur; SupportFooter yalnızca Ayarlar sekmesinde görünür", async () => {
    const { host } = await mount(createElement(Faz3Dashboard));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(host.textContent).not.toContain("$0/ay");
    expect(host.querySelector('[data-testid="tab-scope-banner"]')).toBeNull();
    // Özet sekmesinde SupportFooter yok
    expect(host.querySelector('[data-testid="support-project-card"]')).toBeNull();

    const navBtn = (label: string) =>
      Array.from(host.querySelectorAll<HTMLButtonElement>("button.kr-nav-item")).find(
        (b) => b.textContent?.trim() === label,
      )!;

    // Varlıklarım ve Bütçe & Hedef sekmelerinde SupportFooter yok
    await click(navBtn("Varlıklarım"));
    expect(host.querySelector('[data-testid="tab-scope-banner"]')).toBeNull();
    expect(host.querySelector('[data-testid="support-project-card"]')).toBeNull();

    await click(navBtn("Bütçe & Hedef"));
    expect(host.querySelector('[data-testid="tab-scope-banner"]')).toBeNull();
    expect(host.querySelector('[data-testid="support-project-card"]')).toBeNull();

    // Ayarlar sekmesinde SupportFooter görünür
    await click(navBtn("Ayarlar"));
    expect(host.querySelector('[data-testid="support-project-card"]')).not.toBeNull();
  });

  it("2. Özet sekmesinde tam 5 ana kart, Performans bölümünde tam 4 ana kart vardır; Mum, boş Tarih: —, Hızlı Ekle, tekil grafik ve projeksiyon yoktur", async () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "250000",
      totalCostTry: "200000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "5000000",
      fireProgressPct: "5.00",
      fireYearsPart: 10,
      fireMonthsPart: 0,
    });
    const { host } = await mount(
      createElement(OverviewTab, {
        financialXRay: xray,
        displayCurrency: "TRY",
        usdTryRate: "36.00",
        displayNetCashflow: "15000",
        savingsRatePct: "30.00",
        allocation: summarizeAssetAllocation([]),
        onOpenPortfolioTab: () => {},
        onOpenFireTab: () => {},
      }),
    );

    const overviewCards = host.querySelectorAll(
      '[data-testid="overview-tab-root"] [data-kr-card]',
    );
    expect(overviewCards).toHaveLength(5);
    const extraCard = document.createElement("div");
    extraCard.setAttribute("data-kr-card", "true");
    host.querySelector('[data-testid="overview-tab-root"]')?.appendChild(extraCard);
    expect(host.querySelectorAll('[data-testid="overview-tab-root"] [data-kr-card]')).toHaveLength(6);
    extraCard.remove();
    expect(host.querySelector('[data-testid="overview-month-card"]')).toBeNull();

    // Kaldırılan bloklar yok
    expect(host.querySelector('[data-testid="overview-action-strip"]')).toBeNull();
    expect(host.querySelector('[data-testid="overview-secondary-block"]')).toBeNull();
    expect(host.querySelector('[data-testid="portfolio-watchlist-chart"]')).toBeNull();

    // Taşınan grafik kartları PortfolioPerformanceSection içinde doğrulanır
    const perf = await mount(
      createElement(PortfolioPerformanceSection, {
        financialXRay: xray,
        displayCurrency: "TRY",
        usdTryRate: "36.00",
        portfolioOhlcPoints: buildPortfolioValueHistory("250000", "200000", "1A"),
        portfolioTimeframe: "1A",
        onPortfolioTimeframeChange: () => {},
        allocation: summarizeAssetAllocation([]),
        onOpenPortfolioTab: () => {},
      }),
    );
    const perfCards = perf.host.querySelectorAll(
      '[data-testid="portfolio-performance-section"] [data-kr-card]',
    );
    expect(perfCards).toHaveLength(4);

    // Mum ve boş Tarih: — yok; Alan ve Çizgi var
    expect(perf.host.querySelector('[data-testid="view-mode-area"]')).not.toBeNull();
    expect(perf.host.querySelector('[data-testid="view-mode-line"]')).not.toBeNull();
    expect(perf.host.querySelector('[data-testid="view-mode-candlestick"]')).toBeNull();
    expect(perf.host.querySelector('[data-testid="chart-hover-time"]')).toBeNull();
    expect(perf.host.textContent).not.toContain("Tarih: —");
  });

  it("3. Varlıklarım: tek satır seçici + Bottom Sheet sıralama/filtre, ⋮ menüsünde Geçmiş Kurları Güncelle ve satırlarda Portföy: seçicisi korunur", async () => {
    const portfolios: CustomPortfolio[] = [
      { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
      { id: "pf-long", name: "Uzun Vadeli Emeklilik ve Temettü Portföyü" },
    ];
    const holdings: HoldingRecord[] = [
      { id: "h-bist", symbol: "THYAO.IS", name: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "100", marketValueTry: "30000.00", costTry: "25000.00", portfolioId: DEFAULT_PORTFOLIO_ID },
      { id: "h-crypto", symbol: "BTCUSDT", name: "Bitcoin", assetClass: "CRYPTO", currency: "USD", quantity: "0.2", marketValueTry: "80000.00", costTry: "60000.00", portfolioId: "pf-long" },
    ];
    const onMove = vi.fn();
    const onRefreshFx = vi.fn();

    const { host } = await mount(
      createElement(PortfolioManagerCard, {
        holdings,
        usdTryRate: "36.00",
        portfolios,
        onRemoveHolding: () => {},
        onUpdateHolding: () => {},
        onRefreshHistoricalFx: onRefreshFx,
        onMoveHoldingPortfolio: onMove,
      }),
    );

    // Tek satır kompakt seçici [▾ Tümü · Tutar]
    const trigger = host.querySelector('[data-testid="portfolio-selector-trigger"]');
    expect(trigger?.textContent).toContain("Tümü");
    expect(trigger?.textContent).toContain("110.000,00 TL");

    // Geçmiş Kurları Güncelle gövdede değil, ⋮ menüsünde
    expect(host.querySelector('[data-testid="portfolio-refresh-historical-fx-btn"]')).toBeNull();
    await click(host.querySelector('[data-testid="portfolio-more-menu-btn"]'));
    expect(host.querySelector('[data-testid="portfolio-refresh-historical-fx-btn"]')).not.toBeNull();

    // Bottom Sheet açılır -> A-Z sıralamaya geç -> düz liste ve Portföy: seçicisi korunur, fazla · yok
    await click(trigger);
    expect(document.body.querySelector('[data-testid="portfolio-selector-sheet"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="portfolio-group-mode-category"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="portfolio-group-mode-value"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="portfolio-group-mode-share"]')).not.toBeNull();
    await click(document.body.querySelector('[data-testid="portfolio-group-mode-alpha"]'));

    const flatRows = host.querySelectorAll('[data-testid="portfolio-flat-holdings-list"] li');
    expect(flatRows).toHaveLength(2);
    expect(flatRows[0]?.getAttribute("data-symbol")).toBe("BTCUSDT");
    expect(flatRows[1]?.getAttribute("data-symbol")).toBe("THYAO.IS");

    // Satırlardaki Portföy: seçicisi KESİNLİKLE korunur
    const moveSelect = host.querySelector<HTMLSelectElement>('[data-testid="holding-move-portfolio-h-bist"]');
    expect(moveSelect).not.toBeNull();
    // Fazla/çift ayırıcı `· ·` veya baştaki `·` olmamalı
    const rowSubText = host.querySelector('[data-testid="holding-row-h-bist"] .kr-holding-sub')?.textContent ?? "";
    expect(rowSubText.trim().startsWith("·")).toBe(false);
    expect(rowSubText).not.toContain("· ·");
  });

  it("4. Varlık Detayı: RENDER tekrarını kaldırır, satış yokken Gerçekleşen K/Z gizlenir, Grafik float artığını temizler ve son 5 işlem + dokununca Düzenle/Sil çalışır", async () => {
    expect(formatQuotePrice(7.230000019073486, "TRY")).toBe("7,23 TL");
    expect(formatQuotePrice("7.23000002", "TRY")).toBe("7,23 TL");
    expect(formatQuotePrice("0.061200001", "USD")).toBe("0,0612 USD");

    const trades: PortfolioTradeRecord[] = Array.from({ length: 7 }, (_, i) => ({
      id: `tr-${i + 1}`,
      side: "buy",
      tradeDate: `2026-11-0${i + 1}`,
      quantity: "10",
      unitPrice: "7.23",
      currency: "TRY",
      feeAmount: "0",
      fxAtTradeDate: "36.000000",
      costTry: "72.30",
      costUsdHistorical: "2.01",
    }));

    const holding: HoldingRecord = {
      id: "h-render",
      symbol: "RENDER",
      name: "RENDER",
      assetClass: "CRYPTO",
      currency: "USD",
      quantity: "70",
      marketValueTry: "18000.00",
      costTry: "15000.00",
      realizedPnlTry: "0.00",
      realizedPnlUsd: "0.00",
      trades,
    };

    const onUpdateTrade = vi.fn();
    const onDeleteTrade = vi.fn();

    await mount(
      createElement(HoldingDetailSheet, {
        holding,
        usdTryRate: "36.00",
        totalPortfolioTry: "100000.00",
        onClose: () => {},
        onAddTrade: () => {},
        onEditHolding: () => {},
        onDeleteHolding: () => {},
        onUpdateTrade,
        onDeleteTrade,
        onRefreshHistoricalFx: () => {},
      }),
    );

    const sheet = document.body.querySelector('[data-testid="holding-detail-sheet"]')!;
    // RENDER — RENDER tekrarı yok
    expect(sheet.querySelector("h3")?.textContent).toBe("RENDER");
    // Sağ üstte × ve ⋮ var
    expect(sheet.querySelector('[data-testid="holding-detail-sheet-close"]')?.textContent).toBe("×");
    expect(sheet.querySelector('[data-testid="holding-detail-more-btn"]')).not.toBeNull();
    // Satış işlemi yokken Gerçekleşen K/Z gizli
    expect(sheet.querySelector('[data-testid="detail-realized-pnl-box"]')).toBeNull();

    // + Alım / - Satım / Grafik üst çubukta; Grafik açılınca inline chart gelir
    expect(sheet.querySelector('[data-testid="detail-add-buy-button"]')).not.toBeNull();
    expect(sheet.querySelector('[data-testid="detail-add-sell-button"]')).not.toBeNull();
    await click(sheet.querySelector('[data-testid="holding-chart-h-render"]'));
    expect(sheet.querySelector('[data-testid="holding-inline-chart"]')).not.toBeNull();
    expect(sheet.textContent).not.toContain("7,23000002");

    // Varsayılan son 5 işlem görünür; Düzenle/Sil gizlidir, satıra dokunulunca açılır
    expect(sheet.querySelectorAll('[data-testid^="trade-row-tr-"]')).toHaveLength(5);
    expect(sheet.querySelector('[data-testid="trade-edit-btn-tr-7"]')).toBeNull();
    await click(sheet.querySelector('[data-testid="trade-row-toggle-tr-7"]'));
    expect(sheet.querySelector('[data-testid="trade-edit-btn-tr-7"]')).not.toBeNull();
    expect(sheet.querySelector('[data-testid="trade-delete-btn-tr-7"]')).not.toBeNull();

    // Tüm İşlemleri Göster (7) butonu tüm 7 işlemi açar
    const showAllBtn = sheet.querySelector('[data-testid="detail-trades-show-all"]');
    expect(showAllBtn?.textContent).toContain("Tüm İşlemleri Göster (7)");
    await click(showAllBtn);
    expect(sheet.querySelectorAll('[data-testid^="trade-row-tr-"]')).toHaveLength(7);
  });

  it("5. BES sözleşmeleri kompakt özet kartı olarak görünür ve dokunulunca BES Detay Çekmecesi açılır (%0 fon gizli, blokaj kutusu dahil)", async () => {
    const contract: BesContract = {
      id: "bes-b2a",
      provider: "AgeSA",
      label: "Bireysel Emeklilik",
      startDate: "2022-01-01",
      funds: [
        { symbol: "AET", weightPercent: "70.00" },
        { symbol: "LKT", weightPercent: "0.00" },
        { symbol: "AEA", weightPercent: "30.00" },
      ],
      stateContributionMode: "FUND_UNIT",
      stateSymbol: "AGK",
      recurringPlan: {
        enabled: true,
        paused: false,
        amountTry: "5000.00",
        dayOfMonth: 10,
        paymentMethod: "BANK_ACCOUNT",
        settlementDays: 2,
        processedMonths: [],
      },
    };
    const holdings: HoldingRecord[] = [
      { id: "h-bes-1", symbol: "AET", name: "AgeSA Fon", assetClass: "FUND", subType: "EMEKLILIK", currency: "TRY", quantity: "100", marketValueTry: "100000.00", costTry: "80000.00", besContractId: contract.id },
      { id: "h-bes-dk", symbol: "AGK", name: "Devlet Katkısı", assetClass: "FUND", subType: "EMEKLILIK", currency: "TRY", quantity: "50", marketValueTry: "20000.00", costTry: "15000.00", besContractId: contract.id, isBesStateContribution: true },
    ];
    const noopActions = {
      addBesContract: () => contract,
      updateBesContract: () => {},
      removeBesContract: () => {},
      toggleBesContractPause: () => {},
      changeBesContractAllocation: () => {},
      applyBesContractOpeningBalance: () => {},
      addExtraBesContribution: () => "ext-1",
      settlePendingBesContribution: () => {},
    };

    const { host } = await mount(
      createElement(BesContractsSection, {
        contracts: [contract],
        pendingContributions: [],
        holdings,
        actions: noopActions,
        asOfDate: "2026-12-10",
      }),
    );

    // Kompakt özet kartı görünür, detay çekmecesi henüz kapalı
    expect(host.querySelector('[data-testid="bes-contract-card-bes-b2a"]')).not.toBeNull();
    expect(host.textContent).toContain("AgeSA · Bireysel Emeklilik");
    expect(host.textContent).toContain("120.000,00 TL");
    expect(document.body.querySelector('[data-testid="bes-contract-detail-sheet"]')).toBeNull();

    // Karta dokunulunca BES Detay Çekmecesi açılır
    await click(host.querySelector('[data-testid="bes-contract-open-bes-b2a"]'));
    const detail = document.body.querySelector('[data-testid="bes-contract-detail-sheet"]')!;
    expect(detail).not.toBeNull();
    expect(detail.querySelector('[data-testid="bes-vesting-block-box"]')).not.toBeNull();
    expect(detail.textContent).toContain("AET %70");
    expect(detail.textContent).toContain("AEA %30");
    expect(detail.textContent).not.toContain("LKT");
    expect(detail.querySelector('[data-testid="bes-action-extra-bes-b2a"]')).not.toBeNull();
    expect(detail.querySelector('[data-testid="bes-action-allocation-bes-b2a"]')).not.toBeNull();
    expect(detail.querySelector('[data-testid="bes-edit-bes-b2a"]')).not.toBeNull();
    // Privacy mask check via formatQuotePrice
    expect(formatQuotePrice("7.23000002", "TRY", true)).toBe(PRIVACY_MASK);
  });
});
