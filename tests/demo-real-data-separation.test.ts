// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("lightweight-charts", () => ({
  AreaSeries: "AreaSeries",
  CandlestickSeries: "CandlestickSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineSeries: "LineSeries",
  createChart: () => ({
    addSeries: () => ({ applyOptions: vi.fn(), setData: vi.fn() }),
    applyOptions: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(),
    subscribeCrosshairMove: vi.fn(),
    timeScale: () => ({
      fitContent: vi.fn(),
      getVisibleLogicalRange: () => null,
      setVisibleLogicalRange: vi.fn(),
    }),
  }),
}));

import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { clearVaultRecords, resolveParsedDemoFlag } from "@/components/dashboard/demoDataMode";
import { createDefaultState, STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountElement(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push({ host, root });
  act(() => {
    root.render(element);
  });
  return { host, root };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

async function flushAsync() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ rate: "36.00", items: [], quotes: [] }), { status: 200 })),
  );
});

afterEach(() => {
  while (mountedRoots.length > 0) {
    const entry = mountedRoots.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("Demo Kaldırma ve Boş Başlangıç Akışı (KR-DEMO-KALDIR-01)", () => {
  it("ilk açılışta demo şeridi göstermez ve boş başlangıç üretir", async () => {
    const { host } = mountElement(createElement(Faz3Dashboard));
    await flushAsync();
    await flushAsync();

    expect(host.querySelector('[data-testid="demo-data-banner"]')).toBeNull();
    expect(document.querySelector('[data-testid="demo-start-confirm-dialog"]')).toBeNull();
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    expect("isDemoData" in saved).toBe(false);
    expect(saved.holdings ?? []).toHaveLength(0);
    expect(saved.cashflows ?? []).toHaveLength(0);
  });

  it("ilk gerçek kayıt eklenirken demo onay sorusu çıkmaz ve kayıt tek adımda yazılır", async () => {
    const { host } = mountElement(createElement(Faz3Dashboard));
    await flushAsync();
    await flushAsync();

    act(() => {
      host.querySelector<HTMLButtonElement>('[data-testid="desktop-quick-add-button"]')?.click();
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-cashflow"]')?.click();
    });

    const amountInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const marketTag = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-tag-market"]')!;
    const submitBtn = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;

    act(() => {
      setInputValue(amountInput, "750");
      marketTag.click();
    });
    act(() => {
      submitBtn.click();
    });
    await flushAsync();

    expect(document.querySelector('[data-testid="demo-start-confirm-dialog"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-data-banner"]')).toBeNull();

    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    expect("isDemoData" in saved).toBe(false);
    expect(saved.holdings).toHaveLength(0);
    expect(saved.cashflows).toHaveLength(1);
    expect(saved.cashflows[0].amount).toBe("750.00");
    expect(saved.cashflows[0].note).toBe("Market");
  });

  it("eski kullanıcıların kayıtları isDemoData alanı olmadan yüklendiğinde ASLA demo sanılmaz ve silinmez", async () => {
    const legacyState = createDefaultState();
    legacyState.holdings = [
      {
        id: "h-user-real-1",
        symbol: "ASELS.IS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "50",
        marketValueTry: "4500",
        costTry: "3800",
        portfolioId: DEFAULT_PORTFOLIO_ID,
      },
    ];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(legacyState));

    const parsed = parseStoredAppState(JSON.stringify(legacyState), createDefaultState());
    expect(parsed).not.toBeNull();
    expect("isDemoData" in parsed!).toBe(false);
    expect(parsed?.holdings).toHaveLength(1);
    expect(parsed?.holdings[0]?.symbol).toBe("ASELS.IS");

    const { host } = mountElement(createElement(Faz3Dashboard));
    await flushAsync();
    await flushAsync();

    expect(host.querySelector('[data-testid="demo-data-banner"]')).toBeNull();
  });

  it("göç ve temizleme yardımcıları (resolveParsedDemoFlag, clearVaultRecords) güvenli sınırları korur", () => {
    const legacyDemo = {
      ...createDefaultState(),
      holdings: [
        {
          id: "h-1",
          symbol: "TRY-VADESIZ",
          name: "Vadesiz TL",
          assetClass: "TL_CASH" as const,
          subType: "VADESIZ_MEVDUAT" as const,
          currency: "TRY" as const,
          quantity: "1",
          marketValueTry: "120000",
          costTry: "120000",
          portfolioId: DEFAULT_PORTFOLIO_ID,
        },
      ],
    };
    expect(resolveParsedDemoFlag({ isDemoData: true }, legacyDemo)).toBe(true);
    expect(resolveParsedDemoFlag({}, legacyDemo)).toBe(false);
    expect(resolveParsedDemoFlag({ isDemoData: false }, legacyDemo)).toBe(false);

    const cleared = clearVaultRecords(legacyDemo);
    expect("isDemoData" in cleared).toBe(false);
    expect(cleared.holdings).toHaveLength(0);
    expect(cleared.cashflows).toHaveLength(0);
  });
});
