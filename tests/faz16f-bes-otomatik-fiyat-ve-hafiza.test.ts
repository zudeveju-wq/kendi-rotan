// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearBesBasketTemplateBridge } from "@/components/dashboard/besBasketTemplateBridge";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";
import { parseStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { BesAllocationChangeForm } from "@/components/portfolio/BesAllocationChangeForm";
import { BesOpeningBalanceForm } from "@/components/portfolio/BesOpeningBalanceForm";
import { VAULT_SYNC_META_STORAGE_KEY } from "@/components/privacy/vaultOfflineQueue";
import { createBesContract } from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const QUOTES = [
  { symbol: "AEY", market: "BEFAS", currency: "TRY", lastPrice: "3.21" },
  { symbol: "AGE", market: "BEFAS", currency: "TRY", lastPrice: "4.5" },
  { symbol: "AGK", market: "BEFAS", currency: "TRY", lastPrice: "1.25" },
];

const SAMPLE_CONTRACT = createBesContract({
  id: "agesa-16f",
  provider: "AgeSA",
  label: "Bireysel",
  startDate: "2023-01-15",
  funds: [
    { symbol: "AEY", weightPercent: "60" },
    { symbol: "AGE", weightPercent: "40" },
  ],
  recurringPlan: {
    enabled: true,
    paused: false,
    amountTry: "5000",
    dayOfMonth: 10,
    paymentMethod: "BANK_ACCOUNT",
  },
});

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body };
}

function installQuotes(searchResults: unknown[] = []) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/search")) {
        return jsonResponse({ results: searchResults });
      }
      if (url.includes("/lookup")) {
        const symbol = new URL(url, "http://localhost").searchParams.get("symbol") ?? "";
        const hit = QUOTES.find((item) => item.symbol === symbol);
        if (!hit) return jsonResponse({ found: false }, false, 404);
        return jsonResponse({ found: true, source: "cache", asset: hit });
      }
      if (url.includes("/api/market-prices")) {
        return jsonResponse({
          configured: true,
          fx: { usdTry: "36.00" },
          assets: QUOTES,
          updatedAt: "2026-12-05T00:00:00.000Z",
        });
      }
      return jsonResponse({}, false, 503);
    }),
  );
}

function setNativeValue(element: HTMLInputElement, value: string) {
  const prototype = Object.getPrototypeOf(element) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function field(testId: string): HTMLInputElement {
  const found = document.querySelector(`[data-testid="${testId}"]`);
  if (!(found instanceof HTMLInputElement)) throw new Error(`${testId} yok`);
  return found;
}

async function render(node: ReactNode): Promise<{ root: Root; host: HTMLDivElement }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return { root, host };
}

