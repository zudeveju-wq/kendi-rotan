// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyBesContractOpeningBalanceToState,
  applyBesContractStateContributionUpdateToState,
} from "@/components/dashboard/besPortfolioWrites";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { sanitizeBesSettings } from "@/components/dashboard/recordSanitizers";
import { BesContractCard, visibleBesContractFunds } from "@/components/portfolio/BesContractCard";
import { BesContractDetailSheet } from "@/components/portfolio/BesContractDetailSheet";
import { BesContractForm } from "@/components/portfolio/BesContractForm";
import { BesOpeningBalanceForm } from "@/components/portfolio/BesOpeningBalanceForm";
import { BesStateContributionUpdateForm } from "@/components/portfolio/BesStateContributionUpdateForm";
import { getStateFundSuggestionsForProvider } from "@/components/portfolio/besStateFundSuggestions";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  calculateBesContractReturn,
  createBesContract,
  type BesContract,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function setInput(el: HTMLInputElement, value: string) {
  const proto = Object.getPrototypeOf(el) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const mountedRoots: Root[] = [];

function mount(node: ReactNode): { root: Root; host: HTMLDivElement } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push(root);
  act(() => {
    root.render(node);
  });
  return { root, host };
}

function makeContract(overrides: Partial<BesContract> = {}): BesContract {
  return createBesContract({
    id: "bes-test-1",
    provider: "Garanti BBVA Emeklilik",
    label: "Bireysel Emeklilik",
    startDate: "2022-01-01",
    funds: [{ symbol: "GEH", weightPercent: "100" }],
    recurringPlan: {
      enabled: false,
      paused: false,
      amountTry: "0",
      dayOfMonth: 1,
      paymentMethod: "BANK_ACCOUNT",
    },
    ...overrides,
  });
}

