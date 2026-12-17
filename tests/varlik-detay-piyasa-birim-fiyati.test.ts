// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK } from "@/core/finance";

function makeHolding(
  partial: Partial<HoldingRecord> & Pick<HoldingRecord, "id" | "symbol" | "assetClass">,
): HoldingRecord {
  return {
    name: partial.symbol,
    currency: "TRY",
    quantity: "1",
    costTry: "100.00",
    marketValueTry: "100.00",
    ...partial,
  };
}

function renderDetail(holding: HoldingRecord, usdTryRate: string, isPrivate = false): string {
  return renderToStaticMarkup(
    createElement(
      PrivacyProvider,
      { defaultPrivate: isPrivate },
      createElement(HoldingDetailSheet, {
        holding,
        usdTryRate,
        onClose: () => {},
      }),
    ),
  );
}

function extractTestIdInner(html: string, testId: string): string {
  const match = html.match(new RegExp(`data-testid="${testId}"[^>]*>(.*?)</p>`));
  return match?.[1] ?? "";
}

describe("UX-FIYAT-01: Varlık detayında güncel piyasa birim fiyatı", () => {
  const aft = makeHolding({
    id: "h-aft",
    symbol: "AFT",
    name: "Ak Portföy Yeni Teknolojiler Fonu",
    assetClass: "FUND",
    currency: "TRY",
    quantity: "500",
    marketValueTry: "397.21",
    costTry: "395.00",
    unitPrice: "0.79",
  });

  const voo = makeHolding({
    id: "h-voo",
    symbol: "VOO",
    name: "Vanguard S&P 500 ETF",
    assetClass: "US_EQUITY",
    currency: "USD",
    quantity: "12",
    marketValueTry: "237600.00",
    costTry: "210000.00",
    unitPrice: "540",
  });

  const arb = makeHolding({
    id: "h-arb",
    symbol: "ARBUSDT",
    name: "Arbitrum",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "12.5",
    marketValueTry: "200.00",
    costTry: "180.00",
    unitPrice: "0.4521",
  });

  it("AFT açık pozisyonunda son işlem fiyatı (0,79) yerine piyasa birim fiyatını (0,79442 TL) gösterir", () => {
    const html = renderDetail(aft, "40.00");
    const lastPrice = extractTestIdInner(html, "detail-last-price");
    expect(lastPrice).toContain("0,79442 TL");
    expect(lastPrice).not.toContain("0,79 TL");
    expect(lastPrice).not.toContain("0,7900");
  });

  it("VOO (USD) varlıkta TL birim fiyat ve altında güncel kurla ≈ USD birim fiyat gösterir", () => {
    const html = renderDetail(voo, "36");
    const lastPriceTry = extractTestIdInner(html, "detail-last-price");
    const lastPriceUsd = extractTestIdInner(html, "detail-last-price-usd");

    expect(lastPriceTry).toContain("19.800,00 TL");
    expect(lastPriceTry).not.toContain("540");
    expect(lastPriceTry).not.toContain("$");

    expect(lastPriceUsd).toContain("≈");
    expect(lastPriceUsd).toContain("550,00 USD");
    expect(lastPriceUsd).not.toContain("540");
  });

  it("ARB (USD) varlıkta 16,00 TL ve güncel kurla ≈ 0,4000 USD gösterir; işlem fiyatını (0,4521) basmaz", () => {
    const html = renderDetail(arb, "40");
    const lastPriceTry = extractTestIdInner(html, "detail-last-price");
    const lastPriceUsd = extractTestIdInner(html, "detail-last-price-usd");

    expect(lastPriceTry).toContain("16,00 TL");
    expect(lastPriceTry).not.toContain("0,4521");
    expect(lastPriceUsd).toContain("≈");
    expect(lastPriceUsd).toContain("0,4000 USD");
    expect(lastPriceUsd).not.toContain("0,4521");
  });

  it("kur yoksa (usdTryRate boş veya 0) TL satırı görünür, detail-last-price-usd gizlenir", () => {
    for (const emptyRate of ["", "0"]) {
      const html = renderDetail(voo, emptyRate);
      expect(extractTestIdInner(html, "detail-last-price")).toContain("19.800,00 TL");
      expect(html).not.toContain('data-testid="detail-last-price-usd"');
    }
  });

  it("kapalı pozisyonda (adet <= 0) detail-last-price ve detail-last-price-usd gösterilmez", () => {
    const closed = makeHolding({
      id: "h-closed",
      symbol: "THYAO.IS",
      assetClass: "BIST",
      currency: "TRY",
      quantity: "0",
      marketValueTry: "0.00",
      costTry: "0.00",
      unitPrice: "0",
    });
    const html = renderDetail(closed, "40.00");
    expect(html).not.toContain('data-testid="detail-last-price"');
    expect(html).not.toContain('data-testid="detail-last-price-usd"');
    expect(html).not.toContain("0,0000 ₺");
    expect(html).not.toContain("0,0000 TL");
  });

  it("gizlilik modunda AFT ve VOO birim fiyatları ile toplam tutarları maskeler", () => {
    const aftPrivate = renderDetail(aft, "36", true);
    expect(aftPrivate).toContain(PRIVACY_MASK);
    expect(aftPrivate).not.toContain("0,79442");
    expect(aftPrivate).not.toContain("397,21");

    const vooPrivate = renderDetail(voo, "36", true);
    expect(vooPrivate).toContain(PRIVACY_MASK);
    expect(vooPrivate).not.toContain("19.800,00");
    expect(vooPrivate).not.toContain("550");
  });
});