async function wait(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function ContractPersistenceProbe() {
  const store = usePortfolioStore();
  return createElement(
    "div",
    null,
    createElement(
      "button",
      {
        type: "button",
        "data-testid": "seed-contract",
        onClick: () => store.addBesContract(SAMPLE_CONTRACT),
      },
      "ekle",
    ),
    createElement(
      "output",
      { "data-testid": "contracts" },
      JSON.stringify(store.state.besContracts ?? []),
    ),
    createElement("output", { "data-testid": "seq" }, String(store.userMutationSeq)),
  );
}

describe("Faz 16F — BES otomatik fiyat ve sözleşme hafızası", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    clearBesBasketTemplateBridge();
    vi.unstubAllGlobals();
  });

  it("fon seçilince BEFAS birim fiyatını doldurur; listede yoksa elle fiyat kalır", async () => {
    installQuotes([
      {
        symbol: "AEY",
        name: "Anadolu Hayat EYF",
        assetClass: "FUND",
        market: "BEFAS",
        currency: "TRY",
        lastPrice: "2.75",
      },
    ]);
    const { root } = await render(
      createElement(BesAllocationChangeForm, {
        contract: SAMPLE_CONTRACT,
        currentParticipantBalanceTry: "10000.00",
        onSubmitAllocation: () => {},
      }),
    );
    await act(async () => {
      document
        .querySelector<HTMLLabelElement>('[data-testid="bes-allocation-mode-rebalance_contract"]')
        ?.click();
    });
    await act(async () => {
      setNativeValue(field("bes-alloc-fund-symbol-0"), "AE");
    });
    await wait(400);
    const option = document.querySelector('[role="option"]');
    if (!(option instanceof HTMLElement)) throw new Error("fon listesi açılmadı");
    expect(option.querySelector(".kr-tabular")).not.toBeNull();
    await act(async () => {
      option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(field("bes-alloc-fund-price-0").value).toBe("2.75");
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("assetClass=FUND"))).toBe(true);

    await act(async () => {
      setNativeValue(field("bes-alloc-fund-symbol-0"), "ZZZ");
    });
    await wait(500);
    expect(field("bes-alloc-fund-price-0").value).toBe("");
    await act(async () => {
      setNativeValue(field("bes-alloc-fund-price-0"), "8.5");
    });
    await wait(400);
    expect(field("bes-alloc-fund-price-0").value).toBe("8.5");
    await act(async () => {
      root.unmount();
    });
  });

  it("mevcut bakiye formunda bilinen fon kodu için önbellek veya BEFAS lookup fiyatını yazar", async () => {
    installQuotes();
    const { root } = await render(
      createElement(BesOpeningBalanceForm, {
        contract: SAMPLE_CONTRACT,
        onSaveOpening: () => {},
      }),
    );
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="bes-opening-mode-by_fund"]')?.click();
    });
    await wait(700);
    expect(field("bes-opening-fund-price-0").value).toBe("3.21");
    expect(field("bes-opening-fund-price-1").value).toBe("4.5");
    await act(async () => {
      root.unmount();
    });
  });

  it("sözleşme kaydını state ve kasaya yazar, yeniden açılınca geri yükler", async () => {
    installQuotes();
    const first = await render(createElement(ContractPersistenceProbe));
    await wait(50);
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="seed-contract"]')?.click();
    });
    expect(Number(document.querySelector('[data-testid="seq"]')?.textContent)).toBeGreaterThan(0);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect(stored.besContracts?.map((row) => row.provider)).toEqual(["AgeSA"]);
    const meta = JSON.parse(localStorage.getItem(VAULT_SYNC_META_STORAGE_KEY) ?? "{}") as {
      dirty?: boolean;
    };
    expect(meta.dirty).toBe(true);
    await act(async () => {
      first.root.unmount();
    });

    const second = await render(createElement(ContractPersistenceProbe));
    await wait(50);
    const reloaded = JSON.parse(
      document.querySelector('[data-testid="contracts"]')?.textContent || "[]",
    ) as Array<{ provider: string; funds: Array<{ symbol: string }> }>;
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0]?.funds.map((f) => f.symbol)).toEqual(["AEY", "AGE"]);
    await act(async () => {
      second.root.unmount();
    });
  });

  it("besBasketTemplate içermeyen eski kasayı bozmadan açar", () => {
    const base = createDefaultState();
    const legacy = { ...base, holdings: base.holdings, cashflows: base.cashflows };
    delete legacy.besBasketTemplate;
    const parsed = parseStoredAppState(JSON.stringify(legacy), createDefaultState());
    expect(parsed).not.toBeNull();
    expect(parsed?.besBasketTemplate ?? null).toBeNull();
    expect(parsed?.holdings).toHaveLength(base.holdings.length);
    expect(parsed?.besSettings?.tenureYears).toBe("4");
    expect(parsed?.fireSettings.annualExpense).toBe(base.fireSettings.annualExpense);

    const broken = parseStoredAppState(
      JSON.stringify({ ...legacy, besBasketTemplate: { funds: [{ symbol: "??", weightPercent: "100" }] } }),
      base,
    );
    expect(broken?.besBasketTemplate ?? null).toBeNull();
    expect(broken?.holdings[0]?.symbol).toBe(base.holdings[0]?.symbol);

    const restored = restoreStoredRecords(base, {
      holdings: base.holdings,
      cashflows: base.cashflows,
      fireSettings: base.fireSettings,
    });
    expect(restored.besBasketTemplate ?? null).toBeNull();
    expect(restored.holdings).toHaveLength(base.holdings.length);
    expect(restored.besSettings?.annualGrossMinimumWage).toBe(base.besSettings?.annualGrossMinimumWage);

    const withTemplate = restoreStoredRecords(base, {
      ...legacy,
      besBasketTemplate: {
        funds: [{ symbol: "aey", weightPercent: "100" }],
        includeStateContribution: false,
        stateSymbol: "agk",
      },
    });
    expect(withTemplate.besBasketTemplate).toEqual({
      funds: [{ symbol: "AEY", weightPercent: "100" }],
      includeStateContribution: false,
      stateSymbol: "AGK",
    });
  });
});
