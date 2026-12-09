// @vitest-environment happy-dom

import Decimal from "decimal.js";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  commitBulkAssetsToState,
  importedTxToCommitInput,
  type BulkHoldingCommitInput,
} from "@/components/dashboard/bulkAssetCommit";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { applyPortfolioTrade } from "@/components/dashboard/recordTrade";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  importTransactionsFromCsv,
  replayHoldingTrades,
  type CustomPortfolio,
} from "@/core/finance";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PORTFOLIOS: CustomPortfolio[] = [
  { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
  { id: "pf-kripto", name: "Kripto Sepetim" },
];

const mounted: Root[] = [];
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ found: false }), { status: 404 })),
  );
});
afterEach(() => {
  while (mounted.length > 0) {
    const root = mounted.pop();
    act(() => {
      root?.unmount();
    });
  }
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
}

async function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("CSV İşlem Birleştirme — Binance Spot Çok Satırlı ALIM/SATIM + Mevcut Varlığa Birleştirme", () => {
  it("aynı sembol ve portföydeki çoklu ALIM/SATIM satırlarını tek varlık altında kronolojik trades olarak birleştirir", () => {
    // Tarih ve Referans sırası bilerek karışık veriliyor; motor kronolojik dizmeli
    const binanceCsv = [
      "Tarih;Sembol;Piyasa;İşlem Tipi;Adet;Birim Fiyat;Komisyon;Para Birimi;Kur;Portföy;Referans",
      "2024-03-10;ARB;CRYPTO;SATIM;100;1,5000;0,15;USD;32,00;Kripto Sepetim;2024-03-10 15:00:00",
      "2024-01-15;ARB;CRYPTO;ALIM;200;0,9985;0,20;USD;30,00;Kripto Sepetim;2024-01-15 10:00:00",
      "2024-02-20;ARB;CRYPTO;ALIM;300;1,2000;0,36;USD;31,00;Kripto Sepetim;2024-02-20 12:30:00",
      "2024-03-10;ARB;CRYPTO;ALIM;50;1,4000;0,07;USD;32,00;Kripto Sepetim;2024-03-10 09:00:00",
      "2024-04-05;ETH;CRYPTO;ALIM;0,5;3200;1,60;USD;32,50;Kripto Sepetim;2024-04-05 08:00:00",
    ].join("\n");

    const parsed = importTransactionsFromCsv(binanceCsv, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTxDate: "2026-04-01",
    });

    expect(parsed.summary).toEqual({
      totalRows: 5,
      importedCount: 5,
      duplicateCount: 0,
      invalidCount: 0,
    });

    const baseState = {
      ...createDefaultState(),
      holdings: [],
      portfolios: PORTFOLIOS,
      usdTryRate: "36.00",
    };

    const committed = commitBulkAssetsToState(
      baseState,
      parsed.imported.map(importedTxToCommitInput),
      (prefix, idx) => `${prefix}-bin-${idx}`,
    );

    expect(committed.warnings).toHaveLength(0);
    // 4 ARB + 1 ETH satırı → yalnızca 2 benzersiz varlık kartı açılmalı
    expect(committed.createdHoldings).toHaveLength(2);
    expect(committed.state.holdings).toHaveLength(2);

    const arb = committed.state.holdings.find((h) => h.symbol === "ARB")!;
    expect(arb).toBeDefined();
    expect(arb.portfolioId).toBe("pf-kripto");
    expect(arb.trades).toHaveLength(4);

    // Kronolojik sıra: 2024-01-15 -> 2024-02-20 -> 2024-03-10 09:00 (ALIM) -> 2024-03-10 15:00 (SATIM)
    expect(arb.trades!.map((t) => `${t.tradeDate}|${t.side}|${t.externalId}`)).toEqual([
      "2024-01-15|buy|2024-01-15 10:00:00",
      "2024-02-20|buy|2024-02-20 12:30:00",
      "2024-03-10|buy|2024-03-10 09:00:00",
      "2024-03-10|sell|2024-03-10 15:00:00",
    ]);

    // Kalan adet: 200 + 300 + 50 - 100 = 450
    expect(arb.quantity).toBe("450.00000000");

    // Decimal.js ile bağımsız WAC doğrulaması:
    const buy1Usd = new Decimal("200").mul("0.9985").plus("0.20"); // 199.90
    const buy2Usd = new Decimal("300").mul("1.2000").plus("0.36"); // 360.36
    const buy3Usd = new Decimal("50").mul("1.4000").plus("0.07"); // 70.07
    const totalBuyUsd = buy1Usd.plus(buy2Usd).plus(buy3Usd); // 630.33
    const expectedWacUsd = totalBuyUsd.div("550"); // 1.14605454...
    const expectedOpenUsd = totalBuyUsd.minus(totalBuyUsd.mul("100").div("550"));

    expect(new Decimal(arb.costUsdHistorical!).minus(expectedOpenUsd).abs().lte("0.01")).toBe(true);
    expect(
      new Decimal(arb.averageCostUsdHistorical!).minus(expectedWacUsd).abs().lte("0.0001"),
    ).toBe(true);
    expect(new Decimal(arb.realizedPnlUsd!).gt(0)).toBe(true);

    // Kaydedilen trades dizisi replayHoldingTrades ile tutarlı tekrar oynatılabilir olmalı
    const replayed = replayHoldingTrades(arb.id, arb.trades!);
    expect(replayed.openQuantity).toBe(arb.quantity);
    expect(replayed.openCostTry).toBe(arb.costTry);
  });

  it("mevcut portföyde zaten ARB varken yeni CSV satırlarını yeni kart açmadan mevcut varlığa ekler ve mükerreri reddeder", () => {
    const emptyState = {
      ...createDefaultState(),
      holdings: [],
      portfolios: PORTFOLIOS,
      usdTryRate: "36.00",
    };

    // Mevcut portföyde daha önceden eklenmiş ARB varlığı
    const initial = applyPortfolioTrade(
      emptyState,
      {
        symbol: "ARB",
        name: "Arbitrum",
        assetClass: "CRYPTO",
        currency: "USD",
        side: "buy",
        tradeDate: "2024-01-01",
        quantity: "100",
        unitPrice: "0.9985",
        feeAmount: "0",
        fxAtTradeDate: "30.00",
        portfolioId: "pf-kripto",
      },
      { tradeId: "tr-existing-arb", holdingId: "h-existing-arb" },
    );

    const csv = [
      "Tarih;Sembol;Piyasa;İşlem Tipi;Adet;Birim Fiyat;Para Birimi;Kur;Portföy;Referans",
      "2024-02-01;ARBUSDT;CRYPTO;ALIM;200;1,2000;USD;31,00;Kripto Sepetim;ord-1",
      "2024-03-01;ARB;CRYPTO;SATIM;50;1,5000;USD;32,00;Kripto Sepetim;ord-2",
    ].join("\n");

    const parsed = importTransactionsFromCsv(csv, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: "pf-kripto",
    });

    const firstCommit = commitBulkAssetsToState(
      initial.state,
      parsed.imported.map(importedTxToCommitInput),
      (prefix, idx) => `${prefix}-merge-${idx}`,
    );

    expect(firstCommit.createdHoldings).toHaveLength(0);
    expect(firstCommit.updatedHoldings).toHaveLength(1);
    expect(firstCommit.state.holdings).toHaveLength(1);

    const mergedArb = firstCommit.state.holdings[0]!;
    expect(mergedArb.id).toBe("h-existing-arb");
    expect(mergedArb.quantity).toBe("250.00000000"); // 100 + 200 - 50
    expect(mergedArb.trades).toHaveLength(3);

    // Aynı CSV satırları ikinci kez commit edilirse mükerrer işlem eklenmemeli (idempotent)
    const secondCommit = commitBulkAssetsToState(
      firstCommit.state,
      parsed.imported.map(importedTxToCommitInput),
      (prefix, idx) => `${prefix}-dup-${idx}`,
    );

    expect(secondCommit.skippedDuplicateCount).toBe(2);
    expect(secondCommit.importedTradeCount).toBe(0);
    expect(secondCommit.state.holdings).toHaveLength(1);
    expect(secondCommit.state.holdings[0]!.trades).toHaveLength(3);
    expect(secondCommit.state.holdings[0]!.quantity).toBe("250.00000000");
  });
});

