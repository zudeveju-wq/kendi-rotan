import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { buildLiveDashboardInsights } from "@/components/dashboard/dashboardInsights";
import { createDefaultState, getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import { percentInputToRatio, ratioToPercentInput } from "@/components/fire/cashflowLabels";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TrMarketSummaryCard } from "@/components/portfolio/TrMarketSummaryCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  applyRecurringTemplateRevision,
  buildCategoryBreakdown,
  calculateBesNetWorthBreakdown,
  calculateFinancialXRay,
  createAssetHolding,
  createCashflowEntry,
  createRecurringTemplate,
  groupPortfolioHoldings,
  isBefasStateContributionFund,
  materializeRecurringForMonth,
  mergeManualAndRecurringCashflows,
  resolveTemplateAmountForMonth,
  summarizeCashflows,
} from "@/core/finance";

const GHK_HOLDING = createAssetHolding({
  id: "h-ghk",
  symbol: "GHK",
  name: "Garanti Emeklilik Katkı EYF",
  assetClass: "FUND",
  subType: "EMEKLILIK",
  currency: "TRY",
  quantity: "500",
  marketValueTry: "100000",
  costTry: "80000",
});

describe("Faz 12D — Tekrarlayan Gelir/Gider Şablonları", () => {
  it("zam geldiğinde geçmiş ayları bozmadan yalnızca yeni aydan itibaren yeni tutarı uygular", () => {
    const salary = createRecurringTemplate({
      id: "tpl-salary",
      title: "Aylık Maaş",
      flowType: "INCOME",
      category: "SALARY",
      amount: "85000",
      currency: "TRY",
      dayOfMonth: 15,
      startMonth: "2026-01",
      note: "Net maaş",
    });

    const raised = applyRecurringTemplateRevision(salary, "2026-07", "110000");

    expect(resolveTemplateAmountForMonth(raised, "2025-12")).toBeNull();
    expect(resolveTemplateAmountForMonth(raised, "2026-01")).toBe("85000.00");
    expect(resolveTemplateAmountForMonth(raised, "2026-06")).toBe("85000.00");
    expect(resolveTemplateAmountForMonth(raised, "2026-07")).toBe("110000.00");
    expect(resolveTemplateAmountForMonth(raised, "2026-12")).toBe("110000.00");

    expect(materializeRecurringForMonth([raised], "2026-06")[0]?.amount).toBe("85000.00");
    const july = materializeRecurringForMonth([raised], "2026-07")[0];
    expect(july?.amount).toBe("110000.00");
    expect(july?.flowDate).toBe("2026-07-15");
  });

  it("ay sonu günlerini Şubat ayına kırpar, manuel kayıtlarla birleştirir ve kategori dağılımı üretir", () => {
    const rent = createRecurringTemplate({
      id: "tpl-rent",
      title: "Ev Kirası",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "25000",
      currency: "TRY",
      dayOfMonth: 31,
      startMonth: "2026-01",
    });
    expect(materializeRecurringForMonth([rent], "2026-02")[0]?.flowDate).toBe("2026-02-28");

    const manual = createCashflowEntry({
      id: "cf-food",
      flowType: "VARIABLE_EXPENSE",
      category: "FOOD",
      amount: "5000",
      currency: "TRY",
      flowDate: "2026-02-10",
      note: "Market",
    });
    const merged = mergeManualAndRecurringCashflows([manual], [rent], ["2026-02"]);
    expect(merged).toHaveLength(2);
    const summary = summarizeCashflows(merged, { currency: "TRY" });
    const breakdown = buildCategoryBreakdown(summary.expenseByCategory);
    expect(breakdown[0]).toEqual({ category: "HOUSING", amount: "25000.00", sharePct: "83.33" });
    expect(breakdown[1]).toEqual({ category: "FOOD", amount: "5000.00", sharePct: "16.67" });
  });

  it("başlangıç ayından önce revizyon veya geçersiz tutarı reddeder", () => {
    const tpl = createRecurringTemplate({
      id: "tpl-1",
      title: "Fatura",
      flowType: "FIXED_EXPENSE",
      category: "UTILITIES",
      amount: "1500",
      currency: "TRY",
      dayOfMonth: 10,
      startMonth: "2026-03",
    });
    expect(() => applyRecurringTemplateRevision(tpl, "2026-02", "2000")).toThrow();
    expect(() => applyRecurringTemplateRevision(tpl, "2026-04", "0")).toThrow();
  });

  it("% reel getiri dönüşümü Decimal hassasiyetiyle çalışır", () => {
    expect(ratioToPercentInput("0.05")).toBe("5");
    expect(ratioToPercentInput("0.075")).toBe("7.5");
    expect(percentInputToRatio("5")).toBe("0.05");
    expect(percentInputToRatio("7,5")).toBe("0.075");
    expect(percentInputToRatio("")).toBeNull();
  });
});

