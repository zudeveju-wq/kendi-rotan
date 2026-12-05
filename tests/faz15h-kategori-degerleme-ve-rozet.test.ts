import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { cryptoFeedStatusLabel } from "@/components/charts/useCryptoLiveFeed";
import { portfolioChartStatusBadge } from "@/components/charts/usePortfolioChartFeed";
import { filterPortfolioHistoryHoldings } from "@/components/charts/useRealPortfolioHistory";
import { CategoryValuationSummaryStrip, OverviewTab } from "@/components/dashboard/OverviewTab";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  buildPortfolioValueHistory,
  buildRealPortfolioHistory,
  calculateFinancialXRay,
  portfolioHistoryAssetKey,
  sanitizeSeriesPoints,
  summarizeAssetAllocation,
  type OhlcPoint,
} from "@/core/finance";
import { listOpenCategoryValuations } from "@/core/finance/portfolioGrouping";

const ROOT = path.resolve(__dirname, "..");

function pt(time: string, close: number): OhlcPoint {
  return { time, open: close, high: close, low: close, close, value: close };
}

function holding(
  partial: Pick<HoldingRecord, "id" | "symbol" | "assetClass" | "currency" | "quantity" | "marketValueTry" | "costTry"> &
    Partial<HoldingRecord>,
): HoldingRecord {
  return { name: partial.symbol, tradeDate: "2026-11-10", ...partial };
}

const btc = holding({
  id: "btc",
  symbol: "BTC",
  assetClass: "CRYPTO",
  currency: "USD",
  quantity: "1",
  marketValueTry: "150000.00",
  costTry: "100000.00",
});
const eth = holding({
  id: "eth",
  symbol: "ETH",
  assetClass: "CRYPTO",
  currency: "USD",
  quantity: "2",
  marketValueTry: "20000.00",
  costTry: "40000.00",
});
const thyao = holding({
  id: "thyao",
  symbol: "THYAO",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "10",
  marketValueTry: "3200.00",
  costTry: "3000.00",
});

describe("Faz 15H — sade durum rozeti", () => {
  it("Canlı, Güncel ve Önbellek sağlar; Binance WS ve YAHOO içermez", () => {
    const live = cryptoFeedStatusLabel("live");
    const cache = cryptoFeedStatusLabel("fallback");
    const connecting = cryptoFeedStatusLabel("connecting");
    const fresh = portfolioChartStatusBadge({
      isCrypto: false,
      cryptoStatus: "fallback",
      hasPoints: true,
      isLoading: false,
    });
    const waiting = portfolioChartStatusBadge({
      isCrypto: false,
      cryptoStatus: "live",
      hasPoints: false,
      isLoading: false,
    });
    expect(live).toBe("Canlı");
    expect(connecting).toBe("Bağlanıyor");
    expect(cache).toBe("Önbellek");
    expect(fresh).toEqual({ label: "Güncel", tone: "live" });
    expect(waiting).toEqual({ label: "Bekleniyor", tone: "fallback" });
    expect(portfolioChartStatusBadge({
      isCrypto: true,
      cryptoStatus: "live",
      hasPoints: true,
      isLoading: false,
    }).label).toBe("Canlı");
    for (const label of [live, cache, connecting, fresh.label, waiting.label]) {
      expect(label).not.toMatch(/Binance WS|YAHOO|TEFAS/);
    }
    const cryptoSrc = fs.readFileSync(path.join(ROOT, "src/components/charts/useCryptoLiveFeed.ts"), "utf8");
    const feedSrc = fs.readFileSync(path.join(ROOT, "src/components/charts/usePortfolioChartFeed.ts"), "utf8");
    expect(cryptoSrc).not.toContain("Binance WS");
    expect(feedSrc).not.toContain("YAHOO");
    expect(feedSrc).not.toContain("Piyasa Verisi");
  });

  it("rozet tek satır sınıfını taşır ve sembol başlığı metni kesilmez", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(LightweightMarketChart, {
          title: "Piyasa Grafiği — RENAULT",
          points: [],
          timeframe: "1A",
          onTimeframeChange: () => {},
          statusBadge: { label: "Canlı", tone: "live" },
        }),
      ),
    );
    expect(html).toContain("whitespace-nowrap shrink-0");
    expect(html).toContain("Piyasa Grafiği — RENAULT");
    expect(html).not.toContain("REN...");
  });
});

