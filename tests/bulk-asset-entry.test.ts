// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commitBulkAssetsToState,
  type BulkHoldingCommitInput,
} from "@/components/dashboard/bulkAssetCommit";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { QuickAssetAddSheet } from "@/components/entry/QuickAssetAddSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  createBulkAssetDraft,
  parseBulkAssetPaste,
  type CustomPortfolio,
} from "@/core/finance";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PORTFOLIOS: CustomPortfolio[] = [
  { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
  { id: "pf-gold", name: "Evdeki Altınlar" },
  { id: "pf-us", name: "Yurt Dışı" },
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
  vi.restoreAllMocks();
});

async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
}

async function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  await act(async () => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("Seri toplu varlık ekleme ve Listeden Yapıştır — Çekirdek (decimal.js)", () => {
  it("boşluk, noktalı virgül, virgül, tab ve Türkçe ondalık/binlik sayıları güvenle ayrıştırır", () => {
    const pasted = [
      "THYAO 100",
      "AAPL; 5; 210.50",
      "GRAM-ALTIN, 12.5, 3150, Evdeki Altınlar",
      "ASELS\t1.250,5\t84,25\t2026-03-10\tyurt dışı",
      "TCD 250,75 14,80 Bilinmeyen Portföy",
    ].join("\n");

    const parsed = parseBulkAssetPaste(pasted, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTradeDate: "2026-04-01",
    });

    expect(parsed.issues).toHaveLength(0);
    expect(parsed.items).toHaveLength(5);

    expect(parsed.items[0]).toMatchObject({
      symbol: "THYAO",
      quantity: "100.00000000",
      unitPrice: null,
      priceStatus: "market_pending",
      portfolioId: DEFAULT_PORTFOLIO_ID,
    });
    expect(parsed.items[1]).toMatchObject({
      symbol: "AAPL",
      quantity: "5.00000000",
      unitPrice: "210.50000000",
      currency: "USD",
      portfolioId: DEFAULT_PORTFOLIO_ID,
    });
    expect(parsed.items[2]).toMatchObject({
      symbol: "GRAM-ALTIN",
      quantity: "12.50000000",
      unitPrice: "3150.00000000",
      assetClass: "COMMODITY",
      portfolioId: "pf-gold",
      portfolioName: "Evdeki Altınlar",
    });
    expect(parsed.items[3]).toMatchObject({
      symbol: "ASELS",
      quantity: "1250.50000000",
      unitPrice: "84.25000000",
      tradeDate: "2026-03-10",
      portfolioId: "pf-us",
      portfolioName: "Yurt Dışı",
    });
    // Eşleşmeyen portföy adı varsayılan seçili portföye düşer
    expect(parsed.items[4]).toMatchObject({
      symbol: "TCD",
      quantity: "250.75000000",
      unitPrice: "14.80000000",
      portfolioId: DEFAULT_PORTFOLIO_ID,
    });
  });

  it("0, negatif, NaN veya geçersiz satırları sessizce yutmaz ve Satır · Sütun kaynak izi üretir", () => {
    const pasted = [
      "THYAO 0",
      "ASELS; -10; 80",
      "GARAN; 5; NaN",
      "AAPL; 2; -15.5",
      "AKBNK; 10; 2026-13-40",
      "VOO 3 510.25",
    ].join("\n");

    const parsed = parseBulkAssetPaste(pasted, {
      portfolios: PORTFOLIOS,
      defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
      defaultTradeDate: "2026-04-01",
    });

    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]?.symbol).toBe("VOO");
    expect(parsed.issues.map((i) => i.coordinate)).toEqual([
      "Satır 1 · Sütun 2 (Adet)",
      "Satır 2 · Sütun 2 (Adet)",
      "Satır 3 · Sütun 3 (Birim Fiyat)",
      "Satır 4 · Sütun 3 (Birim Fiyat)",
      "Satır 5 · Sütun 3 (Tarih)",
    ]);
  });

  it("tekli taslakta 0/negatif/NaN fiyat veya adedi reddeder ve toplu kayıtta Decimal hassasiyetini korur", () => {
    expect(() =>
      createBulkAssetDraft(
        { symbol: "THYAO", quantity: "0" },
        { id: "d1", portfolios: PORTFOLIOS, defaultTradeDate: "2026-04-01" },
      ),
    ).toThrow();
    expect(() =>
      createBulkAssetDraft(
        { symbol: "THYAO", quantity: "10", unitPrice: "-5" },
        { id: "d2", portfolios: PORTFOLIOS, defaultTradeDate: "2026-04-01" },
      ),
    ).toThrow();

    const base = { ...createDefaultState(), holdings: [], portfolios: PORTFOLIOS, usdTryRate: "35.00" };
    const committed = commitBulkAssetsToState(
      base,
      [
        {
          symbol: "THYAO",
          quantity: "0.1",
          unitPrice: "0.2",
          currency: "TRY",
          tradeDate: "2026-04-01",
          portfolioId: DEFAULT_PORTFOLIO_ID,
          portfolioName: DEFAULT_PORTFOLIO_NAME,
        },
        {
          symbol: "GRAM-ALTIN",
          quantity: "12.5",
          unitPrice: null,
          currency: "TRY",
          tradeDate: "2026-04-01",
          portfolioId: "pf-gold",
          portfolioName: "Evdeki Altınlar",
        },
      ],
      (prefix, idx) => `${prefix}-test-${idx}`,
    );

    expect(committed.createdHoldings).toHaveLength(2);
    expect(committed.createdHoldings[0]?.costTry).toBe("0.02");
    expect(committed.createdHoldings[1]?.unitPrice).toBeUndefined();
    expect(committed.createdHoldings[1]?.portfolioId).toBe("pf-gold");
  });
});

