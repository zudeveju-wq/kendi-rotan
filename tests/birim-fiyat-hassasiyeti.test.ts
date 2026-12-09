// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import {
  bulkDraftToCommitInput,
  commitBulkAssetsToState,
  importedTxToCommitInput,
} from "@/components/dashboard/bulkAssetCommit";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { applyPortfolioTrade, updateTradeInHolding } from "@/components/dashboard/recordTrade";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { BulkDraftListSection } from "@/components/entry/BulkDraftListSection";
import { BulkPasteSection } from "@/components/entry/BulkPasteSection";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { HoldingTradeHistorySection } from "@/components/portfolio/HoldingTradeHistorySection";
import { PortfolioCategoryGroup } from "@/components/portfolio/PortfolioCategoryGroup";
import { TradeRowEditPanel } from "@/components/portfolio/TradeRowEditPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  PRIVACY_MASK,
  createBulkAssetDraft,
  formatMoney,
  formatUnitPrice,
  groupPortfolioHoldings,
  importTransactionsFromCsv,
  parseBulkAssetPaste,
  type CustomPortfolio,
} from "@/core/finance";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PORTFOLIOS: CustomPortfolio[] = [
  { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
];

const mounted: Root[] = [];
afterEach(() => {
  while (mounted.length > 0) {
    const root = mounted.pop();
    act(() => {
      root?.unmount();
    });
  }
  document.body.innerHTML = "";
});

describe("Birim Fiyat ve Maliyet (WAC) Hassasiyeti — Çekirdek & Depolama", () => {
  it("formatUnitPrice 4-8 ondalıklı birim fiyatları yuvarlamadan gösterir, toplam tutar formatMoney 2 ondalıkta kalır", () => {
    expect(formatUnitPrice("0.9985", "USD")).toBe("0,9985 USD");
    expect(formatUnitPrice("0.99850000", "TRY")).toBe("0,9985 TL");
    expect(formatUnitPrice("0.08660000", "USD")).toBe("0,0866 USD");
    expect(formatUnitPrice("0.10981000", "USD")).toBe("0,10981 USD");
    expect(formatUnitPrice("0.00001234", "USD")).toBe("0,00001234 USD");
    expect(formatUnitPrice("1.0985", "USD")).toBe("1,0985 USD");
    expect(formatUnitPrice("145.50", "USD")).toBe("145,50 USD");
    expect(formatUnitPrice("0.9985", "USD", true)).toBe(PRIVACY_MASK);

    // Toplam tutarlar 2 ondalık kalmalı
    expect(formatMoney("1250.40", "TRY", false)).toBe("1.250,40 TL");
  });

  it("tekli işlem, toplu ekleme ve CSV aktarımında 0,9985 / 0,0866 / 0,10981 değerlerini yuvarlamadan saklar", () => {
    const emptyState = {
      ...createDefaultState(),
      holdings: [],
      portfolios: PORTFOLIOS,
      usdTryRate: "40.00",
    };

    // 1) Tekli işlem ekleme (applyPortfolioTrade)
    const single = applyPortfolioTrade(
      emptyState,
      {
        symbol: "ARB",
        name: "Arbitrum",
        assetClass: "CRYPTO",
        currency: "USD",
        side: "buy",
        tradeDate: "2026-03-01",
        quantity: "100",
        unitPrice: "0.9985",
        feeAmount: "0",
        fxAtTradeDate: "40.00",
        portfolioId: DEFAULT_PORTFOLIO_ID,
      },
      { tradeId: "tr-1", holdingId: "h-arb-1" },
    );
    expect(single.holding.unitPrice).toBe("0.99850000");
    expect(single.holding.trades?.[0]?.unitPrice).toBe("0.99850000");
    expect(single.holding.averageCostUsdHistorical).toBe("0.9985");
    expect(single.holding.costTry).toBe("3994.00");

    // İşlem düzenlemede de hassasiyet korunmalı
    const edited = updateTradeInHolding(single.state, single.holding.id, "tr-1", {
      unitPrice: "0.10981",
    });
    expect(edited.holding.unitPrice).toBe("0.10981000");
    expect(edited.holding.averageCostUsdHistorical).toBe("0.10981");

    // 2) Toplu seri taslak ekleme (createBulkAssetDraft -> commitBulkAssetsToState)
    const draft = createBulkAssetDraft(
      { symbol: "MINA", quantity: "500", unitPrice: "0,08660000", currency: "USD" },
      { id: "d1", portfolios: PORTFOLIOS, defaultTradeDate: "2026-03-05" },
    );
    expect(draft.unitPrice).toBe("0.08660000");
    const bulkCommitted = commitBulkAssetsToState(
      emptyState,
      [bulkDraftToCommitInput(draft)],
      (p, i) => `${p}-b-${i}`,
    );
    expect(bulkCommitted.createdHoldings[0]?.unitPrice).toBe("0.08660000");
    expect(bulkCommitted.createdHoldings[0]?.averageCostUsdHistorical).toBe("0.0866");

    // 3) CSV aktarımı
    const csv = [
      "Tarih;Sembol;Piyasa;İşlem Tipi;Adet;Birim Fiyat;Para Birimi;Kur",
      "2026-03-10;ENA;CRYPTO;ALIM;1000;0,10981000;USD;40,00",
      "2026-03-10;PEPE;CRYPTO;ALIM;1000000;0,00001234;USD;40,00",
    ].join("\n");
    const parsed = importTransactionsFromCsv(csv, { portfolios: PORTFOLIOS });
    const csvCommitted = commitBulkAssetsToState(
      emptyState,
      parsed.imported.map(importedTxToCommitInput),
      (p, i) => `${p}-c-${i}`,
    );
    const ena = csvCommitted.createdHoldings.find((h) => h.symbol === "ENA")!;
    const pepe = csvCommitted.createdHoldings.find((h) => h.symbol === "PEPE")!;
    expect(ena.unitPrice).toBe("0.10981000");
    expect(ena.averageCostUsdHistorical).toBe("0.10981");
    expect(pepe.unitPrice).toBe("0.00001234");
    expect(pepe.averageCostUsdHistorical).toBe("0.00001234");
  });
});

describe("Birim Fiyat Hassasiyeti — UI Gösterimi, Düzenleme Formları ve Gizlilik Modu", () => {
  const sampleHolding: HoldingRecord = {
    id: "h-arb-prec",
    symbol: "ARB",
    name: "Arbitrum",
    assetClass: "CRYPTO",
    currency: "USD",
    quantity: "100.00000000",
    marketValueTry: "99.85", // birim fiyat 0.9985 TL senaryosu
    costTry: "99.85",
    costUsdHistorical: "10.9810",
    averageCostTry: "0.9985",
    averageCostUsdHistorical: "0.10981",
    unitPrice: "0.99850000",
    tradeDate: "2026-03-01",
    fxAtTradeDate: "40.000000",
    portfolioId: DEFAULT_PORTFOLIO_ID,
    trades: [
      {
        id: "tr-arb-prec",
        side: "buy",
        tradeDate: "2026-03-01",
        quantity: "100.00000000",
        unitPrice: "0.99850000",
        feeAmount: "0.00000000",
        currency: "USD",
        fxAtTradeDate: "40.000000",
        costTry: "3994.00",
        costUsdHistorical: "99.8500",
      },
      {
        id: "tr-arb-prec-2",
        side: "buy",
        tradeDate: "2026-03-05",
        quantity: "200.00000000",
        unitPrice: "0.08660000",
        feeAmount: "0.00000000",
        currency: "USD",
        fxAtTradeDate: "40.000000",
        costTry: "692.80",
        costUsdHistorical: "17.3200",
      },
    ],
  };

  it("HoldingDetailSheet, HoldingTradeHistorySection ve PortfolioCategoryGroup 1,00 yerine 0,9985 / 0,0866 / 0,10981 gösterir ve gizlilik modunda maskeler", () => {
    const detailOpen = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(HoldingDetailSheet, {
          holding: sampleHolding,
          usdTryRate: "40.00",
          onClose: () => {},
        }),
      ),
    );
    expect(detailOpen).toContain("0,9985 TL");
    expect(detailOpen).toContain("0,10981 USD");
    expect(detailOpen).toContain("0,9985 USD");
    expect(detailOpen).toContain("0,0866 USD");
    expect(detailOpen).not.toContain("1,00 TL");
    expect(detailOpen).not.toContain("1,00 USD");

    const detailPrivate = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(HoldingDetailSheet, {
          holding: sampleHolding,
          usdTryRate: "40.00",
          onClose: () => {},
        }),
      ),
    );
    expect(detailPrivate).toContain(PRIVACY_MASK);
    expect(detailPrivate).not.toContain("0,9985");
    expect(detailPrivate).not.toContain("0,0866");
    expect(detailPrivate).not.toContain("0,10981");

    const historyOpen = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(HoldingTradeHistorySection, {
          trades: sampleHolding.trades!,
          formatQty: (raw) => raw,
        }),
      ),
    );
    expect(historyOpen).toContain("0,9985 USD");
    expect(historyOpen).toContain("0,0866 USD");

    const groups = groupPortfolioHoldings([sampleHolding], { sortBy: "value_desc" });
    const listOpen = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioCategoryGroup, {
          group: groups[0]!,
          isExpanded: true,
          onToggle: () => {},
          onSelectDetail: () => {},
          viewMode: "value",
        }),
      ),
    );
    expect(listOpen).toContain("0,9985 TL");
    expect(listOpen).not.toContain("1,00 TL");

    const listPrivate = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioCategoryGroup, {
          group: groups[0]!,
          isExpanded: true,
          onToggle: () => {},
          onSelectDetail: () => {},
          viewMode: "value",
        }),
      ),
    );
    expect(listPrivate).toContain(PRIVACY_MASK);
    expect(listPrivate).not.toContain("0,9985");
  });

  it("BulkDraftListSection ve BulkPasteSection 0,9985 ve 0,10981 birim fiyatlarını yuvarlamadan gösterir", () => {
    const draft = createBulkAssetDraft(
      { symbol: "ARB", quantity: "100", unitPrice: "0,9985", currency: "USD" },
      { id: "d-prec", portfolios: PORTFOLIOS, defaultTradeDate: "2026-03-01" },
    );
    const draftHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BulkDraftListSection, {
          drafts: [draft],
          portfolios: PORTFOLIOS,
          activePortfolioId: DEFAULT_PORTFOLIO_ID,
          isSubmitting: false,
          onSaveAllDrafts: () => {},
          onChangeDraftPortfolio: () => {},
          onRemoveDraft: () => {},
        }),
      ),
    );
    expect(draftHtml).toContain("0,9985 USD");
    expect(draftHtml).not.toContain("1,00 USD");

    const pasteParsed = parseBulkAssetPaste("ENA; 250; 0,10981", {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTradeDate: "2026-03-01",
    });
    const pasteHtml = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BulkPasteSection, {
          pasteText: "ENA; 250; 0,10981",
          onChangePasteText: () => {},
          pastePreview: pasteParsed,
          isSubmitting: false,
          onSaveAllPasted: () => {},
        }),
      ),
    );
    expect(pasteHtml).toContain("0,10981");
  });

  it("TradeRowEditPanel ve HoldingEditSheet açıldığında birim fiyat input'una 0.9985 ve 0.00000012 birebir dolar (1.00 veya 1.2e-7 olmaz)", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted.push(root);

    await act(async () => {
      root.render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(TradeRowEditPanel, {
            trade: {
              ...sampleHolding.trades![0]!,
              unitPrice: "0.99850000",
            },
            onCancel: () => {},
            onSave: () => {},
          }),
        ),
      );
    });
    const tradePriceInput = host.querySelector<HTMLInputElement>('[data-testid="trade-edit-price"]')!;
    expect(tradePriceInput.value).toBe("0.9985");

    // Çok küçük kripto fiyatı (0.00000012) bilimsel gösterime (1.2e-7) dönmemeli
    await act(async () => {
      root.render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(HoldingEditSheet, {
            holding: {
              ...sampleHolding,
              unitPrice: "0.00000012",
              trades: undefined,
            },
            usdTryRate: "40.00",
            onClose: () => {},
            onSave: () => {},
          }),
        ),
      );
    });
    const holdingPriceInput = document.body.querySelector<HTMLInputElement>(
      '[data-testid="holding-edit-price"]',
    )!;
    expect(holdingPriceInput.value).toBe("0.00000012");
  });
});
