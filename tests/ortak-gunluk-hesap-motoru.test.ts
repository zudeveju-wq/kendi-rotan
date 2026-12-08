// @vitest-environment happy-dom
import Decimal from "decimal.js";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { FinancialXRayCard } from "@/components/dashboard/FinancialXRayCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  buildDailyChangeQueryItems,
  indexDailyChangeQuotes,
} from "@/components/portfolio/useDailyMarketChanges";
import {
  calculateEffectiveDailyRate,
  calculateFinancialXRay,
  calculatePortfolioDailyPerformance,
  createAssetHolding,
  type DailyPerformanceHoldingInput,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("Ortak decimal.js Günlük Hesap Motoru (TL/USD Bileşik Kur + Tutarlılık + Kırmızı-Yeşil)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("TL görünümünde ABD hisse ve kripto için bileşik kur etkisi uygular (+2% & +1% -> +3.02%), TRY varlıkta saf TRY % korur", () => {
    const usRate = calculateEffectiveDailyRate("2.00", "USD", "TRY", "1.00");
    expect(usRate?.fxApplied).toBe(true);
    expect(usRate?.fxFallbackUsed).toBe(false);
    expect(usRate?.effectivePct.toDecimalPlaces(2).toFixed(2)).toBe("3.02");

    const index = indexDailyChangeQuotes([
      { symbol: "VOO", market: "US", changePct: "2.00" },
      { symbol: "BTCUSDT", market: "CRYPTO", changePct: "2.00" },
      { symbol: "THYAO.IS", market: "BIST", changePct: "4.00" },
      { symbol: "USD", market: "FX", changePct: "1.00" },
    ]);

    const holdings: DailyPerformanceHoldingInput[] = [
      { id: "h-voo", symbol: "VOO", assetClass: "US_EQUITY", currency: "USD", quantity: "10", marketValueTry: "10302.00" },
      { id: "h-btc", symbol: "BTCUSDT", assetClass: "CRYPTO", currency: "USD", quantity: "0.1", marketValueTry: "10302.00" },
      { id: "h-thy", symbol: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "100", marketValueTry: "10400.00" },
    ];

    const report = calculatePortfolioDailyPerformance(holdings, index, {
      displayCurrency: "TRY",
      usdTryRate: "40.00",
    });

    expect(report.byHoldingId.get("h-voo")?.dailyChangePct).toBe("3.02");
    expect(report.byHoldingId.get("h-voo")?.dailyDelta).toBe("302.00");
    expect(report.byHoldingId.get("h-btc")?.dailyChangePct).toBe("3.02");
    expect(report.byHoldingId.get("h-btc")?.dailyDelta).toBe("302.00");
    expect(report.byHoldingId.get("h-thy")?.dailyChangePct).toBe("4.00");
    expect(report.byHoldingId.get("h-thy")?.dailyDelta).toBe("400.00");
    expect(report.summary?.dailyDelta).toBe("1004.00");
    expect(report.fxFallbackUsed).toBe(false);
  });

  it("USD görünümünde ABD hisse/kripto saf USD % gösterir, TRY varlıkta ters kur etkisi uygular: (1 + r_try) / (1 + r_usdtry) - 1", () => {
    const index = indexDailyChangeQuotes([
      { symbol: "VOO", market: "US", changePct: "2.00" },
      { symbol: "THYAO.IS", market: "BIST", changePct: "5.00" },
      { symbol: "USD", market: "FX", changePct: "1.00" },
    ]);

    const holdings: DailyPerformanceHoldingInput[] = [
      { id: "h-voo", symbol: "VOO", assetClass: "US_EQUITY", currency: "USD", quantity: "10", marketValueTry: "40800.00" },
      { id: "h-thy", symbol: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "100", marketValueTry: "42000.00" },
    ];

    const report = calculatePortfolioDailyPerformance(holdings, index, {
      displayCurrency: "USD",
      usdTryRate: "40.00",
    });

    // VOO: saf USD +%2.00, kur etkisi yok
    const voo = report.byHoldingId.get("h-voo");
    expect(voo?.currency).toBe("USD");
    expect(voo?.dailyChangePct).toBe("2.00");
    expect(voo?.fxApplied).toBe(false);
    expect(voo?.dailyDelta).toBe("20.00");

    // THYAO: (1.05 / 1.01 - 1) * 100 = +3.960396... -> +3.96%
    const thy = report.byHoldingId.get("h-thy");
    expect(thy?.currency).toBe("USD");
    expect(thy?.dailyChangePct).toBe("3.96");
    expect(thy?.fxApplied).toBe(true);
    expect(report.summary?.currency).toBe("USD");
  });

  it("r_usdtry eksik veya geçersizse kur etkisini 0 kabul edip NaN üretmeden fxFallbackUsed bayrağını true döner", () => {
    const index = indexDailyChangeQuotes([
      { symbol: "VOO", market: "US", changePct: "2.00" },
      { symbol: "USD", market: "FX", changePct: "NaN" },
    ]);

    const report = calculatePortfolioDailyPerformance(
      [{ id: "h-voo", symbol: "VOO", assetClass: "US_EQUITY", currency: "USD", quantity: "1", marketValueTry: "10200.00" }],
      index,
      { displayCurrency: "TRY", usdTryRate: "40.00" },
    );

    expect(report.fxFallbackUsed).toBe(true);
    expect(report.summary?.fxFallbackUsed).toBe(true);
    expect(report.byHoldingId.get("h-voo")?.dailyChangePct).toBe("2.00");
    expect(report.byHoldingId.get("h-voo")?.dailyDelta).toBe("200.00");
  });

  it("Tek kaynak tutarlılığı: Özet toplam günlük tutar == Kategori başlıkları toplamı == Varlık satırları toplamı (kuruş hassasiyeti)", () => {
    const index = indexDailyChangeQuotes([
      { symbol: "THYAO.IS", market: "BIST", changePct: "3.17" },
      { symbol: "MOGAN.IS", market: "BIST", changePct: "-1.43" },
      { symbol: "VOO", market: "US", changePct: "2.33" },
      { symbol: "AFT", market: "TEFAS", changePct: "1.19" },
      { symbol: "ARBUSDT", market: "CRYPTO", changePct: "7.77" },
      { symbol: "USD", market: "FX", changePct: "0.42" },
    ]);

    const holdings: DailyPerformanceHoldingInput[] = [
      { id: "h1", symbol: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "17", marketValueTry: "5333.33" },
      { id: "h2", symbol: "MOGAN.IS", assetClass: "BIST", currency: "TRY", quantity: "123", marketValueTry: "2777.77" },
      { id: "h3", symbol: "VOO", assetClass: "US_EQUITY", currency: "USD", quantity: "3", marketValueTry: "14111.11" },
      { id: "h4", symbol: "AFT", assetClass: "FUND", subType: "MENKUL_KIYMET", currency: "TRY", quantity: "900", marketValueTry: "6666.66" },
      { id: "h5", symbol: "ARBUSDT", assetClass: "CRYPTO", currency: "USD", quantity: "500", marketValueTry: "3333.33" },
    ];

    for (const displayCurrency of ["TRY", "USD"] as const) {
      const report = calculatePortfolioDailyPerformance(holdings, index, {
        displayCurrency,
        usdTryRate: "38.75",
      });
      expect(report.summary).not.toBeNull();

      const sumHoldingsDelta = report.holdings.reduce((acc, item) => acc.plus(item.dailyDelta), new Decimal(0));
      const sumGroupsDelta = report.groups.reduce((acc, item) => acc.plus(item.dailyDelta), new Decimal(0));

      expect(report.summary!.dailyDelta).toBe(sumGroupsDelta.toFixed(2));
      expect(report.summary!.dailyDelta).toBe(sumHoldingsDelta.toFixed(2));

      for (const group of report.groups) {
        const groupHoldingsDelta = report.holdings
          .filter((item) => item.assetClass === group.assetClass)
          .reduce((acc, item) => acc.plus(item.dailyDelta), new Decimal(0));
        expect(group.dailyDelta).toBe(groupHoldingsDelta.toFixed(2));
      }
    }
  });

  it("Kırmızı-Yeşil Bozuk Girdi Doğrulaması: bozuk varlıkları izole eder, NaN sızdırmaz ve sağlam varlıkların toplamını bozmaz", () => {
    const index = indexDailyChangeQuotes([
      { symbol: "THYAO.IS", market: "BIST", changePct: "5.00" },
      { symbol: "BAD1.IS", market: "BIST", changePct: "NaN" },
      { symbol: "BAD2.IS", market: "BIST", changePct: "Infinity" },
      { symbol: "BAD3.IS", market: "BIST", changePct: "-100" }, // 1 + r == 0 (sıfıra bölme tuzağı)
      { symbol: "BAD4.IS", market: "BIST", changePct: "-150" }, // -100% altı
      { symbol: "BAD5.IS", market: "BIST", changePct: "abc" },
    ]);
    // Kasıtlı doğrudan index enjeksiyonu (-100% ve bozuk değerler)
    const poisonedIndex = {
      byMarketSymbol: new Map([
        ...index.byMarketSymbol.entries(),
        ["BIST::POISON1.IS", "-100"],
        ["BIST::POISON2.IS", "Infinity"],
        ["BIST::POISON3.IS", "abc"],
      ]),
      bySymbol: index.bySymbol,
      usdTryChangePct: "NaN",
    };

    const holdings: DailyPerformanceHoldingInput[] = [
      { id: "ok-1", symbol: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "10500.00" },
      { id: "bad-nan", symbol: "BAD1.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "5000.00" },
      { id: "bad-inf", symbol: "BAD2.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "5000.00" },
      { id: "bad-zero-val", symbol: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "0" },
      { id: "bad-neg-val", symbol: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "-2500" },
      { id: "bad-str-val", symbol: "THYAO.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "abc" as unknown as string },
      { id: "poison-100", symbol: "POISON1.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "4000.00" },
      { id: "poison-inf", symbol: "POISON2.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "4000.00" },
      { id: "poison-abc", symbol: "POISON3.IS", assetClass: "BIST", currency: "TRY", quantity: "10", marketValueTry: "4000.00" },
    ];

    const report = calculatePortfolioDailyPerformance(holdings, poisonedIndex, {
      displayCurrency: "TRY",
      usdTryRate: "40.00",
    });

    expect(report.holdings).toHaveLength(1);
    expect(report.holdings[0]?.id).toBe("ok-1");
    expect(report.summary?.coveredCount).toBe(1);
    expect(report.summary?.ignoredCount).toBe(8);
    expect(report.summary?.dailyDelta).toBe("500.00");
    expect(report.summary?.dailyChangePct).toBe("5.00");
    expect(report.summary?.dailyDelta).not.toContain("NaN");
    expect(report.summary?.dailyChangePct).not.toContain("NaN");
  });

  it("buildDailyChangeQueryItems FX:USD (USDTRY=X) kalemini ekler ve FinancialXRayCard ortak motor özetini gösterir", async () => {
    const holding = createAssetHolding({
      id: "h-voo",
      symbol: "VOO",
      name: "Vanguard S&P 500",
      assetClass: "US_EQUITY",
      currency: "USD",
      quantity: "10",
      marketValueTry: "10302.00",
      costTry: "9000.00",
    });
    const queryItems = buildDailyChangeQueryItems([holding]);
    expect(queryItems).toContain("US:VOO");
    expect(queryItems).toContain("FX:USD");

    const index = indexDailyChangeQuotes([
      { symbol: "VOO", market: "US", changePct: "2.00" },
      { symbol: "USD", market: "FX", changePct: "1.00" },
    ]);
    const report = calculatePortfolioDailyPerformance([holding], index, {
      displayCurrency: "TRY",
      usdTryRate: "40.00",
    });
    const xray = calculateFinancialXRay({
      totalPortfolioTry: "10302.00",
      totalCostTry: "9000.00",
      usdTryRate: "40.00",
      annualInflationPct: "44.00",
      fireTargetTry: "1000000.00",
      fireProgressPct: "1.03",
      fireYearsPart: 15,
      fireMonthsPart: 0,
      dailyPerformance: report.summary,
    });

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(FinancialXRayCard, {
            xray,
            displayCurrency: "TRY",
            usdTryRate: "40.00",
          }),
        ),
      );
    });

    expect(host.querySelector('[data-testid="xray-daily-pct"]')?.textContent).toBe("+3,02%");
    expect(host.querySelector('[data-testid="xray-daily-amt"]')?.textContent).toContain("302,00");

    await act(async () => {
      root.unmount();
    });
  });
});
