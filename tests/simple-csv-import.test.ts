// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  commitBulkAssetsToState,
  type BulkHoldingCommitInput,
} from "@/components/dashboard/bulkAssetCommit";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { SimpleCsvImportPanel } from "@/components/entry/SimpleCsvImportPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  SAMPLE_CSV_FILENAME,
  buildSampleSimpleCsv,
  importTransactionsFromCsv,
  type CustomPortfolio,
} from "@/core/finance";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PORTFOLIOS: CustomPortfolio[] = [
  { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
  { id: "pf-gold", name: "Evdeki Altınlar" },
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

describe("Sade CSV Aktarımı — Örnek CSV, Esnek Türkçe Başlıklar ve Satır/Sütun Kaynak İzi", () => {
  it("UTF-8 BOM + noktalı virgül örnek CSV üretir ve BIST/ABD/Fon/Altın satırlarını sorunsuz ayrıştırır", () => {
    const sample = buildSampleSimpleCsv();
    expect(SAMPLE_CSV_FILENAME).toBe("kendi-rotan-ornek.csv");
    expect(sample.startsWith("\uFEFF")).toBe(true);
    expect(sample).toContain("THYAO;");
    expect(sample).toContain("AAPL;");
    expect(sample).toContain("TCD;");
    expect(sample).toContain("GRAM-ALTIN;");

    const result = importTransactionsFromCsv(sample, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTxDate: "2026-04-01",
    });

    expect(result.summary).toEqual({
      totalRows: 4,
      importedCount: 4,
      duplicateCount: 0,
      invalidCount: 0,
    });
    expect(result.imported.map((tx) => tx.symbol)).toEqual(["THYAO", "AAPL", "TCD", "GRAM-ALTIN"]);
    expect(result.imported[3]).toMatchObject({
      portfolioId: "pf-gold",
      portfolioName: "Evdeki Altınlar",
      willCreatePortfolio: false,
    });
    expect(result.newPortfolioNames).toEqual(["Yurt Dışı", "Türk Fonlarım"]);
  });

  it("virgül, noktalı virgül ve tab ayraçlarını ve esnek Türkçe başlıkları (yalnızca Sembol + Adet) kabul eder", () => {
    const commaCsv = ["Varlık,Miktar", "THYAO,100", "AAPL,5"].join("\n");
    const tabCsv = ["Enstrüman\tGram", "GRAM-ALTIN\t12,5"].join("\n");
    const semiCsv = [
      "Kod;Lot;Maliyet;Alış Tarihi;Hesap;Döviz",
      "TCD;250;14,80;2026-03-10;evdeki altınlar;TRY",
    ].join("\n");

    const commaRes = importTransactionsFromCsv(commaCsv, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTxDate: "2026-04-05",
    });
    expect(commaRes.summary.importedCount).toBe(2);
    expect(commaRes.summary.invalidCount).toBe(0);
    // Fiyat boşsa asla 0 veya NaN yazmaz; piyasa fiyatı ile izlenecek uyarısı verir
    expect(commaRes.imported[0]?.unitPrice).toBeNull();
    expect(commaRes.imported[0]?.notional).toBeNull();
    expect(commaRes.imported[0]?.priceStatus).toBe("market_pending");
    expect(commaRes.imported[0]?.txDate).toBe("2026-04-05");
    expect(commaRes.imported[0]?.warnings[0]?.message).toContain(
      "Fiyat belirtilmedi — piyasa fiyatı ile izlenecek",
    );

    // Piyasa fiyatı önbellekte varsa onu kullanır
    const withMarket = importTransactionsFromCsv(tabCsv, {
      portfolios: PORTFOLIOS,
      defaultTxDate: "2026-04-05",
      marketPricesBySymbol: { "GRAM-ALTIN": "3200.50" },
    });
    expect(withMarket.imported[0]?.priceStatus).toBe("market_price");
    expect(withMarket.imported[0]?.unitPrice).toBe("3200.50000000");

    // Büyük/küçük harf duyarsız portföy eşleşmesi
    const semiRes = importTransactionsFromCsv(semiCsv, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTxDate: "2026-04-05",
    });
    expect(semiRes.imported[0]).toMatchObject({
      symbol: "TCD",
      quantity: "250.00000000",
      unitPrice: "14.80000000",
      txDate: "2026-03-10",
      portfolioId: "pf-gold",
      portfolioName: "Evdeki Altınlar",
      willCreatePortfolio: false,
    });
  });

  it("hatalı hücrelerde kesin Satır X · Sütun Y (Başlık) kaynak izi üretir ve mükerrer korumayı korur", () => {
    const csv = [
      "Sembol;Adet;Birim Fiyat;Tarih;Portföy",
      "THYAO;100;295,50;2026-03-01;Genel Portföy",
      "THYAO;100;295.50;2026-03-01;Genel Portföy",
      "ASELS;0;80;2026-03-02;Genel Portföy",
      "GARAN;10;abc;2026-03-03;Genel Portföy",
      "AKBNK;5;50;2026-99-01;Yeni Fonum",
    ].join("\n");

    const res = importTransactionsFromCsv(csv, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTxDate: "2026-04-05",
    });

    expect(res.summary).toEqual({
      totalRows: 5,
      importedCount: 1,
      duplicateCount: 1,
      invalidCount: 3,
    });
    const coordinates = res.invalidRows.flatMap((row) => row.issues.map((i) => i.coordinate));
    expect(coordinates).toEqual([
      "Satır 4 · Sütun 2 (Adet)",
      "Satır 5 · Sütun 3 (Birim Fiyat)",
      "Satır 6 · Sütun 4 (Tarih)",
    ]);
  });

  it("onayda yeni portföyü oluşturur ve varlığı ona bağlar", () => {
    const csv = [
      "Sembol;Adet;Birim Fiyat;Portföy",
      "TCD;100;14,50;Türk Fonlarım",
      "MAC;50;;Türk Fonlarım",
    ].join("\n");

    const parsed = importTransactionsFromCsv(csv, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTxDate: "2026-04-05",
    });
    expect(parsed.newPortfolioNames).toEqual(["Türk Fonlarım"]);

    const base = { ...createDefaultState(), holdings: [], portfolios: PORTFOLIOS };
    const committed = commitBulkAssetsToState(
      base,
      parsed.imported.map((tx) => ({
        symbol: tx.symbol,
        quantity: tx.quantity,
        unitPrice: tx.unitPrice,
        currency: tx.currency,
        tradeDate: tx.txDate,
        market: tx.market,
        portfolioId: tx.portfolioId,
        portfolioName: tx.portfolioName,
        willCreatePortfolio: tx.willCreatePortfolio,
      })),
      (prefix, idx) => `${prefix}-csv-${idx}`,
    );

    expect(committed.createdPortfolios).toHaveLength(1);
    expect(committed.createdPortfolios[0]?.name).toBe("Türk Fonlarım");
    expect(committed.createdHoldings).toHaveLength(2);
    expect(committed.createdHoldings[0]?.portfolioId).toBe(committed.createdPortfolios[0]?.id);
    expect(committed.createdHoldings[1]?.portfolioId).toBe(committed.createdPortfolios[0]?.id);
    expect(committed.createdHoldings[1]?.unitPrice).toBeUndefined();
  });
});

