// @vitest-environment happy-dom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK } from "@/core/finance";

function renderSheet(holding: HoldingRecord, options?: { usdTryRate?: string; defaultPrivate?: boolean }): string {
  return renderToStaticMarkup(
    React.createElement(
      PrivacyProvider,
      { defaultPrivate: options?.defaultPrivate ?? false },
      React.createElement(HoldingDetailSheet, {
        holding,
        usdTryRate: options?.usdTryRate ?? "50.00",
        onClose: () => undefined,
      }),
    ),
  );
}

describe("HoldingDetailSheet — Ağırlıklı Ort. Maliyet (WAC) Birim USD Gösterimi", () => {
  it("tarihsel toplam USD maliyetinden 1 USD altı birim maliyeti 4 ondalıkla gösterir (ARB örneği)", () => {
    const arb: HoldingRecord = {
      id: "h-arb",
      symbol: "ARB",
      name: "Arbitrum",
      assetClass: "CRYPTO",
      currency: "TRY",
      quantity: "11080.00000000",
      marketValueTry: "58502.40",
      costTry: "270475.00",
      costUsdHistorical: "6761.88",
    };
    const html = renderSheet(arb, { usdTryRate: "51.05" });
    expect(html).toContain('data-testid="detail-wac-usd"');
    expect(html).toContain("0,6103 USD");
  });

  it("averageCostUsdHistorical >= 1 USD ise 2 ondalıkla gösterir", () => {
    const aapl: HoldingRecord = {
      id: "h-aapl",
      symbol: "AAPL",
      name: "Apple",
      assetClass: "US_EQUITY",
      currency: "USD",
      quantity: "10",
      marketValueTry: "80000.00",
      costTry: "72750.00",
      averageCostTry: "7275.00",
      averageCostUsdHistorical: "145.50",
      costUsdHistorical: "1455.00",
    };
    const html = renderSheet(aapl, { usdTryRate: "50.00" });
    expect(html).toContain("145,50 USD");
  });

  it("tarihsel USD alanı yoksa güncel kur üzerinden birim USD maliyeti hesaplar", () => {
    const strk: HoldingRecord = {
      id: "h-strk",
      symbol: "STRK",
      name: "Starknet",
      assetClass: "CRYPTO",
      currency: "TRY",
      quantity: "1000",
      marketValueTry: "10000.00",
      costTry: "25000.00",
    };
    const html = renderSheet(strk, { usdTryRate: "50.00" });
    expect(html).toContain("0,5000 USD");
  });

  it("Gizlilik Modu açıkken birim USD maliyetini maskeler (DOM'a rakam sızdırmaz)", () => {
    const arb: HoldingRecord = {
      id: "h-arb",
      symbol: "ARB",
      name: "Arbitrum",
      assetClass: "CRYPTO",
      currency: "TRY",
      quantity: "11080",
      marketValueTry: "58502.40",
      costTry: "270475.00",
      costUsdHistorical: "6761.88",
    };
    const html = renderSheet(arb, { usdTryRate: "51.05", defaultPrivate: true });
    expect(html).toContain('data-testid="detail-wac-usd"');
    expect(html).toContain(PRIVACY_MASK);
    expect(html).not.toContain("0,6103");
  });
});
