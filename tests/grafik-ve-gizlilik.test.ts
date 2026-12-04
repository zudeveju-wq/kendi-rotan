import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinancialChartCard } from "@/components/charts/FinancialChartCard";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  buildPortfolioSeries,
  computeSvgLineGeometry,
  formatMoney,
  sanitizeSeriesPoints,
} from "@/core/finance";

describe("Grafik Veri Donusturuculeri ve Fallback Davranisi", () => {
  it("bos seri durumunda cokmeden guvenli bos seri dondurur", () => {
    const empty = sanitizeSeriesPoints([]);
    expect(empty.isEmpty).toBe(true);
    expect(empty.isSinglePoint).toBe(false);
    expect(empty.latestValue).toBeNull();

    const geometry = computeSvgLineGeometry(empty);
    expect(geometry.isEmpty).toBe(true);
    expect(geometry.coordinates).toHaveLength(0);
  });

  it("NaN, Infinity, null ve eksik degerleri guvenli sekilde eler", () => {
    const series = sanitizeSeriesPoints([
      { label: "Oca", value: Number.NaN },
      { label: "Sub", value: "NaN" },
      { label: "Mar", value: null },
      { label: "", value: "1000" },
      { label: "Nis", value: "15000.456" },
    ]);

    expect(series.droppedInvalidCount).toBe(4);
    expect(series.isEmpty).toBe(false);
    expect(series.isSinglePoint).toBe(true);
    expect(series.latestValue).toBe("15000.46");
  });

  it("tek nokta ve sabit degerli serilerde sifira bolme hatasi vermez", () => {
    const single = buildPortfolioSeries([{ date: "2026-01-01", marketValueTry: "250000" }]);
    const singleGeo = computeSvgLineGeometry(single, 480, 180, 16);
    expect(singleGeo.isSinglePoint).toBe(true);
    expect(singleGeo.coordinates).toHaveLength(1);
    expect(Number.isFinite(singleGeo.coordinates[0]?.x)).toBe(true);
    expect(Number.isFinite(singleGeo.coordinates[0]?.y)).toBe(true);

    const flat = buildPortfolioSeries([
      { date: "2026-01-01", marketValueTry: "100000" },
      { date: "2026-02-01", marketValueTry: "100000" },
    ]);
    const flatGeo = computeSvgLineGeometry(flat, 480, 180, 16);
    expect(flatGeo.coordinates).toHaveLength(2);
    expect(Number.isFinite(flatGeo.coordinates[0]?.y)).toBe(true);
    expect(Number.isFinite(flatGeo.coordinates[1]?.y)).toBe(true);
  });

  it("FinancialChartCard bos seri ve tek nokta icin fallback HTML render eder", () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(FinancialChartCard, {
        title: "Portfoy Grafigi",
        series: sanitizeSeriesPoints([]),
      }),
    );
    expect(emptyHtml).toContain('data-chart-state="empty"');
    expect(emptyHtml).toContain("Henuz grafik verisi bulunmuyor.");

    const singleHtml = renderToStaticMarkup(
      createElement(FinancialChartCard, {
        title: "Portfoy Grafigi",
        series: buildPortfolioSeries([{ date: "2026-01-01", marketValueTry: "125000" }]),
      }),
    );
    expect(singleHtml).toContain('data-chart-state="single-point"');
    expect(singleHtml).toContain("125.000,00 TL");
  });
});

describe("Gizlilik Modu (****) ve DOM Sizinti Korumasi", () => {
  it("formatMoney gizlilik modu acikken ham tutari gizler", () => {
    expect(formatMoney("1250000.50", "TRY", false)).toBe("1.250.000,50 TL");
    expect(formatMoney("1250000.50", "TRY", true)).toBe(PRIVACY_MASK);
  });

  it("gizlilik modu acikken MaskedAmount, MaskedMetric ve FinancialChartCard DOM'a ham sayi sizdirmaz", () => {
    const secretAmount = "9876543.21";
    const secretSeries = buildPortfolioSeries([
      { date: "2026-01", marketValueTry: "5432100.00" },
      { date: "2026-02", marketValueTry: "6543210.00" },
    ]);

    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(
          "div",
          null,
          createElement(MaskedAmount, { amount: secretAmount, currency: "TRY" }),
          createElement(MaskedMetric, { value: "42.75", isPercentage: true, maskWhenPrivate: true }),
          createElement(FinancialChartCard, {
            title: "Gizli Portfoy",
            series: secretSeries,
            currency: "TRY",
          }),
        ),
      ),
    );

    expect(html).toContain(PRIVACY_MASK);
    expect(html).not.toContain("9876543");
    expect(html).not.toContain("9.876.543");
    expect(html).not.toContain("42.75");
    expect(html).not.toContain("5432100");
    expect(html).not.toContain("5.432.100");
    expect(html).not.toContain("6543210");
    expect(html).not.toContain("6.543.210");
  });
});