describe("BES Devlet Katkısı, Gerçek Anapara/Getiri, Valör ve 2026 Göçü", () => {
  afterEach(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      for (const root of mountedRoots.splice(0)) {
        root.unmount();
      }
    });
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("4 kutulu anapara/getiri hesabında opsiyonel alanlar boşken geriye dönük davranışı korur, doluyken decimal.js ile gerçek getiri hesaplar", () => {
    const contract = makeContract();
    let state: StoredAppState = { ...createDefaultState(), besContracts: [contract], holdings: [] };

    // Opsiyonel anapara alanları boşken
    state = applyBesContractOpeningBalanceToState(state, {
      contract,
      asOfDate: "2026-12-10",
      participantBalanceTry: "100000.00",
      stateContributionBalanceTry: "0.00",
    });
    expect(state.besContracts?.[0]?.participantPrincipalTry).toBeUndefined();
    expect(state.holdings.find((h) => h.symbol === "GEH")?.costTry).toBe("100000.00");
    expect(state.holdings.some((h) => h.isBesStateContribution)).toBe(false);
    expect(calculateBesContractReturn("100000.00", undefined)).toBeNull();

    // Opsiyonel anapara alanları doluyken
    state = applyBesContractOpeningBalanceToState(state, {
      contract,
      asOfDate: "2026-12-10",
      participantBalanceTry: "125000.50",
      participantPrincipalTry: "100000.00",
      stateContributionBalanceTry: "30000.00",
      statePrincipalTry: "25000.00",
      trackStateWithBefas: false,
    });
    const updated = state.besContracts![0]!;
    expect(updated.participantPrincipalTry).toBe("100000.00");
    expect(updated.statePrincipalTry).toBe("25000.00");
    expect(state.holdings.find((h) => h.symbol === "GEH")?.costTry).toBe("100000.00");
    expect(state.holdings.find((h) => h.isBesStateContribution)?.costTry).toBe("25000.00");

    expect(calculateBesContractReturn("125000.50", updated.participantPrincipalTry)).toEqual({
      currentTry: "125000.50",
      principalTry: "100000.00",
      returnTry: "25000.50",
      returnPct: "25.00",
    });
    expect(calculateBesContractReturn("30000.00", updated.statePrincipalTry)).toEqual({
      currentTry: "30000.00",
      principalTry: "25000.00",
      returnTry: "5000.00",
      returnPct: "20.00",
    });
  });

  it("BesOpeningBalanceForm 4 kutuyu sunar, BEFAS takibi varsayılan kapalı gelir ve açılınca şirket öneri çipi tek tıkla seçilir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ assets: [] }) })));
    const onSaveOpening = vi.fn();
    const contract = makeContract({ provider: "AgeSA" });
    const { host } = mount(
      createElement(BesOpeningBalanceForm, { contract, onSaveOpening }),
    );

    expect(host.querySelector('[data-testid="bes-opening-participant-total"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="bes-opening-participant-principal"]')).not.toBeNull();
    const stateAmountEl = host.querySelector('[data-testid="bes-opening-state-amount"]') as HTMLInputElement;
    expect(stateAmountEl.value).toBe("0");
    expect(host.querySelector('[data-testid="bes-opening-state-principal"]')).not.toBeNull();

    const befasToggle = host.querySelector('[data-testid="bes-opening-include-state"]') as HTMLInputElement;
    expect(befasToggle.checked).toBe(false);
    expect(host.querySelector('[data-testid="bes-opening-state-symbol"]')).toBeNull();

    await act(async () => {
      befasToggle.click();
    });
    expect(host.querySelector('[data-testid="bes-opening-state-symbol"]')).not.toBeNull();
    const agkChip = host.querySelector('[data-testid="bes-opening-state-suggestion-AGK"]') as HTMLButtonElement;
    expect(agkChip).not.toBeNull();

    await act(async () => {
      agkChip.click();
      setInput(host.querySelector('[data-testid="bes-opening-participant-total"]') as HTMLInputElement, "80000");
      setInput(host.querySelector('[data-testid="bes-opening-participant-principal"]') as HTMLInputElement, "60000");
      setInput(stateAmountEl, "24000");
      setInput(host.querySelector('[data-testid="bes-opening-state-principal"]') as HTMLInputElement, "20000");
      setInput(host.querySelector('[data-testid="bes-opening-state-price"]') as HTMLInputElement, "1.50");
    });

    await act(async () => {
      (host.querySelector('[data-testid="bes-opening-submit"]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSaveOpening).toHaveBeenCalledWith(
      expect.objectContaining({
        participantBalanceTry: "80000.00",
        participantPrincipalTry: "60000.00",
        stateContributionBalanceTry: "24000.00",
        statePrincipalTry: "20000.00",
        trackStateWithBefas: true,
        stateSymbol: "AGK",
      }),
    );
  });

  it("bağımsız Devlet Katkısı Güncelle akışı katılımcı fonlarına dokunmadan sadece devlet katkısını günceller", async () => {
    expect(getStateFundSuggestionsForProvider("Garanti BBVA Emeklilik")).toEqual(["GHI", "GHK"]);
    expect(getStateFundSuggestionsForProvider("Türkiye Hayat Emeklilik")).toEqual(["TGE", "HGH"]);
    expect(getStateFundSuggestionsForProvider("NN Hayat")).toEqual(["HED"]);

    const contract = makeContract();
    let state: StoredAppState = applyBesContractOpeningBalanceToState(
      { ...createDefaultState(), besContracts: [contract], holdings: [] },
      {
        contract,
        asOfDate: "2026-12-01",
        participantBalanceTry: "95000.00",
        stateContributionBalanceTry: "10000.00",
      },
    );

    state = applyBesContractStateContributionUpdateToState(state, {
      contractId: contract.id,
      asOfDate: "2026-12-10",
      stateContributionBalanceTry: "18500.00",
      statePrincipalTry: "15000.00",
      trackWithBefas: false,
    });

    expect(state.holdings.find((h) => h.symbol === "GEH")?.marketValueTry).toBe("95000.00");
    const stateHolding = state.holdings.find((h) => h.isBesStateContribution);
    expect(stateHolding).toMatchObject({
      symbol: "BES-DK",
      marketValueTry: "18500.00",
      costTry: "15000.00",
    });

    const onSaveStateUpdate = vi.fn();
    const { host } = mount(
      createElement(BesStateContributionUpdateForm, {
        contract,
        currentStateTry: "18500.00",
        onSaveStateUpdate,
      }),
    );
    const toggle = host.querySelector('[data-testid="bes-state-update-include-state"]') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    await act(async () => {
      setInput(host.querySelector('[data-testid="bes-state-update-state-amount"]') as HTMLInputElement, "22000");
      setInput(host.querySelector('[data-testid="bes-state-update-state-principal"]') as HTMLInputElement, "18000");
    });
    await act(async () => {
      (host.querySelector('[data-testid="bes-state-update-submit"]') as HTMLButtonElement).click();
    });
    expect(onSaveStateUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stateContributionBalanceTry: "22000.00",
        statePrincipalTry: "18000.00",
        trackWithBefas: false,
        stateSymbol: null,
      }),
    );
  });

  it("valörde bekleyen ödeme > 0 ise kartta ve detayda ayrı satırda görünür, 0 iken gizlenir ve gizlilik modunda maskelenir", () => {
    const withPending = makeContract({
      participantPrincipalTry: "100000.00",
      statePrincipalTry: "20000.00",
      pendingContributionTry: "44500.00",
    });
    const withoutPending = makeContract({ id: "bes-no-pending" });

    const { host: cardHost } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(BesContractCard, {
          contract: withPending,
          asOfDate: "2026-12-10",
          balances: { participantTry: "120000.00", stateTry: "25000.00", totalTry: "145000.00" },
          pendingItems: [],
          onOpenDetail: vi.fn(),
        }),
      ),
    );
    expect(cardHost.querySelector(`[data-testid="bes-card-pending-amount-${withPending.id}"]`)?.textContent).toContain("44.500,00");
    expect(cardHost.querySelector(`[data-testid="bes-card-return-${withPending.id}"]`)?.textContent).toContain("20.000,00");

    // Gizlilik modu aktifken **** maskeleme
    const { host: maskedHost } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(BesContractCard, {
          contract: withPending,
          asOfDate: "2026-12-10",
          balances: { participantTry: "120000.00", stateTry: "25000.00", totalTry: "145000.00" },
          pendingItems: [],
          onOpenDetail: vi.fn(),
        }),
      ),
    );
    expect(maskedHost.querySelector(`[data-testid="bes-card-pending-amount-${withPending.id}"]`)?.textContent).toContain("****");
    expect(maskedHost.querySelector(`[data-testid="bes-card-pending-amount-${withPending.id}"]`)?.textContent).not.toContain("44.500");

    // Pending 0 iken satır gizli
    const { host: emptyHost } = mount(
      createElement(BesContractCard, {
        contract: withoutPending,
        asOfDate: "2026-12-10",
        balances: { participantTry: "120000.00", stateTry: "25000.00", totalTry: "145000.00" },
        pendingItems: [],
        onOpenDetail: vi.fn(),
      }),
    );
    expect(emptyHost.querySelector(`[data-testid="bes-card-pending-amount-${withoutPending.id}"]`)).toBeNull();

    // Detay çekmecesinde de valör + gerçek getiriler görünür
    mount(
      createElement(BesContractDetailSheet, {
        contract: withPending,
        asOfDate: "2026-12-10",
        balances: { participantTry: "120000.00", stateTry: "25000.00", totalTry: "145000.00" },
        pendingItems: [],
        onClose: vi.fn(),
        onEdit: vi.fn(),
        onDelete: vi.fn(),
        onTogglePause: vi.fn(),
        onOpenOpening: vi.fn(),
        onOpenStateUpdate: vi.fn(),
        onOpenExtra: vi.fn(),
        onOpenAllocation: vi.fn(),
        onSettlePending: vi.fn(),
      }),
    );
    const detail = document.body.querySelector('[data-testid="bes-contract-detail-sheet"]');
    expect(detail?.querySelector(`[data-testid="bes-detail-pending-amount-${withPending.id}"]`)?.textContent).toContain("44.500,00");
    expect(detail?.querySelector('[data-testid="bes-detail-participant-return"]')?.textContent).toContain("20.000,00");
    expect(detail?.querySelector('[data-testid="bes-detail-state-return"]')?.textContent).toContain("5.000,00");
  });

  it("240030 -> 396360 2026 göçünü uygular, özel kullanıcı değerini korur", () => {
    expect(sanitizeBesSettings({ annualGrossMinimumWage: "240030" }).annualGrossMinimumWage).toBe(BES_2026_ANNUAL_GROSS_MIN_WAGE);
    expect(sanitizeBesSettings({ annualGrossMinimumWage: "240030.00" }).annualGrossMinimumWage).toBe("396360.00");
    expect(sanitizeBesSettings({ annualGrossMinimumWage: "0" }).annualGrossMinimumWage).toBe("396360.00");
    expect(sanitizeBesSettings({ annualGrossMinimumWage: "480000" }).annualGrossMinimumWage).toBe("480000.00");

    const legacy = { ...createDefaultState(), besSettings: { tenureYears: "3", isRetired: false, annualGrossMinimumWage: "240030" } };
    const migrated = parseStoredAppState(JSON.stringify(legacy), createDefaultState());
    expect(migrated?.besSettings?.annualGrossMinimumWage).toBe("396360.00");
  });

  it("yuvarlandığında %0 olan (< %0,5) artık fonları toplamı bozmadan listeden gizler, edit modunda korur", () => {
    const contract = makeContract({
      funds: [
        { symbol: "AET", weightPercent: "99.98" },
        { symbol: "LKT", weightPercent: "0.02" },
      ],
    });
    expect(visibleBesContractFunds(contract.funds).map((f) => f.symbol)).toEqual(["AET"]);

    mount(
      createElement(BesContractDetailSheet, {
        contract,
        asOfDate: "2026-12-10",
        balances: { participantTry: "100000.00", stateTry: "0.00", totalTry: "100000.00" },
        pendingItems: [],
        onClose: vi.fn(),
        onEdit: vi.fn(),
        onDelete: vi.fn(),
        onTogglePause: vi.fn(),
        onOpenOpening: vi.fn(),
        onOpenExtra: vi.fn(),
        onOpenAllocation: vi.fn(),
        onSettlePending: vi.fn(),
      }),
    );
    const detail = document.body.querySelector('[data-testid="bes-contract-detail-sheet"]');
    expect(detail?.textContent).toContain("AET %100");
    expect(detail?.textContent).not.toContain("LKT");
    expect(detail?.textContent).toContain("100.000,00");

    // Edit modunda tüm satırlar yönetilebilir
    const { host: editHost } = mount(
      createElement(BesContractForm, { initialContract: contract, onSubmit: vi.fn() }),
    );
    const sym0 = (editHost.querySelector('[data-testid="bes-contract-fund-symbol-0"]') as HTMLInputElement).value;
    const sym1 = (editHost.querySelector('[data-testid="bes-contract-fund-symbol-1"]') as HTMLInputElement).value;
    expect([sym0, sym1]).toEqual(["AET", "LKT"]);
  });
});
