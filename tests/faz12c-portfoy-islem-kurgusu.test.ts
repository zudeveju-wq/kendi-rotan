import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";
import { applyPortfolioTrade, deleteTradeFromHolding } from "@/components/dashboard/recordTrade";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { PRIVACY_MASK, replayHoldingTrades } from "@/core/finance";
import { lookupHistoricalUsdTryRate, parseTcmbUsdTryXml } from "@/core/market/historicalFxService";

describe("Faz 12C — İşlem Tabanlı Portföy, WAC & Gerçekleşen Kâr/Zarar", () => {
  it("kademeli alımda WAC ve tarihsel USD maliyet mühürlemesini doğru hesaplar", () => {
    const replay = replayHoldingTrades("h-thyao", [
      {
        id: "tr-1",
        side: "buy",
        tradeDate: "2025-02-01",
        quantity: "100",
        unitPrice: "200",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "35.000000",
      },
      {
        id: "tr-2",
        side: "buy",
        tradeDate: "2025-05-01",
        quantity: "100",
        unitPrice: "300",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "40.000000",
      },
    ]);

    expect(replay.openQuantity).toBe("200.00000000");
    expect(replay.openCostTry).toBe("50000.00");
    expect(replay.averageCostTry).toBe("250.0000");
    // 20000 / 35 = 571.42857143, 30000 / 40 = 750.0000 => toplam 1321.4286
    expect(replay.openCostUsdHistorical).toBe("1321.4286");
    expect(replay.totalRealizedPnlTry).toBe("0.00");
    expect(replay.isClosed).toBe(false);
  });

  it("parçalı ve tam satımda WAC serbest bırakır ve Gerçekleşen Kâr/Zarar hesaplar", () => {
    const partial = replayHoldingTrades("h-thyao", [
      {
        id: "tr-1",
        side: "buy",
        tradeDate: "2025-02-01",
        quantity: "100",
        unitPrice: "200",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "35.000000",
      },
      {
        id: "tr-2",
        side: "buy",
        tradeDate: "2025-05-01",
        quantity: "100",
        unitPrice: "300",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "40.000000",
      },
      {
        id: "tr-3",
        side: "sell",
        tradeDate: "2025-08-01",
        quantity: "80",
        unitPrice: "350",
        feeAmount: "100",
        currency: "TRY",
        fxAtTradeDate: "42.000000",
      },
    ]);

    // Net satis hasilati: 80 * 350 - 100 = 27900; serbest birakilan WAC: 80 * 250 = 20000 => +7900 TL
    expect(partial.openQuantity).toBe("120.00000000");
    expect(partial.openCostTry).toBe("30000.00");
    expect(partial.averageCostTry).toBe("250.0000");
    expect(partial.totalRealizedPnlTry).toBe("7900.00");
    expect(partial.isClosed).toBe(false);

    const closed = replayHoldingTrades("h-thyao", [
      ...partial.trades,
      {
        id: "tr-4",
        side: "sell",
        tradeDate: "2025-09-01",
        quantity: "120",
        unitPrice: "240",
        feeAmount: "0",
        currency: "TRY",
        fxAtTradeDate: "42.000000",
      },
    ]);

    // 2. satis: 120 * 240 = 28800 - 30000 = -1200 => toplam: 7900 - 1200 = 6700 TL
    expect(closed.isClosed).toBe(true);
    expect(closed.openQuantity).toBe("0.00000000");
    expect(closed.openCostTry).toBe("0.00");
    expect(closed.totalRealizedPnlTry).toBe("6700.00");
  });

  it("açık pozisyondan fazla satışı reddeder (Poka-Yoke)", () => {
    expect(() =>
      replayHoldingTrades("h-voo", [
        {
          id: "tr-1",
          side: "buy",
          tradeDate: "2025-01-10",
          quantity: "5",
          unitPrice: "500",
          feeAmount: "0",
          currency: "USD",
          fxAtTradeDate: "35.500000",
        },
        {
          id: "tr-2",
          side: "sell",
          tradeDate: "2025-02-10",
          quantity: "6",
          unitPrice: "520",
          feeAmount: "0",
          currency: "USD",
          fxAtTradeDate: "36.000000",
        },
      ]),
    ).toThrow(/acik pozisyonu asamaz/i);
  });

  it("store işlem akışı eski varlığa kademeli alım ekler, satım siler ve kasadan geri yükler", () => {
    const base = {
      ...createDefaultState(),
      holdings: [
        { id: "h-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST" as const, currency: "TRY" as const, quantity: "1000", marketValueTry: "320000", costTry: "250000" },
      ],
    };
    // Mevcut THYAO.IS (1000 adet, 250000 TL maliyet) uzerine kademeli 500 adet @ 350 TL alim
    const step1 = applyPortfolioTrade(
      base,
      {
        symbol: "THYAO",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        side: "buy",
        tradeDate: "2026-03-10",
        quantity: "500",
        unitPrice: "350",
        feeAmount: "0",
        fxAtTradeDate: "38.000000",
      },
      { tradeId: "tr-add-1", holdingId: "h-new-ignored" },
    );

    expect(step1.holding.id).toBe("h-2");
    expect(step1.holding.quantity).toBe("1500.00000000");
    expect(step1.holding.costTry).toBe("425000.00");
    expect(step1.holding.trades?.length).toBe(2);

    // Portfoyde olmayan varlik icin satim reddedilir
    expect(() =>
      applyPortfolioTrade(
        step1.state,
        {
          symbol: "ASELS.IS",
          name: "Aselsan",
          assetClass: "BIST",
          currency: "TRY",
          side: "sell",
          tradeDate: "2026-03-15",
          quantity: "10",
          unitPrice: "100",
          fxAtTradeDate: "38.000000",
        },
        { tradeId: "tr-bad", holdingId: "h-bad" },
      ),
    ).toThrow(/bulunmayan bir varlık/i);

    // Kasa restore islem gecmisini korur
    const restored = restoreStoredRecords(base, step1.state);
    const restoredThy = restored.holdings.find((item) => item.id === "h-2");
    expect(restoredThy?.trades?.length).toBe(2);
    expect(restoredThy?.costTry).toBe("425000.00");

    // Tekil islem silinince onceki maliyete doner
    const afterDelete = deleteTradeFromHolding(step1.state, "h-2", "tr-add-1");
    expect(afterDelete.holding?.quantity).toBe("1000.00000000");
    expect(afterDelete.holding?.costTry).toBe("250000.00");
  });
});