describe("QuickAssetAddSheet — + Listeye Ekle, odak dönüşü, portföy değiştirme ve Listeden Yapıştır UI", () => {
  it("formdan çıkmadan seri taslak ekler, portföy değiştirir, satır çıkarır ve tümünü tek seferde kaydeder", async () => {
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
          createElement(QuickAssetAddSheet, {
            portfolios: PORTFOLIOS,
            defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
            snapshots: [],
            onClose: () => {},
            onAddSnapshot: () => ({ skipped: false }),
            onUpdateSnapshot: () => {},
            onDeleteSnapshot: () => {},
            onAddQuickEntry: () => {},
            onUpdateQuickEntry: () => {},
            onDeleteQuickEntry: () => {},
            onCommitBulkAssets: (items) => committedBatches.push(items),
          }),
        ),
      );
    });

    const symbolInput = document.querySelector<HTMLInputElement>('[data-testid="bulk-input-symbol"]')!;
    const qtyInput = document.querySelector<HTMLInputElement>('[data-testid="bulk-input-quantity"]')!;
    const priceInput = document.querySelector<HTMLInputElement>('[data-testid="bulk-input-price"]')!;
    const addBtn = document.querySelector<HTMLButtonElement>('[data-testid="bulk-add-to-list"]')!;

    // 1. varlık: THYAO
    await setInputValue(symbolInput, "THYAO");
    await setInputValue(qtyInput, "100");
    await setInputValue(priceInput, "295,50");
    await click(addBtn);

    // Alanlar temizlenmeli ve odak sembol alanına dönmeli
    expect(symbolInput.value).toBe("");
    expect(qtyInput.value).toBe("");
    expect(document.activeElement).toBe(symbolInput);

    // 2. varlık: GRAM-ALTIN
    await setInputValue(symbolInput, "GRAM-ALTIN");
    await setInputValue(qtyInput, "12,5");
    await click(addBtn);

    // 3. varlık: ASELS (sonra çıkaracağız)
    await setInputValue(symbolInput, "ASELS");
    await setInputValue(qtyInput, "50");
    await click(addBtn);

    expect(document.querySelector('[data-testid="bulk-draft-row-THYAO"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="bulk-draft-row-GRAM-ALTIN"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="bulk-draft-row-ASELS"]')).toBeTruthy();

    // GRAM-ALTIN satırının portföyünü Evdeki Altınlar yap
    const goldPortfolioSelect = document.querySelector<HTMLSelectElement>(
      '[data-testid="bulk-draft-portfolio-GRAM-ALTIN"]',
    )!;
    await act(async () => {
      goldPortfolioSelect.value = "pf-gold";
      goldPortfolioSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // ASELS satırını listeden çıkar
    await click(document.querySelector<HTMLButtonElement>('[data-testid="bulk-draft-remove-ASELS"]')!);
    expect(document.querySelector('[data-testid="bulk-draft-row-ASELS"]')).toBeNull();

    // Tümünü Kaydet (2 varlık)
    const saveAllBtn = document.querySelector<HTMLButtonElement>('[data-testid="bulk-save-all"]')!;
    expect(saveAllBtn.textContent).toContain("Tümünü Kaydet (2 varlık)");
    await click(saveAllBtn);

    expect(committedBatches).toHaveLength(1);
    expect(committedBatches[0]).toHaveLength(2);
    expect(committedBatches[0]?.[0]).toMatchObject({ symbol: "THYAO", unitPrice: "295.50000000" });
    expect(committedBatches[0]?.[1]).toMatchObject({
      symbol: "GRAM-ALTIN",
      unitPrice: null,
      portfolioId: "pf-gold",
    });

    // Listeden Yapıştır sekmesine geç
    await click(document.querySelector<HTMLButtonElement>('[data-testid="bulk-mode-paste"]')!);
    const pasteArea = document.querySelector<HTMLTextAreaElement>('[data-testid="bulk-paste-textarea"]')!;
    await setInputValue(
      pasteArea,
      "THYAO 100\nAAPL; 5; 210.50\nGARAN; -3; 50\nGRAM-ALTIN, 12.5, 3150, Evdeki Altınlar",
    );

    expect(document.querySelector('[data-testid="bulk-paste-issues"]')?.textContent).toContain(
      "Satır 3 · Sütun 2 (Adet)",
    );
    const savePastedBtn = document.querySelector<HTMLButtonElement>('[data-testid="bulk-paste-save-all"]')!;
    expect(savePastedBtn.textContent).toContain("Tümünü Kaydet (3 varlık)");
    await click(savePastedBtn);

    expect(committedBatches).toHaveLength(2);
    expect(committedBatches[1]?.map((item) => item.symbol)).toEqual(["THYAO", "AAPL", "GRAM-ALTIN"]);
    expect(committedBatches[1]?.[2]?.portfolioId).toBe("pf-gold");
  });

  it("sembol yazarken otomatik öneri listesini açar; seçimle sembol, para birimi ve boş birim fiyatı doldurur", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              symbol: "AAPL",
              name: "Apple Inc.",
              assetClass: "US_EQUITY",
              market: "US",
              currency: "USD",
              lastPrice: "225.40",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted.push(root);

    await act(async () => {
      root.render(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(QuickAssetAddSheet, {
            portfolios: PORTFOLIOS,
            defaultPortfolioId: DEFAULT_PORTFOLIO_ID,
            snapshots: [],
            onClose: () => {},
            onAddSnapshot: () => ({ skipped: false }),
            onUpdateSnapshot: () => {},
            onDeleteSnapshot: () => {},
            onAddQuickEntry: () => {},
            onUpdateQuickEntry: () => {},
            onDeleteQuickEntry: () => {},
            onCommitBulkAssets: () => {},
          }),
        ),
      );
    });

    const symbolInput = document.querySelector<HTMLInputElement>('[data-testid="bulk-input-symbol"]')!;
    const priceInput = document.querySelector<HTMLInputElement>('[data-testid="bulk-input-price"]')!;
    await setInputValue(symbolInput, "AAP");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 320));
    });

    const listbox = document.querySelector('[data-testid="symbol-autocomplete-listbox"]');
    expect(listbox).not.toBeNull();
    const firstOption = listbox?.querySelector<HTMLLIElement>('[role="option"]');
    expect(firstOption?.textContent).toContain("AAPL");

    await act(async () => {
      firstOption?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });

    expect(symbolInput.value).toBe("AAPL");
    expect(priceInput.value).toBe("225.40");
    expect(document.querySelector('[data-testid="bulk-currency-usd"]')?.getAttribute("aria-pressed")).toBe("true");
  });
});
