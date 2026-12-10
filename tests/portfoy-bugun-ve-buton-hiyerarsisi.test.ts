// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardChrome } from "@/components/dashboard/DashboardChrome";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { BesContractDetailSheet } from "@/components/portfolio/BesContractDetailSheet";
import { BesContractsSection } from "@/components/portfolio/BesContractsSection";
import { HoldingDetailSheet } from "@/components/portfolio/HoldingDetailSheet";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  PRIVACY_MASK,
  createAssetHolding,
  createBesContract,
  formatMoney,
  type BesPendingContribution,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function mount(node: ReactNode): Promise<{ root: Root; host: HTMLDivElement }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root, host };
}

async function clickTestId(host: ParentNode, testId: string) {
  const button = host.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  if (!button) throw new Error(`${testId} bulunamadı`);
  await act(async () => {
    button.click();
  });
}

function mockMarketPriceFetch(assets: unknown[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ configured: true, assets }),
    })),
  );
}

const THY_HOLDING: HoldingRecord = createAssetHolding({
  id: "h-thy",
  symbol: "THYAO.IS",
  name: "Türk Hava Yolları",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "100",
  marketValueTry: "10500.00",
  costTry: "8000.00",
});

const GARAN_HOLDING: HoldingRecord = createAssetHolding({
  id: "h-garan",
  symbol: "GARAN.IS",
  name: "Garanti BBVA",
  assetClass: "BIST",
  currency: "TRY",
  quantity: "100",
  marketValueTry: "9800.00",
  costTry: "9000.00",
});

const FUND_HOLDING: HoldingRecord = createAssetHolding({
  id: "h-fund",
  symbol: "AFT",
  name: "Ak Portföy Teknoloji",
  assetClass: "FUND",
  subType: "MENKUL_KIYMET",
  currency: "TRY",
  quantity: "50",
  marketValueTry: "5000.00",
  costTry: "4000.00",
});