describe("Poka-Yoke — CSV Başlangıcından Önce Alınmış Bakiye Satışı (MINA / ENA Senaryosu)", () => {
  it("ilk satırı SATIM olan sembolde çökmez, negatif adet üretmez, Satır/Sütun uyarısı verir ve sonraki ALIM'ı doğru WAC ile kaydeder", () => {
    const csv = [
      "Tarih;Sembol;Piyasa;İşlem Tipi;Adet;Birim Fiyat;Para Birimi;Kur;Referans",
      "2023-06-01;MINA;CRYPTO;SATIM;50;0,6500;USD;23,00;mina-sell-pre",
      "2023-07-10;MINA;CRYPTO;ALIM;100;0,9985;USD;26,00;mina-buy-1",
      "2023-08-15;MINA;CRYPTO;SATIM;120;1,1000;USD;27,00;mina-sell-over",
      "2023-09-20;MINA;CRYPTO;ALIM;200;0,08660000;USD;27,50;mina-buy-2",
      "2023-05-01;ENA;CRYPTO;SATIM;80;0,5500;USD;22,00;ena-only-sell",
      "2023-10-01;ARB;CRYPTO;ALIM;40;0,10981000;USD;28,00;arb-valid",
    ].join("\n");

    const parsed = importTransactionsFromCsv(csv, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
    });
    expect(parsed.summary.invalidCount).toBe(0);
    expect(parsed.summary.importedCount).toBe(6);

    const baseState = {
      ...createDefaultState(),
      holdings: [],
      portfolios: PORTFOLIOS,
      usdTryRate: "36.00",
    };

    const committed = commitBulkAssetsToState(
      baseState,
      parsed.imported.map(importedTxToCommitInput),
      (prefix, idx) => `${prefix}-pk-${idx}`,
    );

    // 3 shortfall uyarısı: Satır 2 (MINA 0 bakiye), Satır 4 (MINA 100/120), Satır 6 (ENA 0 bakiye)
    expect(committed.warnings).toHaveLength(3);
    expect(committed.warnings.every((w) => w.code === "PRE_CSV_SELL_SHORTFALL")).toBe(true);
    expect(committed.warnings.map((w) => w.rowNumber).sort((a, b) => a - b)).toEqual([2, 4, 6]);
    expect(committed.warnings[0]?.coordinate).toMatch(/^Satır \d+ · Sütun 5 \(Adet\)$/);
    expect(committed.warnings[0]?.message).toContain("CSV öncesi açılış bakiyesi eksik");

    // ENA için hiç ALIM olmadığı için negatif/hayalet kart açılmamalı; MINA ve ARB sağlam oluşmalı
    expect(committed.state.holdings.map((h) => h.symbol).sort()).toEqual(["ARB", "MINA"]);

    const mina = committed.state.holdings.find((h) => h.symbol === "MINA")!;
    // 100 alındı -> 120 satışı 100'e kırpıldı (bakiye 0) -> sonra 200 @ 0.0866 alındı!
    expect(mina.quantity).toBe("200.00000000");
    expect(new Decimal(mina.quantity).gt(0)).toBe(true);
    expect(mina.averageCostUsdHistorical).toBe("0.0866");
    expect(mina.trades).toHaveLength(3); // buy 100, clamped sell 100, buy 200
    expect(mina.trades?.[1]?.quantity).toBe("100.00000000");

    // MINA işlem defteri daha sonra tekrar oynatıldığında kesinlikle çökmemeli
    const replayedMina = replayHoldingTrades(mina.id, mina.trades!);
    expect(replayedMina.openQuantity).toBe("200.00000000");

    // Diğer geçerli varlık (ARB) hiç etkilenmemiş olmalı
    const arb = committed.state.holdings.find((h) => h.symbol === "ARB")!;
    expect(arb.quantity).toBe("40.00000000");
    expect(arb.averageCostUsdHistorical).toBe("0.10981");
  });

  it("SimpleCsvImportPanel canlı önizlemede birleştirme özetini, ALIM/SATIM rozetlerini, shortfall uyarısını ve store idempotensini gösterir", async () => {
    const committedBatches: Array<readonly BulkHoldingCommitInput[]> = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted.push(root);

    await act(async () => {
      root.render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(SimpleCsvImportPanel, {
            portfolios: PORTFOLIOS,
            defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
            defaultUsdTryRate: "36.00",
            onCommitImportedTransactions: (_txs, items) => committedBatches.push(items),
          }),
        ),
      );
    });

    const csv = [
      "Tarih;Sembol;Piyasa;İşlem Tipi;Adet;Birim Fiyat;Para Birimi;Referans",
      "2024-01-10;ARB;CRYPTO;ALIM;100;0,9985;USD;r1",
      "2024-02-10;ARB;CRYPTO;ALIM;50;0,08660000;USD;r2",
      "2024-03-10;ARB;CRYPTO;SATIM;25;0,10981000;USD;r3",
      "2024-01-05;MINA;CRYPTO;SATIM;10;0,5500;USD;r4",
    ].join("\n");

    const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="csv-textarea"]')!;
    await setTextareaValue(textarea, csv);

    // Canlı birleştirme özeti: 4 işlem -> 2 varlık altında birleştirilecek
    expect(document.querySelector('[data-testid="csv-merge-summary"]')?.textContent).toContain(
      "4 işlem → 2 varlık altında birleştirilecek",
    );

    // ALIM / SATIM rozetleri görünmeli
    expect(document.querySelector('[data-testid="csv-row-side-2"]')?.textContent).toBe("ALIM");
    expect(document.querySelector('[data-testid="csv-row-side-4"]')?.textContent).toBe("SATIM");
    expect(document.querySelector('[data-testid="csv-row-side-5"]')?.textContent).toBe("SATIM");

    // Birim fiyatlar 1,00 yerine hassas görünmeli
    const previewHtml = document.querySelector('[data-testid="csv-live-preview"]')?.textContent ?? "";
    expect(previewHtml).toContain("0,9985 USD");
    expect(previewHtml).toContain("0,0866 USD");
    expect(previewHtml).toContain("0,10981 USD");
    expect(previewHtml).not.toContain("1,00 USD");

    // Satır 5 MINA ilk satır SATIM için Satır/Sütun uyarısı canlı önizlemede görünmeli
    const warningList = document.querySelector('[data-testid="import-warning-list"]')?.textContent ?? "";
    expect(warningList).toContain("Satır 5 · Sütun 5 (Adet)");
    expect(warningList).toContain("CSV öncesi açılış bakiyesi eksik");

    // Onay sonrası commitItems txType ve externalId taşımalı
    const commitBtn = document.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!;
    await click(commitBtn);
    expect(committedBatches).toHaveLength(1);
    expect(committedBatches[0]?.[2]).toMatchObject({
      symbol: "ARB",
      txType: "SELL",
      side: "sell",
      externalId: "r3",
    });

    // Store'da mevcut holding'in fingerprint'leri geldiğinde yeniden mount edilse bile mükerrer engellenmeli
    const baseState = { ...createDefaultState(), holdings: [], portfolios: PORTFOLIOS, usdTryRate: "36.00" };
    const stored = commitBulkAssetsToState(
      baseState,
      committedBatches[0]!,
      (p, i) => `${p}-s-${i}`,
    );
    const secondHost = document.createElement("div");
    document.body.appendChild(secondHost);
    const secondRoot = createRoot(secondHost);
    mounted.push(secondRoot);

    await act(async () => {
      secondRoot.render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(SimpleCsvImportPanel, {
            initialCsvText: csv,
            portfolios: PORTFOLIOS,
            existingHoldings: stored.state.holdings,
            defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
            defaultUsdTryRate: "36.00",
          }),
        ),
      );
    });

    // ARB'nin 3 işlemi zaten store'da olduğu için yalnızca 1 yeni (veya 0) kalmalı; ARB mükerrer sayılmalı
    const summaryText = secondHost.querySelector('[data-testid="csv-summary-strip"]')?.textContent ?? "";
    expect(summaryText).toContain("Tekrar (Atlanan): 3");
  });
});