describe("Faz 12C — Tarihsel USD/TRY Kur Servisi", () => {
  it("TCMB arşiv XML yanıtından USD ForexSelling kurunu okur", () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <Tarih_Date Date="05/02/2025">
        <Currency Kod="USD" CurrencyCode="USD">
          <ForexBuying>35.8120</ForexBuying>
          <ForexSelling>35.8765</ForexSelling>
        </Currency>
      </Tarih_Date>`;
    expect(parseTcmbUsdTryXml(sampleXml)).toBe("35.876500");
    expect(parseTcmbUsdTryXml("<empty/>")).toBeNull();
  });

  it("DB yoksa TCMB arşivinden tarihsel kuru çeker ve geçersiz tarihi reddeder", async () => {
    const sampleXml = `<Tarih_Date><Currency CurrencyCode="USD"><ForexSelling>34.2500</ForexSelling></Currency></Tarih_Date>`;
    const mockFetch: typeof fetch = async () =>
      new Response(sampleXml, { status: 200, headers: { "Content-Type": "application/xml" } });

    const res = await lookupHistoricalUsdTryRate("2024-10-15", {
      executor: null,
      fetchImpl: mockFetch,
      todayIso: "2026-12-05",
    });
    expect(res.found).toBe(true);
    expect(res.usdTry).toBe("34.250000");
    expect(res.source).toBe("tcmb_historical");

    await expect(lookupHistoricalUsdTryRate("2025-99-99", { executor: null })).rejects.toThrow();
  });
});

describe("Faz 12C — Temiz Portföy Ekranı, İşlem & Detay UI", () => {
  it("PortfolioManagerCard manuel Güncel Değer kutusunu kaldırır, + İşlem Ekle ve detay tetikleyicisi sunar", () => {
    const state = {
      ...createDefaultState(),
      holdings: [
        { id: "h-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST" as const, currency: "TRY" as const, quantity: "1000", marketValueTry: "320000", costTry: "250000" },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: state.holdings,
          usdTryRate: state.usdTryRate,
          onRecordTrade: () => {},
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    expect(html).toContain("open-trade-entry-button");
    expect(html).toContain("+ İşlem Ekle");
    expect(html).toContain("category-group-toggle-");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Güncel Değer (TL)");
  });

  it("TradeEntrySheet manuel Güncel Değer kutusu içermez; Alım/Satım ve tarihsel kur alanları sunar", () => {
    const state = createDefaultState();
    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(TradeEntrySheet, {
          holdings: state.holdings,
          usdTryRate: state.usdTryRate,
          onClose: () => {},
          onSubmitTrade: () => {},
        }),
      ),
    );

    expect(html).toContain("trade-entry-sheet");
    expect(html).toContain("trade-side-buy");
    expect(html).toContain("trade-side-sell");
    expect(html).toContain("trade-entry-date");
    expect(html).toContain("trade-entry-fx");
    expect(html).not.toContain("Güncel Değer (TL)");
  });

  it("HoldingDetailSheet WAC, Gerçekleşen K/Z ve işlem geçmişini gösterir ve Gizlilik Modunda maskeler", () => {
    const holding = {
      id: "h-det",
      symbol: "THYAO.IS",
      name: "Türk Hava Yolları",
      assetClass: "BIST" as const,
      currency: "TRY" as const,
      quantity: "120.00000000",
      marketValueTry: "42000.00",
      costTry: "30000.00",
      costUsdHistorical: "792.8571",
      averageCostTry: "250.0000",
      averageCostUsdHistorical: "6.6071",
      realizedPnlTry: "7900.00",
      realizedPnlUsd: "188.0952",
      trades: [
        {
          id: "tr-1",
          side: "buy" as const,
          tradeDate: "2025-02-01",
          quantity: "200.00000000",
          unitPrice: "250.00000000",
          feeAmount: "0.00000000",
          currency: "TRY" as const,
          fxAtTradeDate: "35.000000",
          costTry: "50000.00",
          costUsdHistorical: "1428.5714",
        },
        {
          id: "tr-2",
          side: "sell" as const,
          tradeDate: "2025-08-01",
          quantity: "80.00000000",
          unitPrice: "350.00000000",
          feeAmount: "100.00000000",
          currency: "TRY" as const,
          fxAtTradeDate: "42.000000",
          costTry: "20000.00",
          costUsdHistorical: "571.4286",
          proceedsTry: "27900.00",
          realizedPnlTry: "7900.00",
          realizedPnlUsd: "188.0952",
        },
      ],
    };

    const openHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(HoldingDetailSheet, {
          holding,
          usdTryRate: "42.00",
          onClose: () => {},
          onAddTrade: () => {},
          onEditHolding: () => {},
          onDeleteHolding: () => {},
          onDeleteTrade: () => {},
        }),
      ),
    );
    expect(openHtml).toContain("holding-detail-sheet");
    expect(openHtml).toContain("detail-wac-try");
    expect(openHtml).toContain("detail-realized-pnl");
    expect(openHtml).toContain("detail-trade-list");
    expect(openHtml).toContain("7.900,00 TL");

    const privateHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(HoldingDetailSheet, {
          holding,
          usdTryRate: "42.00",
          onClose: () => {},
          onAddTrade: () => {},
          onEditHolding: () => {},
          onDeleteHolding: () => {},
        }),
      ),
    );
    expect(privateHtml).toContain(PRIVACY_MASK);
    expect(privateHtml).not.toContain("7.900,00");
    expect(privateHtml).not.toContain("42.000,00");
  });
});
