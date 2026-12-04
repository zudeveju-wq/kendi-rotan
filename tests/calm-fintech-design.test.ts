import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { SupportFooter } from "@/components/dashboard/SupportFooter";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  CHART_TIMEFRAMES,
  CHART_VIEW_MODES,
  PRIVACY_MASK,
  buildCryptoHistory,
  buildPortfolioValueHistory,
  calculateFinancialXRay,
  updateLatestCandle,
} from "@/core/finance";

const ROOT = path.resolve(__dirname, "..");

describe("Faz 7 — DESIGN.md ve Calm Fintech Tasarim Kilidi", () => {
  it("repo kokunde DESIGN.md mevcuttur ve tum zorunlu kurallari icerir", () => {
    const designPath = path.join(ROOT, "DESIGN.md");
    expect(fs.existsSync(designPath)).toBe(true);

    const content = fs.readFileSync(designPath, "utf8");
    const requiredRules: Array<[RegExp, string]> = [
      [/Calm Fintech/i, "Calm Fintech felsefesi"],
      [/tabular-nums/, "tabular-nums sayisal hizalama"],
      [/48x48px/, "Minimum 48x48px dokunma hedefi"],
      [/WCAG/i, "WCAG kontrast oranlari"],
      [/\*\*\*\*/, "Gizlilik Modu **** maskeleme"],
      [/lightweight-charts/, "TradingView lightweight-charts"],
      [/Projeyi Yaşat \/ Destekle/i, "Gonullu destek modeli"],
      [/Atmospheric Glass/i, "Atmospheric Glass yasagi"],
    ];

    for (const [pattern, label] of requiredRules) {
      expect(pattern.test(content), `DESIGN.md eksik kural: ${label}`).toBe(true);
    }
  });

  it("globals.css icinde tabular-nums, 48px dokunma hedefi ve focus-visible tanimlidir", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("font-variant-numeric: tabular-nums");
    expect(css).toContain("min-width: 48px");
    expect(css).toContain("min-height: 48px");
    expect(css).toContain(":focus-visible");
  });
});

describe("Finansal Rontgen ve Grafik Veri Motorlari", () => {
  it("calculateFinancialXRay net varlik, reel getiri ve katki/buyume ayrimini hesaplar", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "1250000",
      totalCostTry: "1060000",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "10500000",
      fireProgressPct: "11.90",
      fireYearsPart: 9,
      fireMonthsPart: 4,
    });

    expect(xray.netWorthTry).toBe("1250000.00");
    expect(xray.ownContributionTry).toBe("1060000.00");
    expect(xray.marketGrowthTry).toBe("190000.00");
    expect(xray.fireRunwayLabel).toBe("9 Yıl 4 Ay");
    expect(Number(xray.ownContributionSharePct) + Number(xray.marketGrowthSharePct)).toBeCloseTo(
      100,
      2,
    );
  });

  it("portfoy ve kripto OHLC serileri uretir ve canli mumu gunceller", () => {
    const series = buildPortfolioValueHistory("1250000", "1060000", "1A");
    expect(series.length).toBeGreaterThan(10);
    expect(series[series.length - 1]?.close).toBe(1250000);

    const crypto = buildCryptoHistory("96420.00", "1G");
    expect(crypto.length).toBeGreaterThan(5);
    const updated = updateLatestCandle(crypto, "97100.50");
    expect(updated[updated.length - 1]?.close).toBe(97100.5);
    expect(updated[updated.length - 1]?.high).toBeGreaterThanOrEqual(97100.5);
  });
});

describe("Bilesen SSR, a11y ve Gizlilik Modu (****) Korumasi", () => {
  it("FinancialXRayCard, LightweightMarketChart ve SupportFooter gizlilik modunda tutar sizdirmaz", () => {
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "8765432.10",
      totalCostTry: "6543210.00",
      usdTryRate: "36.00",
      annualInflationPct: "44.00",
      fireTargetTry: "15000000",
      fireProgressPct: "58.43",
      fireYearsPart: 4,
      fireMonthsPart: 2,
    });
    const points = buildPortfolioValueHistory("8765432.10", "6543210.00", "1A");

    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(
          "div",
          null,
          createElement(FinancialXRayCard, {
            xray,
            displayCurrency: "TRY",
            usdTryRate: "36.00",
          }),
          createElement(LightweightMarketChart, {
            title: "Portföy Değer Eğrisi",
            points,
            currency: "TRY",
            timeframe: "1A",
            onTimeframeChange: () => {},
          }),
          createElement(SupportFooter),
        ),
      ),
    );

    expect(html).toContain(PRIVACY_MASK);
    expect(html).not.toContain("8765432");
    expect(html).not.toContain("8.765.432");
    expect(html).not.toContain("6543210");
    expect(html).not.toContain("6.543.210");
    expect(html).toContain("Projeyi Yaşat / Destekle");
    expect(html).toContain("kr-tabular");
    expect(html).toContain("kr-touch-target");

    for (const tf of CHART_TIMEFRAMES) {
      expect(html).toContain(`data-testid="timeframe-${tf}"`);
    }
    for (const mode of CHART_VIEW_MODES) {
      expect(html).toContain(`data-testid="view-mode-${mode.id}"`);
    }
  });
});
