// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyBesContractOpeningBalanceToState } from "@/components/dashboard/besPortfolioWrites";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { BesOpeningBalanceForm } from "@/components/portfolio/BesOpeningBalanceForm";
import { createBesContract } from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function setInput(el: HTMLInputElement, value: string) {
  const proto = Object.getPrototypeOf(el) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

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

function makeContract() {
  return createBesContract({
    id: "bes-ghi-1",
    provider: "Garanti BBVA Emeklilik",
    label: "Garanti Bireysel",
    startDate: "2023-01-01",
    funds: [{ symbol: "GEH", weightPercent: "100" }],
    stateContributionMode: "FUND_UNIT",
    stateSymbol: "GHI",
    recurringPlan: {
      enabled: true,
      paused: false,
      amountTry: "5000",
      dayOfMonth: 10,
      paymentMethod: "BANK_ACCOUNT",
    },
  });
}

describe("BES Mevcut Bakiye — Devlet Katkısı BEFAS Fiyatı, Poka-Yoke ve REPLACE", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("GHI devlet katkısı için BEFAS birim fiyatı 0.11 verildiğinde gerçek pay adedini (297300.000000) hesaplar", () => {
    const contract = makeContract();
    const state = applyBesContractOpeningBalanceToState(
      { ...createDefaultState(), besContracts: [contract], holdings: [] },
      {
        contract,
        asOfDate: "2026-12-06",
        participantBalanceTry: "50000.00",
        stateContributionBalanceTry: "32703.00",
        unitPricesBySymbol: { GEH: "5.00", GHI: "0.11" },
      },
    );

    const stateHolding = state.holdings.find((h) => h.besContractId === contract.id && h.isBesStateContribution);
    expect(stateHolding).toMatchObject({
      symbol: "GHI",
      quantity: "297300.000000",
      marketValueTry: "32703.00",
      costTry: "32703.00",
      unitPrice: "0.110000",
    });
  });

  it("GHI birim fiyatı bulunamadığında Poka-Yoke olarak BES-DK sembolüyle tutar bazlı kayıt açar", () => {
    const contract = makeContract();
    const state = applyBesContractOpeningBalanceToState(
      { ...createDefaultState(), besContracts: [contract], holdings: [] },
      {
        contract,
        asOfDate: "2026-12-06",
        participantBalanceTry: "50000.00",
        stateContributionBalanceTry: "32703.00",
        unitPricesBySymbol: { GEH: "5.00" },
      },
    );

    const stateHolding = state.holdings.find((h) => h.besContractId === contract.id && h.isBesStateContribution);
    expect(stateHolding).toMatchObject({
      symbol: "BES-DK",
      quantity: "1.000000",
      marketValueTry: "32703.00",
      costTry: "32703.00",
    });
    expect(state.holdings.some((h) => h.symbol === "GHI")).toBe(false);
  });

  it("aynı sözleşmeye Mevcut Bakiye iki kez girildiğinde fon ve devlet katkısı ikiye katlanmaz (REPLACE)", () => {
    const contract = makeContract();
    let state: StoredAppState = { ...createDefaultState(), besContracts: [contract], holdings: [] };

    // İlk kayıt (fiyatsız devlet katkısı -> BES-DK)
    state = applyBesContractOpeningBalanceToState(state, {
      contract,
      asOfDate: "2026-12-01",
      participantBalanceTry: "40000.00",
      stateContributionBalanceTry: "12000.00",
      unitPricesBySymbol: { GEH: "4.00" },
    });
    expect(state.holdings.find((h) => h.symbol === "GEH")?.quantity).toBe("10000.000000");
    expect(state.holdings.find((h) => h.isBesStateContribution)?.symbol).toBe("BES-DK");

    // İkinci kayıt (güncel tutar + GHI fiyatı -> REPLACE, çift kayıt yok)
    state = applyBesContractOpeningBalanceToState(state, {
      contract,
      asOfDate: "2026-12-06",
      participantBalanceTry: "60000.00",
      stateContributionBalanceTry: "32703.00",
      unitPricesBySymbol: { GEH: "5.00", GHI: "0.11" },
    });

    const contractHoldings = state.holdings.filter((h) => h.besContractId === contract.id);
    expect(contractHoldings).toHaveLength(2);
    expect(contractHoldings.find((h) => h.symbol === "GEH")).toMatchObject({
      quantity: "12000.000000",
      marketValueTry: "60000.00",
      costTry: "60000.00",
    });
    expect(contractHoldings.find((h) => h.isBesStateContribution)).toMatchObject({
      symbol: "GHI",
      quantity: "297300.000000",
      marketValueTry: "32703.00",
      costTry: "32703.00",
    });
  });

  it("BesOpeningBalanceForm içinde GHI girildiğinde BEFAS fiyatını otomatik çeker ve unitPricesBySymbol.GHI olarak gönderir", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/market-prices") {
        return {
          ok: true,
          json: async () => ({
            assets: [{ symbol: "GEH", market: "BEFAS", lastPrice: "5.00" }],
          }),
        };
      }
      if (url.includes("symbol=GHI") && url.includes("market=BEFAS")) {
        return {
          ok: true,
          json: async () => ({ found: true, asset: { lastPrice: "0.11" } }),
        };
      }
      return { ok: false, status: 404, json: async () => ({ found: false, assets: [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const onSaveOpening = vi.fn();
    const contract = createBesContract({
      ...makeContract(),
      stateSymbol: undefined,
      stateContributionMode: "AMOUNT_ONLY",
    });

    const { root } = await mount(
      createElement(BesOpeningBalanceForm, { contract, onSaveOpening }),
    );

    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-opening-participant-total"), "50000");
      getEl<HTMLInputElement>("bes-opening-include-state").click();
    });
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-opening-state-amount"), "32703");
      setInput(getEl<HTMLInputElement>("bes-opening-state-symbol"), "ghi");
    });

    // 300ms debounce sonrası BEFAS autofill çalışmalı
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(getEl<HTMLInputElement>("bes-opening-state-price").value).toBe("0.11");

    // Sembol değiştiğinde önceki fiyat temizlenmeli, tekrar GHI yazılınca submit öncesi lookup çalışmalı
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-opening-state-symbol"), "AGK");
    });
    expect(getEl<HTMLInputElement>("bes-opening-state-price").value).toBe("");

    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-opening-state-symbol"), "GHI");
    });
    // Debounce beklemeden doğrudan submit edilse bile collectUnitPricesForSymbols ile GHI fiyatı eklenmeli
    await act(async () => {
      getEl<HTMLButtonElement>("bes-opening-submit").click();
      await Promise.resolve();
    });

    expect(onSaveOpening).toHaveBeenCalledTimes(1);
    const payload = onSaveOpening.mock.calls[0][0] as {
      stateSymbol?: string;
      unitPricesBySymbol?: Record<string, string>;
    };
    expect(payload.stateSymbol).toBe("GHI");
    expect(payload.unitPricesBySymbol?.GHI).toBe("0.11");
    expect(payload.unitPricesBySymbol?.GEH).toBe("5");

    await act(async () => {
      root.unmount();
    });
  });
});
