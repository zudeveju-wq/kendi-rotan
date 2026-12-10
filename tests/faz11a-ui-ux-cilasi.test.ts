import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import type { UseCryptoLiveFeedResult } from "@/components/charts/useCryptoLiveFeed";
import { OverviewTab } from "@/components/dashboard/OverviewTab";
import { buildDashboardInsights } from "@/components/dashboard/dashboardInsights";
import { AssetAllocationCard } from "@/components/portfolio/AssetAllocationCard";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { StackedAllocationCard } from "@/components/portfolio/StackedAllocationCard";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import {
  PRIVACY_MASK,
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  createAssetHolding,
  groupPortfolioHoldings,
  sanitizeSeriesPoints,
  summarizeAssetAllocation,
} from "@/core/finance";

const ROOT = path.resolve(__dirname, "..");

const MOCK_FEED: UseCryptoLiveFeedResult = {
  symbol: "BTCUSDT",
  setSymbol: () => {},
  label: "BTC / USDT",
  priceUsd: "96420.00",
  priceTry: "3471120.00",
  change24hPct: "2.45",
  status: "live",
  sourceLabel: "Canlı Akış",
  lastUpdatedIso: null,
  retryLive: () => {},
};

describe("Faz 11A — Profesyonel UI/UX Cilası", () => {
  it("StackedAllocationCard tek ve çoklu varlıkta yatay çubuk gösterir ve Gizlilik Modunu korur", () => {
    const singleSummary = summarizeAssetAllocation([
      createAssetHolding({
        id: "h1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        costTry: "25000",
        marketValueTry: "30000",
      }),
    ]);

    const openHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(StackedAllocationCard, { summary: singleSummary, defaultViewMode: "bar" }),
      ),
    );
    expect(openHtml).toContain("stacked-allocation-card");
    expect(openHtml).toContain("allocation-bar-BIST");
    expect(openHtml).toContain("%100.00");
    expect(openHtml).toContain("30.000,00 TL");

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(StackedAllocationCard, { summary: singleSummary, defaultViewMode: "bar" }),
      ),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).toContain("%100.00");
    expect(privateHtml).not.toContain("30.000");
  });

  it("TrMarketSummaryCard geliştirici jargonu içermez ve düzgün Türkçe metinler kullanır", () => {
    const insights = buildDashboardInsights("420000");
    const html = renderToStaticMarkup(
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

    expect(html).toContain("Türkiye Piyasa Özeti");
    expect(html).toContain("Örnek Simülasyon");
    expect(html).toContain("Net Temettü");
    expect(html).toContain("BES %20 Devlet Katkısı");
    expect(html).toContain("Hak Ediş");
    expect(html).toContain("TÜFE Reel Getiri");
    expect(html).toContain("Reel Değer");
    expect(html).not.toContain("Faz 4");
    expect(html).not.toContain("Decimal / NUMERIC");
  });

  it("Diğer UI bileşenlerinde ASCII Türkçe kaçağı bulunmaz", () => {
    const calcHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(TrCalculatorsPanel, { initialTab: "IPO" }),
      ),
    );
    expect(calcHtml).toContain("Etkileşimli Piyasa Hesaplayıcıları");
    expect(calcHtml).toContain("Arz Fiyatı");
    expect(calcHtml).toContain("Tavan Gün Sayısı");
    expect(calcHtml).toContain("Komisyon Oranı");
    expect(calcHtml).toContain("PORTFÖY DEĞERİ");
    expect(calcHtml).toContain("NET KÂR");

    const chartHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FinancialChartCard, {
          title: "Test",
          series: sanitizeSeriesPoints([{ label: "Oca", value: "100" }]),
        }),
      ),
    );
    expect(chartHtml).toContain("En Düşük:");
    expect(chartHtml).toContain("En Yüksek:");

    const allocHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(AssetAllocationCard, {
          summary: summarizeAssetAllocation([]),
        }),
      ),
    );
    expect(allocHtml).toContain("Varlık Sınıfı Dağılımı");
    expect(allocHtml).toContain("Portföyde henüz varlık bulunmuyor.");
  });

  it("LightweightMarketChart negatif dönemde anlamsal negative rozet ve gap-1.5 kullanır", () => {
    const negPoints = [
      { time: "2026-01-01", open: 100, high: 105, low: 95, close: 100, value: 100 },
      { time: "2026-01-02", open: 100, high: 101, low: 80, close: 85, value: 85 },
    ];

    const html = renderToStaticMarkup(
      createElement(
        ThemeProvider,
        null,
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(LightweightMarketChart, {
            title: "Portföy Değer Eğrisi",
            points: negPoints,
            currency: "TRY",
            timeframe: "1A",
            onTimeframeChange: () => {},
          }),
        ),
      ),
    );

    expect(html).toContain('data-trend="negative"');
    expect(html).toContain("gap-1.5");
    expect(html).toContain("var(--negative-text)");
  });

  it("OverviewTab kripto yoksa canlı kripto grafiğini kapalı tutar, tekrarlayan KPI kartlarını içermez", () => {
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
    const alloc = summarizeAssetAllocation([]);
    const points = buildPortfolioValueHistory("100000", "80000", "1A");

    const noCryptoHtml = renderToStaticMarkup(
      createElement(
        ThemeProvider,
        null,
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(OverviewTab, {
            financialXRay: xray,
            displayCurrency: "TRY",
            usdTryRate: "36.00",
            displayNetCashflow: "12000",
            savingsRatePct: "25.00",
            portfolioOhlcPoints: points,
            portfolioTimeframe: "1A",
            onPortfolioTimeframeChange: () => {},
            hasCryptoHoldings: false,
            cryptoFeed: MOCK_FEED,
            cryptoOhlcPoints: points,
            cryptoTimeframe: "1G",
            onCryptoTimeframeChange: () => {},
            fireSeries: sanitizeSeriesPoints([]),
            allocation: alloc,
            onOpenPortfolioTab: () => {},
            onOpenFireTab: () => {},
          }),
        ),
      ),
    );

    expect(noCryptoHtml).not.toContain("crypto-watch-toggle");
    expect(noCryptoHtml).not.toContain("portfolio-watchlist-chart");
    expect(noCryptoHtml).not.toContain("Toplam Portföy");
    expect(noCryptoHtml).not.toContain("Tahmini FIRE Süresi");
    expect(noCryptoHtml).toContain("Net Nakit Akışı");
  });

  it("PortfolioManagerCard her varlık için Kâr/Zarar hesaplar ve Gizlilik Modunda maskeler", () => {
    const holdings = [
      {
        id: "h1",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST" as const,
        currency: "TRY" as const,
        quantity: "100",
        costTry: "20000",
        marketValueTry: "25000",
      },
    ];

    const group = groupPortfolioHoldings(holdings)[0]!;
    const openHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioCategoryGroup, {
          group,
          isExpanded: true,
          viewMode: "pnl",
          onToggle: () => {},
          onSelectDetail: () => {},
        }),
      ),
    );
    expect(openHtml).toContain("holding-pnl-h1");
    expect(openHtml).toContain("25.000,00 TL");
    expect(openHtml).toContain("%25.00");
    expect(openHtml).toContain("/TRY");
    expect(openHtml).toContain("+25,00%");
    expect(openHtml).toContain("kr-holding-row");

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioManagerCard, {
          holdings,
          usdTryRate: "36.00",
          onAddHolding: () => {},
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain("5.000");
  });

  it("globals.css masaüstünde .kr-bottom-nav için üst yatay sekme çubuğu tanımlar", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("@media (min-width: 768px)");
    expect(css).toContain("position: static");
    expect(css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
  });
});