describe("Faz 12D — BEFAS Devlet Katkısı Hak Ediş ve Gerçek Kasa Özeti", () => {
  it("GHK ve GEK fonlarını tanır, hak ediş oranına göre net varlık ve hak edilmeyen tutarı ayırır", () => {
    const holdings = [
      createAssetHolding({
        id: "h-bist",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "200000",
        costTry: "150000",
      }),
      createAssetHolding({
        id: "h-aey",
        symbol: "AEY",
        name: "Anadolu Hayat Emeklilik Dengeli EYF",
        assetClass: "FUND",
        subType: "EMEKLILIK",
        currency: "TRY",
        quantity: "1000",
        marketValueTry: "100000",
        costTry: "80000",
      }),
      createAssetHolding({ ...GHK_HOLDING, marketValueTry: "60000", costTry: "40000" }),
      createAssetHolding({
        id: "h-gek",
        symbol: "GEK",
        name: "Garanti Emeklilik Katılım Devlet Katkısı EYF",
        assetClass: "FUND",
        subType: "EMEKLILIK",
        currency: "TRY",
        quantity: "250",
        marketValueTry: "40000",
        costTry: "30000",
      }),
    ];

    expect(isBefasStateContributionFund(holdings[0])).toBe(false);
    expect(isBefasStateContributionFund(holdings[1])).toBe(false);
    expect(isBefasStateContributionFund(holdings[2])).toBe(true);
    expect(isBefasStateContributionFund(holdings[3])).toBe(true);

    const br4 = calculateBesNetWorthBreakdown(holdings, { tenureYears: "4", isRetired: false });
    expect(br4.grossPortfolioTry).toBe("400000.00");
    expect(br4.besPersonalFundsTry).toBe("100000.00");
    expect(br4.stateContributionGrossTry).toBe("100000.00");
    expect(br4.vestingRatePct).toBe("15.00");
    expect(br4.vestedStateContributionTry).toBe("15000.00");
    expect(br4.unvestedStateContributionTry).toBe("85000.00");
    expect(br4.netVestedPortfolioTry).toBe("315000.00");
    expect(br4.stateContributionHoldings).toHaveLength(2);

    const brRet = calculateBesNetWorthBreakdown(holdings, { tenureYears: "4", isRetired: true });
    expect(brRet.vestingRatePct).toBe("100.00");
    expect(brRet.unvestedStateContributionTry).toBe("0.00");
    expect(brRet.netVestedPortfolioTry).toBe("400000.00");
  });

  it("Türkiye Piyasa Özeti gerçek kasa verilerine bağlanır (temettü + BES + TÜFE reel getiri)", () => {
    const thyao = createAssetHolding({
      id: "h-1",
      symbol: "THYAO.IS",
      name: "THY",
      assetClass: "BIST",
      currency: "TRY",
      quantity: "100",
      marketValueTry: "200000",
      costTry: "100000",
    });
    const divFlow = createCashflowEntry({
      id: "cf-div",
      flowType: "INCOME",
      category: "DIVIDEND",
      amount: "12500",
      currency: "TRY",
      flowDate: "2026-05-10",
      note: "THYAO.IS temettü",
    });

    const live = buildLiveDashboardInsights({
      annualExpense: "420000",
      holdings: [thyao, { ...GHK_HOLDING, costTry: "50000" }],
      cashflows: [divFlow],
      besSettings: { tenureYears: "7", isRetired: false, annualGrossMinimumWage: "240030" },
    });

    expect(live.isLiveData).toBe(true);
    expect(live.dividendSummary.totalNetTry).toBe("12500.00");
    expect(live.besBreakdown?.vestingRatePct).toBe("35.00");
    expect(live.besBreakdown?.vestedStateContributionTry).toBe("35000.00");
    expect(live.besBreakdown?.unvestedStateContributionTry).toBe("65000.00");
    expect(live.besBreakdown?.netVestedPortfolioTry).toBe("235000.00");
    expect(live.realReturn.initialValueTry).toBe("150000.00");
    expect(live.realReturn.endingNominalValueTry).toBe("235000.00");

    const emptyLive = buildLiveDashboardInsights({ annualExpense: "420000", holdings: [], cashflows: [] });
    expect(emptyLive.isLiveData).toBe(true);
    expect(emptyLive.dividendSummary.totalNetTry).toBe("0.00");
    expect(emptyLive.realReturn.realEndingValueTry).toBe("0.00");
  });
});