describe("SimpleCsvImportPanel — Yükleme öncesi canlı önizleme, yeni portföy etiketi ve onay akışı", () => {
  it("kullanıcı onaylamadan store'a yazmaz, canlı önizleme ve Satır/Sütun kaynak izi gösterir", async () => {
    const committed: Array<readonly BulkHoldingCommitInput[]> = [];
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
            defaultTxDate: "2026-04-05",
            onCommitImportedTransactions: (_txs, items) => committed.push(items),
          }),
        ),
      );
    });

    expect(document.querySelector('[data-testid="csv-download-sample"]')?.textContent).toContain(
      "Örnek CSV İndir",
    );

    const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="csv-textarea"]')!;
    await setTextareaValue(
      textarea,
      [
        "Sembol;Adet;Birim Fiyat;Portföy",
        "THYAO;100;295,50;Genel Portföy",
        "TCD;200;;Yeni Fon Sepeti",
        "ASELS;-5;80;Genel Portföy",
      ].join("\n"),
    );

    // Henüz onaylanmadı -> store'a hiçbir şey yazılmamış olmalı
    expect(committed).toHaveLength(0);

    // Canlı önizleme, yeni portföy etiketi ve Satır · Sütun hata izi görünmeli
    expect(document.querySelector('[data-testid="csv-live-preview"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="csv-new-portfolio-Yeni Fon Sepeti"]')?.textContent).toContain(
      "Yeni portföy oluşturulacak",
    );
    expect(document.querySelector('[data-testid="import-issue-panel"]')?.textContent).toContain(
      "Satır 4 · Sütun 2 (Adet)",
    );

    // Onay düğmesine basınca yalnızca 2 geçerli satır aktarılmalı
    const commitBtn = document.querySelector<HTMLButtonElement>('[data-testid="csv-commit-button"]')!;
    expect(commitBtn.textContent).toContain("Aktarımı Onayla (2 yeni)");
    await click(commitBtn);

    expect(committed).toHaveLength(1);
    expect(committed[0]).toHaveLength(2);
    expect(committed[0]?.[1]).toMatchObject({
      symbol: "TCD",
      unitPrice: null,
      portfolioName: "Yeni Fon Sepeti",
      willCreatePortfolio: true,
    });

    // Aynı CSV'de artık 0 yeni satır kalmalı (idempotent mükerrer koruma)
    expect(commitBtn.disabled).toBe(true);
  });
});
