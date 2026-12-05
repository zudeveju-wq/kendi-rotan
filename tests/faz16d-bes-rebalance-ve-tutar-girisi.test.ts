import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { BesBasketCard } from "@/components/portfolio/BesBasketCard";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK } from "@/core/finance";
import {
  buildBesContributionBuys,
  calculateBesRebalance,
  calculateMonthlyBesContribution,
  calculateShareQuantityFromTryAmount,
  summarizeBesWeights,
} from "@/core/finance/besAllocationBasket";

const FUNDS_50_30_20 = [
  { symbol: "AAA", name: "Fon A", weightPercent: "50", unitPrice: "3" },
  { symbol: "BBB", name: "Fon B", weightPercent: "30", unitPrice: "6" },
  { symbol: "CCC", name: "Fon C", weightPercent: "20", unitPrice: "7" },
] as const;

function sumAmounts(amounts: ReadonlyArray<string>): string {
  return amounts.reduce((total, amount) => total.plus(amount), new Decimal(0)).toFixed(2);
}

describe("Faz 16D — BES rebalance ve tutar girişi", () => {
  it("%100 dağılım doğrulamasını Poka-Yoke ile reddeder", () => {
    expect(summarizeBesWeights(["40", "60"]).isHundred).toBe(true);
    expect(summarizeBesWeights(["33.33", "33.33", "33.34"]).totalPercent).toBe("100.00");
    expect(summarizeBesWeights(["60", "30"]).isHundred).toBe(false);

    expect(() =>
      calculateMonthlyBesContribution({
        contributionDate: "2026-12-01",
        katkiTL: "1000.00",
        funds: [
          { symbol: "AAA", weightPercent: "60", unitPrice: "1.25" },
          { symbol: "BBB", weightPercent: "30", unitPrice: "2" },
        ],
      }),
    ).toThrow(/%100/);

    expect(() =>
      calculateMonthlyBesContribution({
        contributionDate: "2026-12-01",
        katkiTL: "100",
        funds: [
          { symbol: "aaa", weightPercent: "50", unitPrice: "1" },
          { symbol: "AAA", weightPercent: "50", unitPrice: "1" },
        ],
      }),
    ).toThrow(/tekrar/);

    expect(() => calculateShareQuantityFromTryAmount(100, "3")).toThrow(/metin/);
  });

  it("aylık katkıyı kuruş mutabakatıyla böler ve %30 devlet katkısı üretir", () => {
    const plan = calculateMonthlyBesContribution({
      contributionDate: "2026-12-01",
      katkiTL: "100.03",
      includeStateContribution: true,
      stateContribution: { symbol: "agk", name: "Devlet Katkısı", unitPrice: "2", priceDate: "2026-12-01" },
      funds: FUNDS_50_30_20,
    });

    expect(plan.lines.map((line) => line.amountTry)).toEqual(["50.02", "30.01", "20.00"]);
    expect(sumAmounts(plan.lines.map((line) => line.amountTry))).toBe("100.03");
    expect(plan.participantTotalTry).toBe(plan.katkiTL);
    expect(plan.lines.map((line) => line.shareQuantity)).toEqual(["16.673333", "5.001667", "2.857143"]);
    expect(plan.stateMatchRate).toBe("0.30");
    expect(plan.stateContributionLine?.symbol).toBe("AGK");
    expect(plan.stateContributionLine?.amountTry).toBe("30.01");
    expect(plan.stateContributionLine?.shareQuantity).toBe("15.005000");
    expect(plan.stateContributionLine?.isStateContribution).toBe(true);

    const awkward = calculateMonthlyBesContribution({
      contributionDate: "2026-12-01",
      katkiTL: "10.00",
      funds: [
        { symbol: "P1", weightPercent: "33.33", unitPrice: "3" },
        { symbol: "P2", weightPercent: "33.33", unitPrice: "4" },
        { symbol: "P3", weightPercent: "33.34", unitPrice: "5" },
      ],
    });
    expect(awkward.lines.map((line) => line.amountTry)).toEqual(["3.33", "3.33", "3.34"]);
    expect(sumAmounts(awkward.lines.map((line) => line.amountTry))).toBe("10.00");

    const buys = buildBesContributionBuys(plan);
    expect(buys).toHaveLength(4);
    expect(buys[3].note).toBe("BES devlet katkısı");
    expect(buys.every((trade) => trade.side === "buy" && trade.subType === "EMEKLILIK")).toBe(true);
    expect(sumAmounts(buys.filter((trade) => !trade.isStateContribution).map((trade) => trade.amountTry))).toBe(
      "100.03",
    );
  });

  it("rebalance sonrası eski fonları kapatır ve yeni fonları kuruş mutabakatıyla açar", () => {
    const plan = calculateBesRebalance({
      tradeDate: "2026-12-05",
      toplamMevcutBirikimTL: "1000.01",
      existingPositions: [
        { id: "old-1", symbol: "OLD1", name: "Eski Fon", quantity: "10.5" },
        { id: "old-2", symbol: "old2", quantity: "3" },
      ],
      funds: [
        { symbol: "NEW1", weightPercent: "60", unitPrice: "2.5" },
        { symbol: "NEW2", weightPercent: "40", unitPrice: "4" },
      ],
    });

    expect(plan.closes.map((leg) => leg.symbol)).toEqual(["OLD1", "OLD2"]);
    expect(plan.closes.every((leg) => leg.remainingQuantity === "0.000000")).toBe(true);
    expect(plan.closes[0].closeQuantity).toBe(plan.closes[0].previousQuantity);
    expect(plan.closes[0].previousQuantity).toBe("10.500000");
    expect(plan.updates).toHaveLength(0);
    expect(plan.opens.map((line) => line.symbol)).toEqual(["NEW1", "NEW2"]);
    expect(plan.opens.map((line) => line.amountTry)).toEqual(["600.01", "400.00"]);
    expect(plan.opens.map((line) => line.shareQuantity)).toEqual(["240.004000", "100.000000"]);
    expect(sumAmounts(plan.targets.map((line) => line.amountTry))).toBe("1000.01");
    expect(plan.allocatedTotalTry).toBe(plan.toplamMevcutBirikimTL);

    const kept = calculateBesRebalance({
      tradeDate: "2026-12-05",
      toplamMevcutBirikimTL: "200.00",
      existingPositions: [{ id: "keep-1", symbol: "KEEP", quantity: "8" }],
      funds: [
        { symbol: "KEEP", weightPercent: "25", unitPrice: "2" },
        { symbol: "NEW", weightPercent: "75", unitPrice: "5" },
      ],
    });
    expect(kept.closes).toHaveLength(0);
    expect(kept.updates[0].id).toBe("keep-1");
    expect(kept.updates[0].shareQuantity).toBe("25.000000");
    expect(kept.opens[0].symbol).toBe("NEW");
    expect(sumAmounts([...kept.updates, ...kept.opens].map((line) => line.amountTry))).toBe("200.00");
  });

  it("Tutar (TL) ile adedi 6 ondalık hesaplar ve işlem formunda modu sunar", () => {
    expect(calculateShareQuantityFromTryAmount("100", "3")).toBe("33.333333");
    expect(calculateShareQuantityFromTryAmount("10", "6")).toBe("1.666667");
    expect(calculateShareQuantityFromTryAmount("10", "1.23456789")).toBe("8.099999");
    expect(() => calculateShareQuantityFromTryAmount("0", "1")).toThrow();
    expect(() => calculateShareQuantityFromTryAmount("-5", "1")).toThrow();

    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(TradeEntrySheet, {
          holdings: [],
          usdTryRate: "36.00",
          onClose: () => {},
          onSubmitTrade: () => {},
        }),
      ),
    );
    expect(html).toContain("Adet ile");
    expect(html).toContain("Tutar (TL) ile");
    expect(html).toContain("trade-entry-qty");
    expect(html).toContain("trade-entry-mode-amount");
    expect(html).toContain("trade-entry-price");
  });

  it("BES kartı yüzde göstergesini, önizlemeyi ve gizlilik maskesini basar", () => {
    const funds = [
      { symbol: "AAA", weightPercent: "50", unitPrice: "3" },
      { symbol: "BBB", weightPercent: "30", unitPrice: "6" },
      { symbol: "CCC", weightPercent: "20", unitPrice: "7" },
    ];
    const openHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BesBasketCard, {
          initialFunds: funds,
          initialKatkiTL: "100.03",
          initialIncludeState: false,
          initialDate: "2026-12-01",
        }),
      ),
    );
    expect(openHtml).toContain("BES Fon Dağılımı");
    expect(openHtml).toContain("Aylık Katkı Ekle");
    expect(openHtml).toContain("Fon Dağılımını Güncelle (Rebalance)");
    expect(openHtml).toContain('data-testid="bes-weight-total"');
    expect(openHtml).toContain('data-balanced="true"');
    expect(openHtml).toContain("50,02 TL");
    expect(openHtml).toContain("16.673333");
    expect(openHtml).toContain("bes-apply-contribution");
    expect(openHtml).toContain("kr-tabular");

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(BesBasketCard, {
          initialFunds: funds,
          initialKatkiTL: "100.03",
          initialIncludeState: false,
          initialDate: "2026-12-01",
        }),
      ),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).toContain('data-privacy-masked="true"');
    expect(privateHtml).not.toContain("50,02 TL");
    expect(privateHtml).not.toContain("16.673333");
  });
});
