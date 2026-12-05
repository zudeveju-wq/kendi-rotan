import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LightweightMarketChart } from "@/components/charts/LightweightMarketChart";
import { PortfolioWatchlistChart } from "@/components/charts/PortfolioWatchlistChart";
import { buildPortfolioWatchlist } from "@/components/charts/usePortfolioChartFeed";
import { normalizeCryptoStreamPair } from "@/components/charts/useCryptoLiveFeed";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import {
  chartSeriesPriceFormat,
  displayAssetCode,
  formatApproxTry,
  formatAxisQuote,
  formatQuotePrice,
  lockedQuoteCurrency,
  stripCryptoUsdtSuffix,
  updateLatestCandle,
} from "@/core/finance";

function holding(partial: Pick<HoldingRecord, "id" | "symbol" | "assetClass" | "currency" | "marketValueTry"> & Partial<HoldingRecord>): HoldingRecord {
  return {
    name: partial.symbol,
    quantity: "1",
    costTry: "10.00",
    ...partial,
  };
}

describe("Grafik para birimi, sembol ve ondalik hassasiyeti", () => {
  it("OPUSDT ve SEI gorunumde yalin koda, akista USDT ciftine normalize edilir", () => {
    expect(stripCryptoUsdtSuffix("OPUSDT")).toBe("OP");
    expect(stripCryptoUsdtSuffix("OP/USDT")).toBe("OP");
    expect(stripCryptoUsdtSuffix("OP-USDT")).toBe("OP");
    expect(stripCryptoUsdtSuffix("SEIUSDT")).toBe("SEI");
    expect(displayAssetCode("SEI", "CRYPTO")).toBe("SEI");
    expect(displayAssetCode("THYAO.IS", "BIST")).toBe("THYAO.IS");

    expect(normalizeCryptoStreamPair("OP")).toBe("OPUSDT");
    expect(normalizeCryptoStreamPair("SEI")).toBe("SEIUSDT");
    expect(normalizeCryptoStreamPair("OPUSDT")).toBe("OPUSDT");
    expect(normalizeCryptoStreamPair("OP/USDT")).toBe("OPUSDT");
    expect(normalizeCryptoStreamPair("sei-usdt")).toBe("SEIUSDT");
  });

  it("kripto holding currency TRY olsa da grafik para birimi USD kalir; BIST TL, ABD hissesi USD", () => {
    const { items } = buildPortfolioWatchlist([
      holding({
        id: "op",
        symbol: "OPUSDT",
        assetClass: "CRYPTO",
        currency: "TRY",
        marketValueTry: "40.00",
      }),
      holding({
        id: "sei",
        symbol: "SEI",
        assetClass: "CRYPTO",
        currency: "TRY",
        marketValueTry: "90.00",
      }),
      holding({
        id: "bist",
        symbol: "THYAO",
        assetClass: "BIST",
        currency: "USD",
        marketValueTry: "10.00",
      }),
      holding({
        id: "us",
        symbol: "VOO",
        assetClass: "US_EQUITY",
        currency: "TRY",
        marketValueTry: "20.00",
      }),
    ]);

    const sei = items.find((item) => item.rawSymbol === "SEI");
    const op = items.find((item) => item.rawSymbol === "OPUSDT");
    const bist = items.find((item) => item.assetClass === "BIST");
    const us = items.find((item) => item.assetClass === "US_EQUITY");

    expect(sei).toMatchObject({ symbol: "SEIUSDT", displaySymbol: "SEI", currency: "USD" });
    expect(op).toMatchObject({ symbol: "OPUSDT", displaySymbol: "OP", currency: "USD" });
    expect(bist).toMatchObject({ symbol: "THYAO.IS", currency: "TRY" });
    expect(us).toMatchObject({ symbol: "VOO", currency: "USD" });
    expect(lockedQuoteCurrency("CRYPTO")).toBe("USD");
    expect(lockedQuoteCurrency("TEFAS")).toBe("TRY");
    expect(lockedQuoteCurrency("BEFAS")).toBe("TRY");
  });

  it("1 altindaki fiyat 4 hane, 1 ve uzeri 2 hane formatlanir", () => {
    expect(formatQuotePrice("0.0612", "USD")).toBe("0,0612 USD");
    expect(formatQuotePrice("124.5", "TRY")).toBe("124,50 TL");
    expect(formatQuotePrice("124.5", "USD")).toBe("124,50 USD");
    expect(formatAxisQuote("0.0612", "USD")).toBe("0,0612 $");
    expect(formatAxisQuote("124.5", "TRY")).toBe("124,50 ₺");
    expect(formatApproxTry("0.0612", "36")).toBe("≈ ₺2,20");

    const updated = updateLatestCandle(
      [{ time: "2026-12-01", open: 0.06, high: 0.06, low: 0.06, close: 0.06, value: 0.06 }],
      "0.06124",
    );
    expect(updated[0]?.close).toBe(0.0612);

    expect(chartSeriesPriceFormat(updated).precision).toBe(4);
    expect(chartSeriesPriceFormat(updated).minMove).toBe(0.0001);
    expect(
      chartSeriesPriceFormat([
        { open: 124.5, high: 125, low: 124, close: 124.5, value: 124.5 },
      ]).precision,
    ).toBe(2);
  });

  it("cip ve baslik yalin kod gosterir; 1 alti kripto fiyati USD ve yaklasik TL olarak kalir", () => {
    const html = renderToStaticMarkup(
      createElement(
        ThemeProvider,
        null,
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(
            "div",
            null,
            createElement(PortfolioWatchlistChart, {
              holdings: [
                holding({
                  id: "op",
                  symbol: "OPUSDT",
                  assetClass: "CRYPTO",
                  currency: "TRY",
                  marketValueTry: "10.00",
                }),
                holding({
                  id: "sei",
                  symbol: "SEI",
                  assetClass: "CRYPTO",
                  currency: "TRY",
                  marketValueTry: "30.00",
                }),
              ],
              usdTryRate: "36.00",
            }),
            createElement(LightweightMarketChart, {
              title: "SEI",
              points: [
                { time: "2026-12-01", open: 0.06, high: 0.062, low: 0.059, close: 0.0612, value: 0.0612 },
              ],
              currency: "USD",
              showTryEquivalent: true,
              usdTryRate: "36.00",
              timeframe: "1A",
              onTimeframeChange: () => {},
            }),
          ),
        ),
      ),
    );

    expect(html).toContain("Piyasa Grafiği — SEI");
    expect(html).toContain(">OP<");
    expect(html).toContain(">SEI<");
    expect(html).not.toMatch(/>OPUSDT</);
    expect(html).toContain("0,0612 USD");
    expect(html).toContain("≈ ₺2,20");
    expect(html).not.toContain("0,06 TL");
    expect(html).not.toContain("0,0612 TL");
  });
});
