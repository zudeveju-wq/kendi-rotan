import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { CashflowBarAndCategoryCard } from "@/components/fire/CashflowBarAndCategoryCard";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { FireSettingsSheet } from "@/components/fire/FireSettingsSheet";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { StackedAllocationCard } from "@/components/portfolio/StackedAllocationCard";
import { TradeImpactPreview } from "@/components/portfolio/TradeImpactPreview";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  createAssetHolding,
  groupPortfolioHoldings,
  sanitizeSeriesPoints,
  summarizeAssetAllocation,
  summarizeCashflows,
} from "@/core/finance";

describe("Faz 13E — Donut Grafiği, Gerçek USD Reel Getiri ve Tam Gizlilik Modu", () => {
  it("StackedAllocationCard varsayılan Halka görünümü sunar ve Gizlilik Modunda tutar sızdırmaz", () => {
    const summary = summarizeAssetAllocation([
      createAssetHolding({
        id: "h1",
        symbol: "THYAO.IS",
        name: "THY",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        costTry: "25000",
        marketValueTry: "30000",
      }),
      createAssetHolding({
        id: "h2",
        symbol: "VOO",
        name: "S&P 500",
        assetClass: "US_EQUITY",
        currency: "USD",
        quantity: "5",
        costTry: "50000",
        marketValueTry: "70000",
      }),
    ]);

    const openHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(StackedAllocationCard, { summary }),
      ),
    );
    expect(openHtml).toContain("allocation-donut-chart");
    expect(openHtml).toContain("rotate(-90 94 94)");
    const svgEnd = openHtml.indexOf("</svg>");
    expect(openHtml.indexOf('data-testid="allocation-donut-center"')).toBeGreaterThan(svgEnd);
    expect(openHtml).toContain("allocation-view-donut");
    expect(openHtml).toContain("allocation-view-bar");
    expect(openHtml).toContain('aria-pressed="true"');
    expect(openHtml).toContain("100.000,00 TL");

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(StackedAllocationCard, { summary }),
      ),
    );
    expect(privateHtml).toContain("allocation-donut-chart");
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain("100.000");
    expect(privateHtml).not.toContain("30.000");
    expect(privateHtml).not.toContain("70.000");
  });

  it("calculateFinancialXRay gerçek totalCostUsdHistorical verildiğinde sabit 0.88 yerine gerçek tarihsel USD maliyetten hesaplar", () => {
    const result = calculateFinancialXRay({
      totalPortfolioTry: "360000",
      totalCostTry: "200000",
      totalCostUsdHistorical: "8000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "1000000",
      fireProgressPct: "36.00",
      fireYearsPart: 4,
      fireMonthsPart: 0,
    });

    // netWorthUsd = 360000 / 36 = 10000; (10000 - 8000) / 8000 * 100 = 25.00
    expect(result.netWorthUsd).toBe("10000.00");
    expect(result.usdRealReturnPct).toBe("25.00");

    const fallbackResult = calculateFinancialXRay({
      totalPortfolioTry: "360000",
      totalCostTry: "200000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "1000000",
      fireProgressPct: "36.00",
      fireYearsPart: 4,
      fireMonthsPart: 0,
    });
    expect(fallbackResult.usdRealReturnPct).not.toBe("25.00");
  });

  it("buildPortfolioValueHistory en az 2 snapshot varsa gerçek noktalardan eğri üretir ve son noktayı güncel değere bağlar", () => {
    const points = buildPortfolioValueHistory(
      "250000",
      "180000",
      "1A",
      "2026-12-04",
      [
        { month: "2026-10", netWorth: "190000" },
        { month: "2026-11", netWorth: "215000" },
      ],
    );

    expect(points).toHaveLength(3);
    expect(points[0]?.value).toBe(190000);
    expect(points[1]?.value).toBe(215000);
    expect(points[2]?.time).toBe("2026-12-04");
    expect(points[2]?.value).toBe(250000);
  });

  it("Gizlilik Modu açıkken adetler, yıllık harcama girişi ve SVG grafik oranları sızmaz", () => {
    const holding = {
      id: "h-sec",
      symbol: "GARAN.IS",
      name: "Garanti BBVA",
      assetClass: "BIST" as const,
      currency: "TRY" as const,
      quantity: "1234.56",
      costTry: "98765",
      marketValueTry: "145678",
      trades: [
        {
          id: "t-1",
          side: "buy" as const,
          tradeDate: "2026-10-01",
          quantity: "1234.56",
          unitPrice: "80",
          currency: "TRY" as const,
          feeAmount: "0",
          fxAtTradeDate: "34.50",
          costTry: "98765",
          costUsdHistorical: "2862.75",
        },
      ],
    };

    const groups = groupPortfolioHoldings([holding]);
    const groupHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioCategoryGroup, {
          group: groups[0]!,
          isExpanded: true,
          onToggle: () => {},
          sparklines: {},
          onSelectDetail: () => {},
          onEdit: () => {},
          onDelete: () => {},
        }),
      ),
    );
    expect(groupHtml).toContain(`${PRIVACY_MASK} adet`);
    expect(groupHtml).not.toContain("1234.56");

    const detailHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(HoldingDetailSheet, {
          holding,
          usdTryRate: "36.00",
          onClose: () => {},
          onAddTrade: () => {},
          onEditHolding: () => {},
          onDeleteHolding: () => {},
        }),
      ),
    );
    expect(detailHtml).toContain(`data-testid="detail-quantity">${PRIVACY_MASK}<`);
    expect(detailHtml).not.toContain("1234.56");

    const previewHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(TradeImpactPreview, {
          side: "sell",
          appliedTrade: {
            id: "t-2",
            side: "sell",
            tradeDate: "2026-12-01",
            quantity: "234.56",
            unitPrice: "100",
            currency: "TRY",
            feeAmount: "0",
            fxAtTradeDate: "36.00",
            costTry: "20000",
            costUsdHistorical: "555.56",
            proceedsTry: "23456",
            realizedPnlTry: "3456",
          },
          replay: {
            assetId: "h-sec",
            isClosed: false,
            lots: [],
            openQuantity: "1000.00",
            openCostTry: "78765.00",
            openCostUsdHistorical: "2307.19",
            averageCostTry: "78.77",
            averageCostUsdHistorical: "2.31",
            totalRealizedPnlTry: "3456.00",
            totalRealizedPnlUsd: "96.00",
            trades: [],
          },
        }),
      ),
    );
    expect(previewHtml).toContain(PRIVACY_MASK);
    expect(previewHtml).not.toContain("1000.00");

    const firePanelHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(FireAndCashflowPanel, {
          annualExpense: "543210",
          expectedRealReturn: "0.05",
          cashflows: [],
          initialSubTab: "goal",
          onUpdateFireSettings: () => {},
          onAddCashflow: () => {},
          onRemoveCashflow: () => {},
          onUpdateCashflow: () => {},
        }),
      ),
    );
    expect(firePanelHtml).toContain("****");
    expect(firePanelHtml).not.toContain("543210");

    const settingsSheetHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(FireSettingsSheet, {
          annualExpense: "543210",
          expectedRealReturn: "0.05",
          onUpdateFireSettings: () => {},
          onClose: () => {},
        }),
      ),
    );
    expect(settingsSheetHtml).toContain('placeholder="****"');
    expect(settingsSheetHtml).not.toContain("543210");

    const cashflowCardHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(CashflowBarAndCategoryCard, {
          monthlySummaries: [
            {
              period: "2026-11",
              currency: "TRY",
              totalIncome: "90000",
              totalExpense: "30000",
              netCashflow: "60000",
              savingsRatePct: "66.67",
            },
          ],
          selectedMonth: "2026-11",
          selectedMonthSummary: summarizeCashflows([], { currency: "TRY" }),
        }),
      ),
    );
    expect(cashflowCardHtml).toContain("Grafik gizlilik modunda gizlendi.");
    expect(cashflowCardHtml).not.toContain("<svg");
    expect(cashflowCardHtml).not.toContain("cashflow-net-node-2026-11");
    expect(cashflowCardHtml).not.toContain('height="48"');
    expect(cashflowCardHtml).not.toContain('height="138"');
    expect(cashflowCardHtml).not.toContain("90000");
    expect(cashflowCardHtml).not.toContain("90.000");

    const chartHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(FinancialChartCard, {
          title: "FIRE Projeksiyonu",
          series: sanitizeSeriesPoints([
            { label: "Başlangıç", value: "100000" },
            { label: "1. Yıl", value: "900000" },
          ]),
        }),
      ),
    );
    expect(chartHtml).toContain('cy="90"');
    expect(chartHtml).not.toContain("900.000");
  });
});
