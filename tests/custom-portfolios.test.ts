// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { mergeVaultStatesDeterministically } from "@/components/dashboard/vaultConflictMerge";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  createCustomPortfolio,
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PORTFOLIO_NAME,
  deleteCustomPortfolio,
  filterHoldingsByPortfolio,
  migrateHoldingsToCustomPortfolios,
  moveHoldingToPortfolio,
  PRIVACY_MASK,
  renameCustomPortfolio,
  summarizeCustomPortfolios,
  type CustomPortfolio,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
  );
});

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function makeMixedHoldings(portfolioId?: string): HoldingRecord[] {
  return [
    {
      id: "h-bist",
      symbol: "THYAO.IS",
      name: "Türk Hava Yolları",
      assetClass: "BIST",
      currency: "TRY",
      quantity: "100",
      marketValueTry: "30000.00",
      costTry: "25000.00",
      tradeDate: "2026-01-10",
      fxAtTradeDate: "35.500000",
      costUsdHistorical: "704.2254",
      portfolioId,
    },
    {
      id: "h-us",
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      assetClass: "US_EQUITY",
      currency: "USD",
      quantity: "5",
      marketValueTry: "90000.00",
      costTry: "80000.00",
      portfolioId,
    },
    {
      id: "h-fund",
      symbol: "AFT",
      name: "Ak Portföy Yeni Teknolojiler",
      assetClass: "FUND",
      subType: "MENKUL_KIYMET",
      currency: "TRY",
      quantity: "200",
      marketValueTry: "40000.00",
      costTry: "35000.00",
      portfolioId,
    },
    {
      id: "h-gold",
      symbol: "GRAM_ALTIN",
      name: "Fiziki Gram Altın",
      assetClass: "COMMODITY",
      currency: "TRY",
      quantity: "10",
      marketValueTry: "35000.00",
      costTry: "30000.00",
      portfolioId,
    },
    {
      id: "h-crypto",
      symbol: "BTC",
      name: "Bitcoin",
      assetClass: "CRYPTO",
      currency: "USD",
      quantity: "0.02",
      marketValueTry: "65000.00",
      costTry: "55000.00",
      portfolioId,
    },
    {
      id: "h-fx",
      symbol: "USD",
      name: "Amerikan Doları",
      assetClass: "FX",
      currency: "USD",
      quantity: "500",
      marketValueTry: "18000.00",
      costTry: "17000.00",
      portfolioId,
    },
  ];
}