describe("Faz 15H — kategori değerleme ve eğri", () => {
  it("Kripto filtresinde artı/eksi K/Z doğru ve eğri son noktası yalnızca kripto toplamıdır", () => {
    const mixed = [btc, eth, thyao];
    const gain = listOpenCategoryValuations([btc, thyao]).find((item) => item.assetClass === "CRYPTO");
    const loss = listOpenCategoryValuations([eth, thyao]).find((item) => item.assetClass === "CRYPTO");
    const crypto = listOpenCategoryValuations(mixed).find((item) => item.assetClass === "CRYPTO");
    expect(gain).toMatchObject({ label: "Kripto", valueTry: "150000.00", costTry: "100000.00", pnlTry: "50000.00", pnlPct: "50.00", count: 1 });
    expect(loss).toMatchObject({ pnlTry: "-20000.00", pnlPct: "-50.00", valueTry: "20000.00", costTry: "40000.00" });
    expect(crypto).toMatchObject({ valueTry: "170000.00", costTry: "140000.00", pnlTry: "30000.00", pnlPct: "21.43", count: 2 });
    expect(listOpenCategoryValuations(mixed).map((item) => item.assetClass)).toEqual(["CRYPTO", "BIST"]);

    const scoped = filterPortfolioHistoryHoldings(mixed, "CRYPTO");
    expect(scoped.map((item) => item.symbol)).toEqual(["BTC", "ETH"]);
    const series = buildRealPortfolioHistory({
      holdings: scoped,
      priceHistories: {
        [portfolioHistoryAssetKey("CRYPTO", "BTCUSDT")]: [pt("2026-11-10", 100), pt("2026-11-20", 110)],
        [portfolioHistoryAssetKey("CRYPTO", "ETHUSDT")]: [pt("2026-11-10", 10), pt("2026-11-20", 12)],
        [portfolioHistoryAssetKey("BIST", "THYAO.IS")]: [pt("2026-11-10", 300), pt("2026-11-20", 320)],
      },
      usdTryHistory: [pt("2026-11-10", 40), pt("2026-11-20", 41)],
      currentUsdTryRate: "42.00",
      currentPortfolioTry: crypto!.valueTry,
      displayCurrency: "TRY",
      todayIsoDate: "2026-12-05",
    });
    expect(series.find((point) => point.time === "2026-11-10")?.close).toBe(4800);
    expect(series[series.length - 1]?.close).toBe(170000);
    expect(series[series.length - 1]?.close).not.toBe(173200);
  });

  it("değer eğrisi şeridi Tümü ve sahip olunan kategorileri listeler", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "173200",
      totalCostTry: "143000",
      usdTryRate: "42.00",
      annualInflationPct: "44.00",
      fireTargetTry: "1000000",
      fireProgressPct: "17.32",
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
          usdTryRate: "42.00",
          displayNetCashflow: "0",
          savingsRatePct: "0.00",
          currentPortfolioTry: "173200.00",
          portfolioTimeframe: "1A",
          onPortfolioTimeframeChange: () => {},
          holdings: [btc, thyao],
          fireSeries: sanitizeSeriesPoints([]),
          allocation: summarizeAssetAllocation([]),
          onOpenPortfolioTab: () => {},
          onOpenFireTab: () => {},
          portfolioOhlcPoints: buildPortfolioValueHistory("173200", "143000", "1A"),
        }),
      ),
    );
    expect(html).toContain('data-testid="portfolio-curve-filter-ALL"');
    expect(html).toContain("Tümü");
    expect(html).toContain('data-testid="portfolio-curve-filter-CRYPTO"');
    expect(html).toContain("Kripto");
    expect(html).toContain('data-testid="portfolio-curve-filter-BIST"');
    expect(html).not.toContain("category-valuation-summary");
  });

  it("gizlilik modu kategori K/Z tutarını **** ile maskeler", () => {
    const stripHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(CategoryValuationSummaryStrip, {
          valueTry: "170000.00",
          costTry: "140000.00",
          pnlTry: "30000.00",
          pnlPct: "21.43",
        }),
      ),
    );
    expect(stripHtml).toContain("****");
    expect(stripHtml).not.toContain("30.000");
    expect(stripHtml).not.toContain("170.000");
    expect(stripHtml).not.toContain("140.000");

    const groupHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioCategoryGroup, {
          group: {
            assetClass: "CRYPTO",
            label: "Kripto",
            holdings: [],
            holdingCount: 2,
            totalValueTry: "170000.00",
            totalCostTry: "140000.00",
            pnlTry: "30000.00",
            pnlPct: "21.43",
            allocationPct: "98.15",
          },
          isExpanded: false,
          onToggle: () => {},
          sparklines: {},
          onSelectDetail: () => {},
          onEdit: () => {},
          onDelete: () => {},
        }),
      ),
    );
    expect(groupHtml).toContain("Net K/Z");
    expect(groupHtml).toContain('data-testid="category-group-pnl-CRYPTO"');
    expect(groupHtml).toContain("****");
    expect(groupHtml).not.toContain("30.000");
  });
});
