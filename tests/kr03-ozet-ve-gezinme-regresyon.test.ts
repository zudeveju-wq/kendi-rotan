import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardChrome } from "@/components/dashboard/DashboardChrome";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { OverviewCompassCard } from "@/components/dashboard/OverviewCompassCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK, calculateFinancialXRay } from "@/core/finance";

function buildXray(overrides: Partial<Parameters<typeof calculateFinancialXRay>[0]> = {}) {
  return calculateFinancialXRay({
    totalPortfolioTry: "500000.00",
    totalCostTry: "400000.00",
    usdTryRate: "36.00",
    annualInflationPct: "44.00",
    fireTargetTry: "1000000.00",
    fireProgressPct: "50.00",
    fireYearsPart: 4,
    fireMonthsPart: 6,
    ...overrides,
  });
}

describe("KR03-A-01-R1 Regresyon — Decimal FIRE yüzdesi, Drive metni ve gizlilik adet maskelemesi", () => {
  it("1) OverviewCompassCard 99.95 -> %99,95 ve 125.00 -> %125,00 iki basamaklı Decimal korur; yay tam turla sınırlıdır", () => {
    const html99 = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewCompassCard, {
          xray: buildXray({ fireProgressPct: "99.95" }),
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          onOpenFireTab: () => {},
        }),
      ),
    );
    expect(html99).toContain("%99,95");
    expect(html99).toContain("yüzde 99,95");
    expect(html99).not.toContain("%100,0");

    const html125 = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewCompassCard, {
          xray: buildXray({ fireProgressPct: "125.00" }),
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          onOpenFireTab: () => {},
        }),
      ),
    );
    expect(html125).toContain("%125,00");
    expect(html125).toContain("yüzde 125,00");
    expect(html125).toContain('stroke-dashoffset="0"');

    const htmlPrivate = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(OverviewCompassCard, {
          xray: buildXray({ fireProgressPct: "137.42" }),
          displayCurrency: "TRY",
          usdTryRate: "36.00",
          onOpenFireTab: () => {},
        }),
      ),
    );
    const withoutDecorativeSvg = htmlPrivate.replace(/<svg[\s\S]*?<\/svg>/g, "");
    expect(withoutDecorativeSvg).not.toContain("137");
    expect(withoutDecorativeSvg).not.toContain("42");
    expect(htmlPrivate).not.toContain("%137,42");
    expect(htmlPrivate).not.toContain('r="6"');
    expect(htmlPrivate).toContain("Hedef ilerlemesi gizli");
  });

  it("2) DashboardChrome koşulsuz 'Veriler yalnızca bu cihazda.' güvencesi vermez", () => {
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(DashboardChrome, {
          activeTab: "ozet",
          onSelectTab: () => {},
          tradeEntryBlocked: false,
          displayCurrency: "TRY",
          onToggleCurrency: () => {},
          syncBadge: createElement("span", null, "Yedekli"),
        }),
      ),
    );
    expect(html).not.toContain("Veriler yalnızca bu cihazda.");
  });

  it("3) FinancialXRayCard gizlilik modunda vadeli mevduat ve aktif borç adetlerini de maskeler", () => {
    const xrayWithAccounts = {
      ...buildXray(),
      termDepositActiveCount: 3,
      termDepositTotalTry: "150000.00",
      termDepositMaturityNetInterestTry: "12500.00",
      debtActiveCount: 2,
      debtTotalRemainingTry: "85000.00",
      deductedDebtTry: "85000.00",
      grossWorthTry: "585000.00",
    };

    const htmlVisible = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(FinancialXRayCard, {
          xray: xrayWithAccounts,
          displayCurrency: "TRY",
          usdTryRate: "36.00",
        }),
      ),
    );
    expect(htmlVisible).toContain("Vadeli Mevduat (3)");
    expect(htmlVisible).toContain("Aktif Borç (2)");

    const htmlPrivate = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(FinancialXRayCard, {
          xray: xrayWithAccounts,
          displayCurrency: "TRY",
          usdTryRate: "36.00",
        }),
      ),
    );
    expect(htmlPrivate).toContain(PRIVACY_MASK);
    expect(htmlPrivate).not.toContain("(3)");
    expect(htmlPrivate).not.toContain("(2)");
    expect(htmlPrivate).not.toContain("150.000");
    expect(htmlPrivate).not.toContain("85.000");
  });
});