describe("Kullanıcı tanımlı portföyler — çekirdek motor ve kayıpsız geçiş", () => {
  it("varsayılan 'Genel Portföy' serbestçe yeniden adlandırılır ve sabit ad dayatılmaz", () => {
    const base = createDefaultState();
    expect(base.portfolios).toEqual([{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME }]);

    const renamed = renameCustomPortfolio(base.portfolios!, DEFAULT_PORTFOLIO_ID, "Ana Sepetim");
    expect(renamed).toEqual([{ id: DEFAULT_PORTFOLIO_ID, name: "Ana Sepetim", portfolioType: "genel" }]);

    const migrated = migrateHoldingsToCustomPortfolios(base.holdings, renamed);
    expect(migrated.portfolios[0]?.name).toBe("Ana Sepetim");
    expect(migrated.holdings.every((h) => h.portfolioId === DEFAULT_PORTFOLIO_ID)).toBe(true);
  });

  it("yeni portföyler oluşturur ve tek portföyde karma varlık türlerini birlikte özetler", () => {
    const start = createDefaultState().portfolios!;
    const step1 = createCustomPortfolio(start, "Türk Fonlarım", "pf-tr-funds");
    const step2 = createCustomPortfolio(step1.portfolios, "ABD Fonlarım", "pf-us-funds");
    const step3 = createCustomPortfolio(step2.portfolios, "Evdeki Altınlar", "pf-gold");

    const mixedHoldings = makeMixedHoldings("pf-tr-funds");
    const summaries = summarizeCustomPortfolios(mixedHoldings, step3.portfolios);
    const trFunds = summaries.find((s) => s.id === "pf-tr-funds");

    expect(trFunds?.holdingCount).toBe(6);
    expect(trFunds?.totalValueTry).toBe("278000.00");
    expect(trFunds?.totalCostTry).toBe("242000.00");
    expect(trFunds?.pnlTry).toBe("36000.00");
    expect(trFunds?.allocationPct).toBe("100.00");
  });

  it("tek tıkla varlık taşır ve portföy silerken kayıtları hedef portföye kayıpsız aktarır", () => {
    const p1 = createDefaultState().portfolios!;
    const p2 = createCustomPortfolio(p1, "Evdeki Altınlar", "pf-gold").portfolios;
    const p3 = createCustomPortfolio(p2, "ABD Fonlarım", "pf-us").portfolios;
    const holdings = makeMixedHoldings(DEFAULT_PORTFOLIO_ID);

    const moved = moveHoldingToPortfolio(holdings, p3, "h-gold", "pf-gold");
    expect(moved.find((h) => h.id === "h-gold")?.portfolioId).toBe("pf-gold");
    expect(moved.find((h) => h.id === "h-bist")?.portfolioId).toBe(DEFAULT_PORTFOLIO_ID);

    const movedAgain = moveHoldingToPortfolio(moved, p3, "h-us", "pf-us");
    const deleted = deleteCustomPortfolio(p3, movedAgain, DEFAULT_PORTFOLIO_ID, "pf-gold");

    expect(deleted.portfolios.map((p) => p.id)).toEqual(["pf-gold", "pf-us"]);
    expect(deleted.movedCount).toBe(4);
    expect(deleted.targetPortfolioId).toBe("pf-gold");
    expect(deleted.holdings).toHaveLength(6);
    expect(filterHoldingsByPortfolio(deleted.holdings, deleted.portfolios, "pf-gold")).toHaveLength(5);
    expect(filterHoldingsByPortfolio(deleted.holdings, deleted.portfolios, "pf-us")).toHaveLength(1);

    const bist = deleted.holdings.find((h) => h.id === "h-bist");
    expect(bist?.costTry).toBe("25000.00");
    expect(bist?.tradeDate).toBe("2026-01-10");
    expect(bist?.fxAtTradeDate).toBe("35.500000");

    const afterSecondDelete = deleteCustomPortfolio(deleted.portfolios, deleted.holdings, "pf-us");
    expect(afterSecondDelete.portfolios).toHaveLength(1);
    expect(() =>
      deleteCustomPortfolio(afterSecondDelete.portfolios, afterSecondDelete.holdings, "pf-gold"),
    ).toThrow("En az bir portföy bulunmalıdır.");
  });

  it("eski format localStorage ve şifreli kasa kayıtlarını kayıpsız olarak Genel Portföy'e eşler", () => {
    const prev = createDefaultState();
    const legacyHoldings: HoldingRecord[] = [
      {
        id: "legacy-1",
        symbol: "ASELS.IS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "50",
        marketValueTry: "4500.00",
        costTry: "3800.00",
        tradeDate: "2025-06-15",
        unitPrice: "76.00000000",
        fxAtTradeDate: "34.120000",
        costUsdHistorical: "111.3716",
      },
      {
        id: "legacy-2",
        symbol: "TCD",
        name: "Tacirler Değişken Fon",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "12000.00",
        costTry: "10000.00",
        portfolioId: "eski-sabit-kategori",
      },
    ];

    const legacyRaw = JSON.stringify({
      version: 1,
      deviceId: "11111111-1111-4111-8111-111111111111",
      vaultVersion: 3,
      displayCurrency: "TRY",
      usdTryRate: "36.00",
      holdings: legacyHoldings,
      cashflows: [],
      netWorthSnapshots: [],
      fireSettings: prev.fireSettings,
    });

    const parsed = parseStoredAppState(legacyRaw, prev);
    expect(parsed).not.toBeNull();
    expect(parsed!.portfolios).toEqual([{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME, portfolioType: "genel" }]);
    expect(parsed!.holdings).toHaveLength(2);
    expect(parsed!.holdings.every((h) => h.portfolioId === DEFAULT_PORTFOLIO_ID)).toBe(true);
    expect(parsed!.holdings[0]?.tradeDate).toBe("2025-06-15");
    expect(parsed!.holdings[0]?.fxAtTradeDate).toBe("34.120000");
    expect(parsed!.holdings[0]?.costTry).toBe("3800.00");

    const restored = restoreStoredRecords(prev, {
      holdings: legacyHoldings,
      cashflows: [],
      usdTryRate: "36.00",
    });
    expect(restored.portfolios).toEqual([{ id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME, portfolioType: "genel" }]);
    expect(restored.holdings).toHaveLength(2);
    expect(restored.holdings.every((h) => h.portfolioId === DEFAULT_PORTFOLIO_ID)).toBe(true);
    expect(restored.holdings[0]?.tradeDate).toBe("2025-06-15");

    const merged = mergeVaultStatesDeterministically(prev, {
      ...prev,
      vaultVersion: 5,
      portfolios: [
        { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
        { id: "pf-remote", name: "Evdeki Altınlar" },
      ],
      holdings: [{ ...legacyHoldings[0]!, portfolioId: "pf-remote" }],
    });
    expect(merged.state.portfolios?.some((p) => p.id === "pf-remote")).toBe(true);
  });
});

describe("Kullanıcı tanımlı portföyler — UI filtresi, tek tık taşıma ve gizlilik modu", () => {
  it("portföy filtresi, tek tık taşıma ve gizlilik modu maskesini korur", async () => {
    let portfolios: CustomPortfolio[] = [
      { id: DEFAULT_PORTFOLIO_ID, name: DEFAULT_PORTFOLIO_NAME },
      { id: "pf-gold", name: "Evdeki Altınlar" },
    ];
    let holdings: HoldingRecord[] = [
      {
        id: "h-bist",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "30000.00",
        costTry: "25000.00",
        portfolioId: DEFAULT_PORTFOLIO_ID,
      },
      {
        id: "h-gold",
        symbol: "GRAM_ALTIN",
        name: "Gram Altın",
        assetClass: "COMMODITY",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "40000.00",
        costTry: "35000.00",
        portfolioId: "pf-gold",
      },
    ];

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted.push(root);

    const renderCard = async (defaultPrivate = false) => {
      await act(async () => {
        root.render(
          createElement(
            PrivacyProvider,
            { key: defaultPrivate ? "private" : "public", defaultPrivate },
            createElement(PortfolioManagerCard, {
              holdings,
              usdTryRate: "36.00",
              portfolios,
              onRemoveHolding: () => {},
              onUpdateHolding: () => {},
              onCreatePortfolio: (name: string) => {
                const res = createCustomPortfolio(portfolios, name, `pf-${portfolios.length + 1}`);
                portfolios = res.portfolios;
                return res.created;
              },
              onRenamePortfolio: (id: string, name: string) => {
                portfolios = renameCustomPortfolio(portfolios, id, name);
              },
              onDeletePortfolio: (id: string, targetId?: string) => {
                const res = deleteCustomPortfolio(portfolios, holdings, id, targetId);
                portfolios = res.portfolios;
                holdings = res.holdings;
              },
              onMoveHoldingPortfolio: (holdingId: string, targetId: string) => {
                holdings = moveHoldingToPortfolio(holdings, portfolios, holdingId, targetId);
              },
            }),
          ),
        );
      });
    };

    await renderCard(false);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    expect(document.querySelector('[data-testid="portfolio-filter-ALL"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="portfolio-filter-pf-gold"]')?.textContent).toContain("Evdeki Altınlar");
    expect(document.querySelector('[data-testid="portfolio-total-pf-gold"]')?.textContent).toContain("40.000");

    // Tekil portföy filtresi
    await click(document.querySelector<HTMLButtonElement>('[data-testid="portfolio-filter-pf-gold"]')!);
    expect(document.querySelector('[data-testid="category-group-COMMODITY"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="category-group-BIST"]')).toBeNull();

    // Tümü'ne dön, BIST grubunu aç ve tek tıkla THYAO'yu Evdeki Altınlar'a taşı
    await click(document.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="portfolio-filter-ALL"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="category-group-toggle-BIST"]')!);
    const moveSelect = document.querySelector<HTMLSelectElement>('[data-testid="holding-move-portfolio-h-bist"]');
    expect(moveSelect).toBeTruthy();
    await act(async () => {
      moveSelect!.value = "pf-gold";
      moveSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await renderCard(false);

    expect(holdings.find((h) => h.id === "h-bist")?.portfolioId).toBe("pf-gold");
    await click(document.querySelector<HTMLButtonElement>('[data-testid="portfolio-selector-trigger"]')!);
    expect(document.querySelector('[data-testid="portfolio-total-pf-gold"]')?.textContent).toContain("70.000");

    // Gizlilik modunda portföy toplamları **** olarak maskelenmeli
    await renderCard(true);
    expect(document.querySelector('[data-testid="portfolio-selector-total"]')?.textContent).toContain(PRIVACY_MASK);
    expect(document.querySelector('[data-testid="portfolio-selector-total"]')?.textContent).not.toContain("70.000");
  });
});
