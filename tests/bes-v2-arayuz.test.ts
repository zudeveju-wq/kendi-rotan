// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { createDefaultState, STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { BesContractsSection } from "@/components/portfolio/BesContractsSection";
import { pickBesActions } from "@/components/portfolio/besUiHelpers";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { createBesContract, createExtraBesContribution, PRIVACY_MASK } from "@/core/finance";

vi.mock("lightweight-charts", () => ({
  createChart: () => ({
    addSeries: () => ({ setData: () => {}, applyOptions: () => {} }),
    applyOptions: () => {},
    timeScale: () => ({ fitContent: () => {}, setVisibleRange: () => {} }),
    subscribeCrosshairMove: () => {},
    unsubscribeCrosshairMove: () => {},
    remove: () => {},
  }),
  AreaSeries: "AreaSeries", LineSeries: "LineSeries", CandlestickSeries: "CandlestickSeries",
  ColorType: { Solid: "solid" }, CrosshairMode: { Normal: 0 },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function setInput(el: HTMLInputElement | HTMLSelectElement, value: string) {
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

function BesLiveHarness({ defaultPrivate = false }: { defaultPrivate?: boolean }) {
  const store = usePortfolioStore();
  return createElement(
    PrivacyProvider,
    { defaultPrivate },
    createElement(BesContractsSection, {
      contracts: store.state.besContracts ?? [],
      pendingContributions: store.state.besPendingContributions ?? [],
      holdings: store.state.holdings,
      besSettings: store.besSettings,
      actions: pickBesActions(store),
      asOfDate: "2026-12-06",
    }),
    createElement(
      "output",
      { "data-testid": "bes-holdings-out" },
      JSON.stringify(store.state.holdings.filter((h) => h.besContractId)),
    ),
  );
}

describe("BES V2 — Adım 2: Sade Sözleşme Bazlı Arayüz ve Entegrasyon", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
    localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ found: false, assets: [] }) })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("sözleşme ekleme, ay/tarih senkronu, pasif buton koruması, mevcut bakiye (BEFAS yokken kilitlemeden) ve blokaj işleme akışını yürütür", async () => {
    const { root } = await mount(createElement(BesLiveHarness));
    expect(document.querySelector('[data-testid="bes-contracts-empty"]')).not.toBeNull();

    // 1. Sözleşme Ekle modalını aç
    await act(async () => {
      getEl<HTMLButtonElement>("bes-add-contract-button").click();
    });
    const submitBtn = getEl<HTMLButtonElement>("bes-contract-submit");
    expect(submitBtn.disabled).toBe(true);
    expect(document.querySelector('[data-testid="bes-contract-validation-hint"]')).toBeNull();

    // Etiket, süre (40 ay -> %15 hak ediş), fon (AEY %100), düzenli ödeme (4500 TL)
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-contract-label"), "Bireysel");
      setInput(getEl<HTMLInputElement>("bes-contract-tenure-months"), "40");
      setInput(getEl<HTMLInputElement>("bes-contract-fund-symbol-0"), "AEY");
      setInput(getEl<HTMLInputElement>("bes-contract-recurring-amount"), "4500");
    });
    expect(getEl<HTMLInputElement>("bes-contract-start-date").value).not.toBe("");
    expect(getEl<HTMLButtonElement>("bes-contract-submit").disabled).toBe(false);

    await act(async () => {
      getEl<HTMLButtonElement>("bes-contract-submit").click();
    });

    expect(getEl("bes-section-feedback").className).toContain("kr-alert-success");
    const card = document.querySelector('[data-testid^="bes-contract-card-"]');
    expect(card).not.toBeNull();
    const contractId = card!.getAttribute("data-testid")!.replace("bes-contract-card-", "");
    expect(card!.textContent).toContain("AgeSA · Bireysel");
    expect(card!.textContent).toContain("40 ay sistemde");
    expect(card!.textContent).toContain("Hak Ediş %15");

    // 2. Detay çekmecesini aç ve düzenli ödemeyi dondur / aktif et
    await act(async () => {
      getEl<HTMLButtonElement>(`bes-contract-open-${contractId}`).click();
    });
    const pauseBtn = getEl<HTMLButtonElement>(`bes-toggle-pause-${contractId}`);
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    await act(async () => {
      pauseBtn.click();
    });
    expect(getEl(`bes-toggle-pause-${contractId}`).getAttribute("aria-pressed")).toBe("true");
    expect(getEl("bes-contract-detail-sheet").textContent).toContain("Donduruldu");

    // 3. Mevcut Bakiye gir: BEFAS fiyatı yokken bile kilitlemez, devlet katkısı varsayılan kapalı
    await act(async () => {
      getEl<HTMLButtonElement>(`bes-action-opening-${contractId}`).click();
    });
    const stateCheck = getEl<HTMLInputElement>("bes-opening-include-state");
    expect(stateCheck.checked).toBe(false);
    expect(getEl<HTMLButtonElement>("bes-opening-submit").disabled).toBe(true);

    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-opening-participant-total"), "25000");
    });
    expect(getEl<HTMLButtonElement>("bes-opening-submit").disabled).toBe(false);
    await act(async () => {
      stateCheck.click();
      setInput(getEl<HTMLInputElement>("bes-opening-state-amount"), "");
    });
    // Devlet katkısı tutarı boş bırakılırsa buton pasif olmalı
    expect(getEl<HTMLButtonElement>("bes-opening-submit").disabled).toBe(true);
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-opening-state-amount"), "7500");
    });
    expect(getEl<HTMLButtonElement>("bes-opening-submit").disabled).toBe(false);
    await act(async () => {
      getEl<HTMLButtonElement>("bes-opening-submit").click();
    });

    expect(getEl("bes-opening-success").className).toContain("kr-alert-success");
    expect(getEl<HTMLInputElement>("bes-opening-participant-total").value).toBe("");
    const savedHoldings = JSON.parse(getEl("bes-holdings-out").textContent || "[]") as Array<{ symbol: string; marketValueTry: string; isBesStateContribution?: boolean }>;
    expect(savedHoldings.some((h) => h.symbol === "AEY" && h.marketValueTry === "25000.00")).toBe(true);
    expect(savedHoldings.some((h) => h.isBesStateContribution && h.marketValueTry === "7500.00")).toBe(true);

    // Modalı kapat, BES detay çekmecesini aç ve Ek Ödeme -> Blokaj -> Fona Geçti (Şimdi İşle) test et
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-testid="bes-modal-opening-close"]')?.click(); });
    await act(async () => { getEl<HTMLButtonElement>(`bes-contract-open-${contractId}`).click(); });
    await act(async () => { getEl<HTMLButtonElement>(`bes-action-extra-${contractId}`).click(); });
    await act(async () => { setInput(getEl<HTMLInputElement>("bes-extra-amount"), "5000"); });
    await act(async () => { getEl<HTMLButtonElement>("bes-extra-submit").click(); });
    expect(getEl("bes-extra-success").className).toContain("kr-alert-success");
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-testid="bes-modal-extra-close"]')?.click(); });
    await act(async () => { getEl<HTMLButtonElement>(`bes-contract-open-${contractId}`).click(); });

    const settleBtn = document.querySelector<HTMLButtonElement>('[data-testid^="bes-settle-"]');
    expect(settleBtn).not.toBeNull();
    expect(document.body.textContent).toContain("5.000,00 TL blokajda");
    await act(async () => {
      settleBtn!.click();
    });
    expect(document.querySelector('[data-testid^="bes-settle-"]')).toBeNull();
    expect(getEl("bes-section-feedback").textContent).toContain("fona işlendi");

    await act(async () => {
      root.unmount();
    });
  });

  it("Fon Dağılımını Değiştir modalı FUTURE_ONLY ve REBALANCE_CONTRACT seçeneklerini izole uygular", async () => {
    const c1 = createBesContract({
      id: "c-agesa",
      provider: "AgeSA",
      label: "Sözleşme #1",
      startDate: "2022-01-01",
      funds: [{ symbol: "AEY", weightPercent: "100" }],
      recurringPlan: { enabled: true, paused: false, amountTry: "3000", dayOfMonth: 10, paymentMethod: "BANK_ACCOUNT" },
    });
    const c2 = createBesContract({
      id: "c-garanti",
      provider: "Garanti BBVA Emeklilik",
      label: "Sözleşme #2",
      startDate: "2021-01-01",
      funds: [{ symbol: "GEH", weightPercent: "100" }],
      recurringPlan: { enabled: true, paused: false, amountTry: "2000", dayOfMonth: 15, paymentMethod: "CREDIT_CARD" },
    });
    const seed = {
      ...createDefaultState(),
      besContracts: [c1, c2],
      holdings: [
        { id: "h-c1", symbol: "AEY", name: "AEY", assetClass: "FUND" as const, subType: "EMEKLILIK" as const, currency: "TRY" as const, quantity: "100.000000", marketValueTry: "10000.00", costTry: "10000.00", besContractId: c1.id },
        { id: "h-c2", symbol: "GEH", name: "GEH", assetClass: "FUND" as const, subType: "EMEKLILIK" as const, currency: "TRY" as const, quantity: "50.000000", marketValueTry: "8000.00", costTry: "8000.00", besContractId: c2.id },
      ],
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));

    const { root } = await mount(createElement(BesLiveHarness));
    await act(async () => {
      getEl<HTMLButtonElement>("bes-contract-open-c-agesa").click();
    });
    await act(async () => {
      getEl<HTMLButtonElement>("bes-action-allocation-c-agesa").click();
    });
    await act(async () => {
      getEl<HTMLLabelElement>("bes-allocation-mode-rebalance_contract").click();
    });
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-alloc-fund-symbol-0"), "AGR");
    });
    await act(async () => {
      getEl<HTMLButtonElement>("bes-allocation-submit").click();
    });
    expect(getEl("bes-allocation-success").className).toContain("kr-alert-success");
    const holdings = JSON.parse(getEl("bes-holdings-out").textContent || "[]") as Array<{ symbol: string; besContractId?: string; marketValueTry: string }>;
    expect(holdings.some((h) => h.besContractId === "c-agesa" && h.symbol === "AGR" && h.marketValueTry === "10000.00")).toBe(true);
    expect(holdings.some((h) => h.besContractId === "c-garanti" && h.symbol === "GEH" && h.marketValueTry === "8000.00")).toBe(true);

    await act(async () => {
      root.unmount();
    });
  });

  it("TradeEntrySheet Tekli İşlem | BES geçişini sunar ve Araçlar sekmesi salt-okunur kalır", async () => {
    const contract = createBesContract({
      id: "c-trade",
      provider: "AgeSA",
      label: "Bireysel",
      startDate: "2024-01-01",
      funds: [{ symbol: "AEY", weightPercent: "100" }],
      recurringPlan: { enabled: true, paused: false, amountTry: "3000", dayOfMonth: 10, paymentMethod: "BANK_ACCOUNT" },
    });
    const onExtra = vi.fn(() => "ext-99");
    const { root } = await mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(TradeEntrySheet, {
          holdings: [],
          usdTryRate: "36.00",
          besContracts: [contract],
          besActions: { addBesContract: () => contract, addExtraBesContribution: onExtra },
          onClose: () => {},
          onSubmitTrade: () => {},
        }),
      ),
    );
    expect(getEl("trade-mode-single")).not.toBeNull();
    await act(async () => {
      getEl<HTMLButtonElement>("trade-mode-bes").click();
    });
    expect(getEl("trade-bes-extra-view")).not.toBeNull();
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-extra-amount"), "2500");
    });
    await act(async () => {
      getEl<HTMLButtonElement>("bes-extra-submit").click();
    });
    expect(onExtra).toHaveBeenCalledTimes(1);
    await act(async () => {
      root.unmount();
    });

    // Araçlar sekmesi salt-okunur doğrulaması
    const calc = await mount(
      createElement(PrivacyProvider, { defaultPrivate: false }, createElement(TrCalculatorsPanel, { initialTab: "BES" })),
    );
    expect(calc.host.querySelector('[data-testid="bes-basket-card"]')).toBeNull();
    expect(calc.host.querySelector('[data-testid="bes-calculator-readonly-note"]')).not.toBeNull();
    const katkiLabels = Array.from(calc.host.querySelectorAll("label")).filter((l) =>
      l.textContent?.includes("Katkı Tutarı (TL)"),
    );
    expect(katkiLabels).toHaveLength(1);
    await act(async () => {
      calc.root.unmount();
    });
  });

  it("Gizlilik Modu tüm BES TL tutarlarını maskeler ve Faz3Dashboard açılışta vadesi gelen düzenli ödemeyi idempotent senkronlar", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const contract = createBesContract({
      id: "c-due",
      provider: "AgeSA",
      label: "Otomatik",
      startDate: "2024-01-01",
      funds: [{ symbol: "AEY", weightPercent: "100" }],
      recurringPlan: { enabled: true, paused: false, amountTry: "4000", dayOfMonth: 1, paymentMethod: "BANK_ACCOUNT" },
    });
    const pending = createExtraBesContribution({
      id: "ext-mask",
      contract,
      amountTry: "1234.56",
      paymentDate: today,
    });
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...createDefaultState(), besContracts: [contract], besPendingContributions: [pending] }),
    );

    const priv = await mount(createElement(BesLiveHarness, { defaultPrivate: true }));
    expect(priv.host.textContent).toContain(PRIVACY_MASK);
    expect(priv.host.textContent).not.toContain("1.234,56 TL");
    expect(priv.host.textContent).not.toContain("4.000,00 TL");
    await act(async () => {
      priv.root.unmount();
    });

    const dash = await mount(createElement(Faz3Dashboard));
    const storedAfter = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as { besPendingContributions?: Array<{ kind: string; monthKey?: string }> };
    const recurringForMonth = (storedAfter.besPendingContributions ?? []).filter(
      (item) => item.kind === "RECURRING" && item.monthKey === today.slice(0, 7),
    );
    expect(recurringForMonth).toHaveLength(1);
    await act(async () => {
      dash.root.unmount();
    });
  });

  it("Fon Dağılımı düzenleyicisinde + Fon Ekle, yarım/geçersiz yüzde girişi ve son satırı çıkarma çökmez", async () => {
    const { root } = await mount(createElement(BesLiveHarness));
    await act(async () => { getEl<HTMLButtonElement>("bes-add-contract-button").click(); });
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-contract-label"), "Emeklilik");
      setInput(getEl<HTMLInputElement>("bes-contract-tenure-months"), "12");
      setInput(getEl<HTMLInputElement>("bes-contract-fund-symbol-0"), "AEY");
      setInput(getEl<HTMLInputElement>("bes-contract-recurring-amount"), "3000");
    });

    // + Fon Ekle -> 2. satır çökmeden açılır, toplam %100.00 görünse bile dengesiz ve kaydet pasif kalır
    await act(async () => { getEl<HTMLButtonElement>("bes-contract-fund-add-row").click(); });
    expect(getEl<HTMLInputElement>("bes-contract-fund-weight-1").value).toBe("");
    expect(getEl("bes-contract-fund-weight-total").getAttribute("data-balanced")).toBe("false");
    expect(getEl<HTMLButtonElement>("bes-contract-submit").disabled).toBe(true);

    // % alanı tamamen silindiğinde ve yarım/geçersiz değerler girildiğinde çökmez
    for (const raw of ["", "50,", ".", "abc"]) {
      await act(async () => { setInput(getEl<HTMLInputElement>("bes-contract-fund-weight-0"), raw); });
      expect(getEl("bes-contract-fund-weight-total").textContent).toContain("0.00");
      expect(getEl("bes-contract-fund-weight-total").getAttribute("data-balanced")).toBe("false");
      expect(getEl<HTMLButtonElement>("bes-contract-submit").disabled).toBe(true);
    }

    // İki satıra geçerli fon ve %60 / %40 girilince dengeli olur ve kaydet aktifleşir
    await act(async () => {
      setInput(getEl<HTMLInputElement>("bes-contract-fund-weight-0"), "60");
      setInput(getEl<HTMLInputElement>("bes-contract-fund-symbol-1"), "GEH");
      setInput(getEl<HTMLInputElement>("bes-contract-fund-weight-1"), "40");
    });
    expect(getEl("bes-contract-fund-weight-total").getAttribute("data-balanced")).toBe("true");
    expect(getEl("bes-contract-fund-weight-total").textContent).toContain("100.00");
    expect(getEl<HTMLButtonElement>("bes-contract-submit").disabled).toBe(false);

    // Satırları çıkar: tek satır kalmışken Çıkar basıldığında çökmeden boş sıfır satırına döner
    await act(async () => { getEl<HTMLButtonElement>("bes-contract-fund-remove-1").click(); });
    await act(async () => { getEl<HTMLButtonElement>("bes-contract-fund-remove-0").click(); });
    expect(getEl<HTMLInputElement>("bes-contract-fund-symbol-0").value).toBe("");
    expect(getEl<HTMLInputElement>("bes-contract-fund-weight-0").value).toBe("");
    expect(getEl("bes-contract-fund-weight-total").textContent).toContain("0.00");
    expect(getEl("bes-contract-fund-weight-total").getAttribute("data-balanced")).toBe("false");
    expect(getEl<HTMLButtonElement>("bes-contract-submit").disabled).toBe(true);

    await act(async () => { root.unmount(); });
  });
});