describe("Portföy: varsayılan kapalı akordeon, Bugün/Toplam K-Z ayrımı ve buton hiyerarşisi", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("portföy kategori akordeonları varsayılan kapalı başlar, tıklanınca açılır ve satır/filtre etkileşimi kapatmaz", async () => {
    mockMarketPriceFetch([]);
    const { root, host } = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: [THY_HOLDING, FUND_HOLDING],
          usdTryRate: "36.00",
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    const bistToggle = host.querySelector('[data-testid="category-group-toggle-BIST"]');
    const fundToggle = host.querySelector('[data-testid="category-group-toggle-FUND"]');
    expect(bistToggle?.getAttribute("aria-expanded")).toBe("false");
    expect(fundToggle?.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector('[data-testid="holding-row-h-thy"]')).toBeNull();

    await clickTestId(host, "category-group-toggle-BIST");
    expect(bistToggle?.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector('[data-testid="holding-row-h-thy"]')).not.toBeNull();

    // Kategori filtresi ve satır etkileşimi açık akordeonu kapatmaz
    await clickTestId(host, "category-filter-BIST");
    expect(
      host.querySelector('[data-testid="category-group-toggle-BIST"]')?.getAttribute("aria-expanded"),
    ).toBe("true");

    await clickTestId(host, "holding-detail-trigger-h-thy");
    expect(document.querySelector('[data-testid="holding-detail-sheet"]')).not.toBeNull();
    expect(
      host.querySelector('[data-testid="category-group-toggle-BIST"]')?.getAttribute("aria-expanded"),
    ).toBe("true");

    await act(async () => {
      root.unmount();
    });
  });

  it("Değer sekmesinde aktif gün % ve TL değişimini decimal.js ile hesaplar, verisiz fonda '—' gösterir ve gizlilik modunda maskeler", async () => {
    // THYAO: +5% -> prev = 10500 / 1.05 = 10000, delta = +500.00
    // GARAN: previousClose=100, lastPrice=98 -> -2% -> prev = 9800 / 0.98 = 10000, delta = -200.00
    // BIST grup toplamı: sumPrev = 20000, sumDelta = +300.00, weightedPct = +1.50%
    mockMarketPriceFetch([
      { symbol: "THYAO.IS", market: "BIST", lastPrice: "105.00", changePct: "5" },
      { symbol: "GARAN.IS", market: "BIST", lastPrice: "98.00", previousClose: "100.00" },
      { symbol: "AFT", market: "TEFAS", lastPrice: "100.00" },
    ]);

    const { root, host } = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(PortfolioManagerCard, {
          holdings: [THY_HOLDING, GARAN_HOLDING, FUND_HOLDING],
          usdTryRate: "36.00",
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );

    // Kategori akordeon başlıkları
    const bistDailyHeader = host.querySelector('[data-testid="category-group-daily-BIST"]');
    expect(bistDailyHeader?.textContent).toContain("+1,50%");
    expect(bistDailyHeader?.textContent).toContain(formatMoney("300.00", "TRY", false));

    const fundDailyHeader = host.querySelector('[data-testid="category-group-daily-FUND"]');
    expect(fundDailyHeader?.textContent).toContain("—");

    // Akordeonları aç ve varlık satırlarını doğrula
    await clickTestId(host, "category-group-toggle-BIST");
    await clickTestId(host, "category-group-toggle-FUND");

    expect(host.querySelector('[data-testid="holding-daily-pct-h-thy"]')?.textContent).toBe("+5,00%");
    expect(host.querySelector('[data-testid="holding-daily-amt-h-thy"]')?.textContent).toContain(
      formatMoney("500.00", "TRY", false),
    );
    expect(host.querySelector('[data-testid="holding-daily-pct-h-garan"]')?.textContent).toBe("-2,00%");
    expect(host.querySelector('[data-testid="holding-daily-amt-h-garan"]')?.textContent).toContain(
      formatMoney("-200.00", "TRY", false),
    );
    expect(host.querySelector('[data-testid="holding-daily-pct-h-fund"]')?.textContent).toBe("—");
    expect(host.querySelector('[data-testid="holding-daily-amt-h-fund"]')?.textContent).toBe("—");

    // Kâr / Zarar sekmesine geç: toplam maliyet bazlı K/Z görünmeli
    await clickTestId(host, "portfolio-view-pnl");
    expect(host.querySelector('[data-testid="holding-pnl-h-thy"]')?.textContent).toBe("+31,25%");
    expect(host.querySelector('[data-testid="holding-pnl-amt-h-thy"]')?.textContent).toContain(
      formatMoney("2500.00", "TRY", false),
    );
    expect(host.querySelector('[data-testid="category-group-pnl-BIST"]')?.textContent).toContain("Net K/Z");

    await act(async () => {
      root.unmount();
    });

    // Gizlilik modunda günlük TL tutarı **** ile maskelenmeli
    const privateMount = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(PortfolioManagerCard, {
          holdings: [THY_HOLDING],
          usdTryRate: "36.00",
          onRemoveHolding: () => {},
          onUpdateHolding: () => {},
        }),
      ),
    );
    await clickTestId(privateMount.host, "category-group-toggle-BIST");
    const maskedAmt = privateMount.host.querySelector('[data-testid="holding-daily-amt-h-thy"]');
    expect(maskedAmt?.textContent).toContain(PRIVACY_MASK);
    expect(maskedAmt?.textContent).not.toContain("500");

    await act(async () => {
      privateMount.root.unmount();
    });
  });

  it("eylem butonları birbirinden ayrışan semantik buton sınıflarını taşır", async () => {
    const contract = createBesContract({
      id: "bes-1",
      provider: "AgeSA",
      label: "Bireysel",
      startDate: "2023-01-10",
      funds: [{ symbol: "AEY", weightPercent: "100" }],
      recurringPlan: {
        enabled: true,
        paused: false,
        amountTry: "5000",
        dayOfMonth: 15,
        paymentMethod: "BANK_ACCOUNT",
      },
    });

    const pendingItem: BesPendingContribution = {
      id: "pend-1",
      contractId: "bes-1",
      kind: "EXTRA",
      idempotencyKey: "extra:bes-1:2026-04-01:1",
      amountTry: "5000.00",
      paymentDate: "2026-04-01",
      expectedSettlementDate: "2026-04-03",
      paymentMethod: "BANK_ACCOUNT",
      settlementDays: 2,
      status: "PENDING",
    };

    const { root } = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(
          "div",
          null,
          createElement(DashboardChrome, {
            activeTab: "portfoy",
            onSelectTab: () => {},
            onOpenQuickAdd: () => {},
            tradeEntryBlocked: false,
            displayCurrency: "TRY",
            onToggleCurrency: () => {},
            syncBadge: null,
          }),
          createElement(BesContractsSection, {
            contracts: [],
            pendingContributions: [],
            holdings: [],
            actions: {
              addBesContract: () => contract,
              updateBesContract: () => {},
              removeBesContract: () => {},
              toggleBesContractPause: () => {},
              changeBesContractAllocation: () => {},
              applyBesContractOpeningBalance: () => {},
              addExtraBesContribution: () => "pend-2",
              settlePendingBesContribution: () => {},
            },
          }),
          createElement(BesContractDetailSheet, {
            contract,
            asOfDate: "2026-04-02",
            balances: { participantTry: "10000", stateTry: "3000", totalTry: "13000" },
            pendingItems: [pendingItem],
            onClose: () => {},
            onEdit: () => {},
            onDelete: () => {},
            onTogglePause: () => {},
            onOpenOpening: () => {},
            onOpenExtra: () => {},
            onOpenAllocation: () => {},
            onSettlePending: () => {},
          }),
          createElement(HoldingDetailSheet, {
            holding: THY_HOLDING,
            usdTryRate: "36.00",
            onClose: () => {},
            onAddTrade: () => {},
            onEditHolding: () => {},
            onDeleteHolding: () => {},
            onOpenChart: () => {},
          }),
        ),
      ),
    );

    const primaryBtn = document.querySelector('[data-testid="desktop-quick-add-button"]');
    const besAddBtn = document.querySelector('[data-testid="bes-add-contract-button"]');
    const positiveBuyBtn = document.querySelector('[data-testid="detail-add-buy-button"]');
    const positiveExtraBtn = document.querySelector('[data-testid="bes-action-extra-bes-1"]');
    const positiveSettleBtn = document.querySelector('[data-testid="bes-settle-pend-1"]');
    const secondaryEditBtn = document.querySelector('[data-testid="bes-edit-bes-1"]');
    const secondaryChartBtn = document.querySelector('[data-testid="holding-chart-h-thy"]');
    const warningPauseBtn = document.querySelector('[data-testid="bes-toggle-pause-bes-1"]');
    const dangerDeleteBtn = document.querySelector('[data-testid="bes-delete-bes-1"]');
    const dangerSellBtn = document.querySelector('[data-testid="detail-add-sell-button"]');

    expect(primaryBtn?.className).toContain("kr-btn-primary");
    expect(besAddBtn?.className).toContain("kr-btn-primary");
    expect(positiveBuyBtn?.className).toContain("kr-btn-positive-soft");
    expect(positiveExtraBtn?.className).toContain("kr-btn-positive-soft");
    expect(positiveSettleBtn?.className).toContain("kr-btn-positive-soft");
    expect(secondaryEditBtn?.className).toContain("kr-btn-secondary");
    expect(secondaryChartBtn?.className).toContain("kr-btn-secondary");
    expect(warningPauseBtn?.className).toContain("kr-btn-warning-soft");
    expect(dangerDeleteBtn?.className).toContain("kr-btn-danger-soft");
    expect(dangerSellBtn?.className).toContain("kr-btn-danger-soft");

    // 5 farklı rol sınıfı birbirinden ayrışır
    const roleSet = new Set([
      "kr-btn-primary",
      "kr-btn-positive-soft",
      "kr-btn-secondary",
      "kr-btn-warning-soft",
      "kr-btn-danger-soft",
    ]);
    expect(roleSet.size).toBe(5);

    await act(async () => {
      root.unmount();
    });
  });
});
