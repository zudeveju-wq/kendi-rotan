// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { PortfolioManagerCard } from "@/components/portfolio/PortfolioManagerCard";
import { buildFundFilterBuckets } from "@/components/portfolio/FundContractFilterBar";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { createBesContract, formatMoney, PRIVACY_MASK, type BesContract } from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function getEl<T extends HTMLElement>(testId: string): T {
  const found = document.querySelector(`[data-testid="${testId}"]`);
  if (!found) throw new Error(`${testId} bulunamadı`);
  return found as T;
}

async function mount(node: ReactNode): Promise<{ root: Root; host: HTMLDivElement }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root, host };
}

function makeContract(id: string, provider: string, label: string, symbol: string): BesContract {
  return createBesContract({
    id,
    provider,
    label,
    startDate: "2024-01-15",
    funds: [{ symbol, weightPercent: "100" }],
    recurringPlan: {
      enabled: false,
      amountTry: "5000",
      dayOfMonth: 15,
      paymentMethod: "BANK_ACCOUNT",
    },
  });
}

function makeFundHolding(overrides: Partial<HoldingRecord> & { id: string; symbol: string }): HoldingRecord {
  return {
    name: overrides.symbol,
    assetClass: "FUND",
    currency: "TRY",
    quantity: "100",
    marketValueTry: "10000.00",
    costTry: "8000.00",
    ...overrides,
  };
}

const AGESA_CONTRACT = makeContract("bes-agesa", "AgeSA", "Bireysel", "AEY");
const GARANTI_CONTRACT = makeContract("bes-garanti", "Garanti BBVA Emeklilik", "Sözleşme #2", "GEH");

const MIXED_HOLDINGS: HoldingRecord[] = [
  makeFundHolding({
    id: "tefas-aft",
    symbol: "AFT",
    name: "Ak Portföy Yeni Teknolojiler",
    marketValueTry: "15000.00",
    costTry: "12000.00",
  }),
  makeFundHolding({
    id: "bes-aey",
    symbol: "AEY",
    name: "AgeSA Hisse",
    subType: "EMEKLILIK",
    besContractId: AGESA_CONTRACT.id,
    marketValueTry: "1000.10",
    costTry: "900.00",
  }),
  makeFundHolding({
    id: "bes-aet",
    symbol: "AET",
    name: "AgeSA Altın",
    subType: "EMEKLILIK",
    besContractId: AGESA_CONTRACT.id,
    marketValueTry: "2000.20",
    costTry: "1800.00",
  }),
  makeFundHolding({
    id: "bes-geh",
    symbol: "GEH",
    name: "Garanti Hisse",
    subType: "EMEKLILIK",
    besContractId: GARANTI_CONTRACT.id,
    marketValueTry: "8500.50",
    costTry: "7000.00",
  }),
];

function renderPortfolio(
  holdings: HoldingRecord[],
  besContracts: readonly BesContract[],
  defaultPrivate = false,
) {
  return createElement(
    PrivacyProvider,
    { defaultPrivate },
    createElement(PortfolioManagerCard, {
      holdings,
      usdTryRate: "38.00",
      besContracts,
      onRemoveHolding: vi.fn(),
      onUpdateHolding: vi.fn(),
    }),
  );
}

