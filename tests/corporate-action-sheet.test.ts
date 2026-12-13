import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { CorporateActionSheet } from "@/components/portfolio/CorporateActionSheet";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { HoldingDetailMenu } from "@/components/portfolio/HoldingDetailMenu";
import {
  isCorporateActionEligibleAssetClass,
  previewCorporateAction,
  replayHoldingTrades,
} from "@/core/finance";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";

function wrap(node: React.ReactElement, defaultPrivate = false) {
  return renderToStaticMarkup(
    React.createElement(PrivacyProvider, { defaultPrivate }, node),
  );
}

function makeHolding(assetClass: HoldingRecord["assetClass"], subType?: HoldingRecord["subType"]): HoldingRecord {
  const replay = replayHoldingTrades("h-test", [
    {
      id: "tr-1",
      side: "buy",
      tradeDate: "2026-01-10",
      quantity: "100",
      unitPrice: "50",
      feeAmount: "0",
      currency: assetClass === "US_EQUITY" ? "USD" : "TRY",
      fxAtTradeDate: "35.00",
    },
  ]);
  return {
    id: "h-test",
    symbol: assetClass === "US_EQUITY" ? "AAPL" : "THYAO.IS",
    name: assetClass === "US_EQUITY" ? "Apple" : "THY",
    assetClass,
    ...(subType ? { subType } : {}),
    currency: assetClass === "US_EQUITY" ? "USD" : "TRY",
    quantity: replay.openQuantity,
    costTry: replay.openCostTry,
    costUsdHistorical: replay.openCostUsdHistorical,
    averageCostTry: replay.averageCostTry,
    averageCostUsdHistorical: replay.averageCostUsdHistorical,
    marketValueTry: "5500.00",
    unitPrice: "55.00",
    fxAtTradeDate: "35.00",
    trades: replay.trades,
  };
}

describe("CorporateActionSheet ve HoldingDetailMenu arayüz testleri", () => {
  it("CorporateActionSheet 3 sekmeyi, hızlı çipleri ve canlı Önce -> Sonra önizlemesini çizer", () => {
    const holding = makeHolding("BIST");
    const html = wrap(
      React.createElement(CorporateActionSheet, {
        holding,
        usdTryRate: "35.00",
        onClose: () => {},
        onApply: () => {},
      }),
    );

    expect(html).toContain('data-testid="corporate-action-sheet"');
    expect(html).toContain("Bedelsiz (%)");
    expect(html).toContain("Bölünme");
    expect(html).toContain("Bedelli (%)");
    expect(html).toContain("%50");
    expect(html).toContain("%100");
    expect(html).toContain("%200");
    expect(html).toContain("%300");
    expect(html).toContain('data-testid="ca-preview-card"');
    expect(html).toContain("100");
    expect(html).toContain("200");
    expect(html).toContain("Toplam maliyetiniz değişmez.");
  });

  it("gizlilik modu açıkken önizleme değerlerini maskeler", () => {
    const holding = makeHolding("BIST");
    const html = wrap(
      React.createElement(CorporateActionSheet, {
        holding,
        usdTryRate: "35.00",
        onClose: () => {},
        onApply: () => {},
      }),
      true,
    );
    expect(html).toContain("****");
  });

  it("HoldingDetailMenu yalnızca uygun varlık sınıflarında aksiyon gösterir", () => {
    const bist = makeHolding("BIST");
    const us = makeHolding("US_EQUITY");
    const cash = makeHolding("TL_CASH", "VADESIZ_MEVDUAT");
    const bes = makeHolding("FUND", "EMEKLILIK");

    expect(isCorporateActionEligibleAssetClass(bist.assetClass, bist.subType)).toBe(true);
    expect(isCorporateActionEligibleAssetClass(us.assetClass, us.subType)).toBe(true);
    expect(isCorporateActionEligibleAssetClass(cash.assetClass, cash.subType)).toBe(false);
    expect(isCorporateActionEligibleAssetClass(bes.assetClass, bes.subType)).toBe(false);

    // HoldingDetailMenu kapalıyken tetikleyici butonu render eder; uygun/uygunsuz prop'lar HoldingDetailSheet'te kapılanır
    const menuHtml = wrap(
      React.createElement(HoldingDetailMenu, {
        hasTrades: true,
        portfolios: [],
        currentPortfolioId: "",
        onCorporateAction: () => {},
        onCloseSheet: () => {},
      }),
    );
    expect(menuHtml).toContain('data-testid="holding-detail-more-btn"');
  });

  it("HoldingDetailSheet uygulanan kurumsal işlemler listesini ve çift uygulama uyarısını doğrular", () => {
    const holding = makeHolding("BIST");
    const withAction: HoldingRecord = {
      ...holding,
      corporateActions: [
        {
          id: "ca-1",
          kind: "bonus",
          effectiveDate: "2026-12-13",
          ratioNumerator: "200",
          ratioDenominator: "100",
          ratePct: "100",
          preQuantity: "100.00000000",
          postQuantity: "200.00000000",
          appliedAt: "2026-12-13T08:00:00.000Z",
        },
      ],
    };

    const html = wrap(
      React.createElement(HoldingDetailSheet, {
        holding: withAction,
        usdTryRate: "35.00",
        onClose: () => {},
        onCorporateAction: () => {},
      }),
    );
    expect(html).toContain('data-testid="detail-corporate-actions"');
    expect(html).toContain("13.12.2026");
    expect(html).toContain("%100 Bedelsiz");
    expect(html).toContain("100 → 200");

    const dupPreview = previewCorporateAction(withAction, {
      kind: "bonus",
      effectiveDate: "2026-12-13",
      ratePct: "100",
    });
    expect(dupPreview.isDuplicateWarning).toBe(true);
  });
});