describe("Faz 12D — Arayüz ve Kasa Geri Yükleme Doğrulaması", () => {
  it("FireAndCashflowPanel bugünün tarihi, % reel getiri, kısa not, sütun grafiği ve şablonları gösterir", () => {
    const today = getTodayIsoDate();
    const tpl = createRecurringTemplate({
      id: "tpl-maas",
      title: "Maaş",
      flowType: "INCOME",
      category: "SALARY",
      amount: "90000",
      currency: "TRY",
      dayOfMonth: 1,
      startMonth: today.slice(0, 7),
    });

    const noop = () => {};
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FireAndCashflowPanel, {
          annualExpense: "420000", expectedRealReturn: "0.05", cashflows: [], recurringTemplates: [tpl],
          onUpdateFireSettings: noop, onAddCashflow: noop, onRemoveCashflow: noop, onUpdateCashflow: noop,
          onAddRecurringTemplate: noop, onReviseRecurringTemplate: noop, onToggleRecurringTemplate: noop, onRemoveRecurringTemplate: noop,
        }),
      ),
    );

    expect(html).toContain("budget-add-cashflow-btn");
    expect(html).toContain("manual-cashflow-list-section");
    expect(html).toContain("budget-month-picker");
    expect(html).toContain("cashflow-bar-chart-card");
    expect(html).toContain("cashflow-category-breakdown-card");
    expect(html).toContain("budget-list-tab-recurring");
    expect(html).toContain("90.000,00 TL");

    const goalHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FireAndCashflowPanel, {
          annualExpense: "420000", expectedRealReturn: "0.05", cashflows: [],
          recurringTemplates: [tpl], initialSubTab: "goal",
          onUpdateFireSettings: noop, onAddCashflow: noop, onRemoveCashflow: noop, onUpdateCashflow: noop,
        }),
      ),
    );
    expect(goalHtml).toContain("Beklenen Yıllık Reel Getiri (%)");
    expect(goalHtml).toContain("%5");

    const sheetHtml = renderToStaticMarkup(
      createElement(CashflowAddSheet, {
        defaultDate: today,
        onClose: noop,
        onAddCashflow: noop,
      }),
    );
    expect(sheetHtml).toContain(`value="${today}"`);
    expect(sheetHtml).toContain("cashflow-note-input");
    expect(sheetHtml).toContain("cashflow-add-sheet");
  });

  it("TrMarketSummaryCard, FinancialXRayCard ve PortfolioManagerCard BEFAS ayrımını ve Gizlilik Modunu korur", () => {
    const live = buildLiveDashboardInsights({
      annualExpense: "420000",
      holdings: [GHK_HOLDING],
      cashflows: [],
      besSettings: { tenureYears: "4", isRetired: false, annualGrossMinimumWage: "240030" },
    });
    const summaryProps = {
      dividendSummary: live.dividendSummary,
      besSummary: live.besSummary,
      realReturn: live.realReturn,
      ipoScenario: live.ipoScenario,
      isLiveData: true,
      besBreakdown: live.besBreakdown,
    };

    const openHtml = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(TrMarketSummaryCard, summaryProps)),
    );
    expect(openHtml).toContain("Gerçek Kasa Verisi");
    expect(openHtml).toContain("befas-vesting-breakdown");
    expect(openHtml).toContain("15.000,00 TL");
    expect(openHtml).toContain("85.000,00 TL");

    const privateHtml = renderToStaticMarkup(
      createElement(PrivacyProvider, { defaultPrivate: true }, createElement(TrMarketSummaryCard, summaryProps)),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain("85.000");

    const xray = calculateFinancialXRay({
      totalPortfolioTry: live.besBreakdown!.netVestedPortfolioTry,
      totalCostTry: "80000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "1000000",
      fireProgressPct: "1.50",
      fireYearsPart: 10,
      fireMonthsPart: 0,
    });
    const xrayHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FinancialXRayCard, { xray, besBreakdown: live.besBreakdown, displayCurrency: "TRY", usdTryRate: "36.00" }),
      ),
    );
    expect(xrayHtml).toContain("xray-bes-vesting-note");

    const ghkGroup = groupPortfolioHoldings([GHK_HOLDING])[0]!;
    const portfolioHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioCategoryGroup, {
          group: ghkGroup,
          isExpanded: true,
          onToggle: () => {},
          onSelectDetail: () => {},
        }),
      ),
    );
    expect(portfolioHtml).toContain("holding-bes-state-badge-h-ghk");
    expect(portfolioHtml).toContain("Devlet Katkısı (BEFAS)");

    const collapsedHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: [GHK_HOLDING],
          usdTryRate: "36.00",
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );
    expect(collapsedHtml).toContain('aria-expanded="false"');
  });

  it("restoreStoredRecords tekrarlayan şablonları ve BES ayarlarını güvenle geri yükler", () => {
    const base = createDefaultState();
    const tpl = createRecurringTemplate({
      id: "tpl-restore",
      title: "Kira",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "22000",
      currency: "TRY",
      dayOfMonth: 5,
      startMonth: "2026-01",
    });

    const restored = restoreStoredRecords(base, {
      holdings: base.holdings,
      cashflows: base.cashflows,
      recurringTemplates: [tpl],
      besSettings: { tenureYears: "10", isRetired: false, annualGrossMinimumWage: "260000" },
    });

    expect(restored.recurringTemplates).toHaveLength(1);
    expect(restored.recurringTemplates?.[0]?.id).toBe("tpl-restore");
    expect(restored.besSettings?.tenureYears).toBe("10");
  });
});