describe("Fon sözleşme filtre çipleri", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("iki BES sözleşmesi ve bir TEFAS fonu varken çipleri gösterir, sözleşme filtresi ve decimal.js ara toplamını doğru çalıştırır", async () => {
    const { root } = await mount(
      renderPortfolio(MIXED_HOLDINGS, [AGESA_CONTRACT, GARANTI_CONTRACT]),
    );

    await act(async () => {
      getEl<HTMLButtonElement>("category-group-toggle-FUND").click();
    });

    const allChip = getEl<HTMLButtonElement>("fund-filter-chip-all");
    const tefasChip = getEl<HTMLButtonElement>("fund-filter-chip-TEFAS");
    const agesaChip = getEl<HTMLButtonElement>(`fund-filter-chip-contract:${AGESA_CONTRACT.id}`);
    const garantiChip = getEl<HTMLButtonElement>(`fund-filter-chip-contract:${GARANTI_CONTRACT.id}`);

    expect(allChip.textContent).toContain("Tümü (4)");
    expect(allChip.getAttribute("aria-pressed")).toBe("true");
    expect(tefasChip.textContent).toContain("TEFAS (1)");
    expect(agesaChip.textContent).toContain("AgeSA · Bireysel (2)");
    expect(garantiChip.textContent).toContain("Garanti BBVA Emeklilik · Sözleşme #2 (1)");
    expect(document.querySelector('[data-testid="fund-filter-subtotal"]')).toBeNull();

    // AgeSA sözleşme çipine tıkla
    await act(async () => {
      agesaChip.click();
    });

    // Akordeon açık kalmalı ve yalnızca AgeSA fonları görünmeli
    expect(getEl("category-group-toggle-FUND").getAttribute("aria-expanded")).toBe("true");
    expect(agesaChip.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-testid="holding-row-bes-aey"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-bes-aet"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-tefas-aft"]')).toBeNull();
    expect(document.querySelector('[data-testid="holding-row-bes-geh"]')).toBeNull();

    // decimal.js ara toplamı: 1000.10 + 2000.20 = 3000.30
    const subtotal = getEl("fund-filter-subtotal");
    expect(subtotal.textContent).toContain(formatMoney("3000.30", "TRY", false));

    // Tümü çipine dön
    await act(async () => {
      allChip.click();
    });

    expect(allChip.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-testid="fund-filter-subtotal"]')).toBeNull();
    expect(document.querySelector('[data-testid="holding-row-tefas-aft"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-bes-aey"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-bes-aet"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-bes-geh"]')).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
  });

  it("gizlilik modu açıkken seçili grup ara toplamını **** ile maskeler", async () => {
    const { root } = await mount(
      renderPortfolio(MIXED_HOLDINGS, [AGESA_CONTRACT, GARANTI_CONTRACT], true),
    );

    await act(async () => {
      getEl<HTMLButtonElement>("category-group-toggle-FUND").click();
    });

    const agesaChip = getEl<HTMLButtonElement>(`fund-filter-chip-contract:${AGESA_CONTRACT.id}`);
    await act(async () => {
      agesaChip.click();
    });

    const subtotal = getEl("fund-filter-subtotal");
    expect(subtotal.textContent).toContain(PRIVACY_MASK);
    expect(subtotal.textContent).not.toContain("3.000");
    expect(subtotal.querySelector('[data-privacy-masked="true"]')).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
  });

  it("yalnızca tek grup varken çip şeridini hiç render etmez", async () => {
    const onlyTefas = [
      makeFundHolding({ id: "tefas-1", symbol: "AFT", marketValueTry: "5000.00" }),
      makeFundHolding({ id: "tefas-2", symbol: "YAY", marketValueTry: "6000.00" }),
    ];

    const { root } = await mount(renderPortfolio(onlyTefas, [AGESA_CONTRACT]));
    await act(async () => {
      getEl<HTMLButtonElement>("category-group-toggle-FUND").click();
    });
    expect(document.querySelector('[data-testid="fund-filter-bar"]')).toBeNull();
    expect(document.querySelector('[data-testid="fund-filter-chip-all"]')).toBeNull();
    expect(document.querySelector('[data-testid="holding-row-tefas-1"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-tefas-2"]')).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
  });

  it("sözleşme silindiğinde seçili filtreyi güvenli biçimde Tümü durumuna döndürür ve eşleşmeyen BES fonlarını Diğer BES altında toplar", async () => {
    const buckets = buildFundFilterBuckets(
      [
        makeFundHolding({ id: "t1", symbol: "AFT", marketValueTry: "1000.00" }),
        makeFundHolding({ id: "b1", symbol: "OLD", subType: "EMEKLILIK", marketValueTry: "2500.75" }),
      ],
      [],
    );
    expect(buckets.map((b) => b.key)).toEqual(["TEFAS", "BES_OTHER"]);
    expect(buckets[1]?.label).toBe("Diğer BES");
    expect(buckets[1]?.totalValueTry).toBe("2500.75");

    const { root } = await mount(
      renderPortfolio(MIXED_HOLDINGS, [AGESA_CONTRACT, GARANTI_CONTRACT]),
    );

    await act(async () => {
      getEl<HTMLButtonElement>("category-group-toggle-FUND").click();
    });

    await act(async () => {
      getEl<HTMLButtonElement>(`fund-filter-chip-contract:${GARANTI_CONTRACT.id}`).click();
    });
    expect(document.querySelector('[data-testid="holding-row-bes-geh"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-tefas-aft"]')).toBeNull();

    // Garanti sözleşmesi ve fonu kaldırılınca güvenli biçimde Tümü'ne dönmeli
    const remainingHoldings = MIXED_HOLDINGS.filter((h) => h.besContractId !== GARANTI_CONTRACT.id);
    await act(async () => {
      root.render(renderPortfolio(remainingHoldings, [AGESA_CONTRACT]));
    });

    expect(getEl("fund-filter-chip-all").getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-testid="holding-row-tefas-aft"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="holding-row-bes-aey"]')).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
  });
});
