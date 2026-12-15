// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyCashflowUpdate } from "@/components/dashboard/recordCrud";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type StoreApi = ReturnType<typeof usePortfolioStore>;

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function emptyRealState(): StoredAppState {
  return {
    ...createDefaultState(),
    isDemoData: false,
    holdings: [],
    cashflows: [],
    netWorthSnapshots: [],
    quickEntries: [],
    recurringTemplates: [],
    debts: [],
  };
}

describe("KR-KASA-TUTAR-01 · Gider/gelir ekleme ve düzenlemede TL tutar kuralları", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          usdTryRate: "36.00",
          eurTryRate: "39.00",
          updatedAt: "2026-12-14T10:00:00.000Z",
          prices: {},
        }),
      }),
    );
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  async function mountStoreHarness(onStore: (api: StoreApi) => void): Promise<void> {
    function Harness() {
      const api = usePortfolioStore();
      useEffect(() => {
        onStore(api);
      });
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => {
      root.render(React.createElement(Harness));
    });
    await act(async () => {
      await Promise.resolve();
    });
  }

  it("eklemede 123,45 / 234.56 / 12 / 0,01 / 1.500,00 biçimlerini iki basamaklı Decimal olarak saklar", async () => {
    let store!: StoreApi;
    await mountStoreHarness((api) => {
      store = api;
    });
    act(() => store.clearAllData());

    const cases: Array<[string, string]> = [
      ["123,45", "123.45"],
      ["234.56", "234.56"],
      ["12", "12.00"],
      ["0,01", "0.01"],
      ["1.500,00", "1500.00"],
    ];

    for (const [raw, expected] of cases) {
      act(() => {
        store.addCashflow({
          flowType: "VARIABLE_EXPENSE",
          category: "FOOD",
          amount: raw,
          currency: "TRY",
          flowDate: "2026-12-14",
          note: `Test ${raw}`,
        });
      });
      const added = store.state.cashflows[store.state.cashflows.length - 1];
      expect(added?.amount).toBe(expected);
    }
    expect(store.state.cashflows).toHaveLength(cases.length);
  });

  it("belirsiz 1.500 / 1,500 ve geçersiz tutarları eklemede ve düzenlemede reddeder, mevcut kaydı bozmaz", async () => {
    let store!: StoreApi;
    await mountStoreHarness((api) => {
      store = api;
    });
    act(() => store.clearAllData());
    act(() => {
      store.addCashflow({
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "123,45",
        currency: "TRY",
        flowDate: "2026-12-14",
        note: "Başlangıç",
      });
    });

    const original = store.state.cashflows[0]!;
    expect(original.amount).toBe("123.45");

    const invalidInputs = [
      "1.500",
      "1,500",
      "12.500",
      "1.50,00",
      "1,50.00",
      "1234.567,00",
      "1.500.000",
      "",
      "   ",
      "0",
      "0,00",
      "-5",
      "-123,45",
      "1e3",
      "1E2",
      "12,345",
      "abc",
      "100 TL",
    ];

    for (const bad of invalidInputs) {
      expect(() =>
        store.addCashflow({
          flowType: "VARIABLE_EXPENSE",
          category: "FOOD",
          amount: bad,
          currency: "TRY",
          flowDate: "2026-12-14",
          note: "Hatalı",
        }),
      ).toThrow();
      expect(() => applyCashflowUpdate(store.state, original.id, { amount: bad })).toThrow();
    }

    expect(store.state.cashflows).toHaveLength(1);
    expect(store.state.cashflows[0]?.id).toBe(original.id);
    expect(store.state.cashflows[0]?.amount).toBe("123.45");
  });

  it("applyCashflowUpdate 234,56 düzenlemesini aynı kimlikte 234.56 yapar ve Object.hasOwn ile prototipi yoksayar", () => {
    const baseState: StoredAppState = {
      ...emptyRealState(),
      cashflows: [
        {
          id: "cf-kasa-1",
          flowType: "VARIABLE_EXPENSE",
          category: "FOOD",
          amount: "123.45",
          currency: "TRY",
          flowDate: "2026-12-14",
          isRecurring: false,
          note: "Market",
        },
      ],
    };

    const updated = applyCashflowUpdate(baseState, "cf-kasa-1", { amount: "234,56" });
    expect(updated.cashflows).toHaveLength(1);
    expect(updated.cashflows[0]?.id).toBe("cf-kasa-1");
    expect(updated.cashflows[0]?.amount).toBe("234.56");

    const protoPatch = Object.create({ amount: "999.99", note: "Sızan" }) as { flowDate: string };
    protoPatch.flowDate = "2026-12-15";
    const partial = applyCashflowUpdate(updated, "cf-kasa-1", protoPatch);
    expect(partial.cashflows[0]?.id).toBe("cf-kasa-1");
    expect(partial.cashflows[0]?.amount).toBe("234.56");
    expect(partial.cashflows[0]?.note).toBe("Market");
    expect(partial.cashflows[0]?.flowDate).toBe("2026-12-15");
  });

  it("aylık tekrarda geçersiz tutar kısmi yazıma yol açmaz; geçerli girişte mükerrer gider oluşmaz", async () => {
    let store!: StoreApi;
    await mountStoreHarness((api) => {
      store = api;
    });
    act(() => store.clearAllData());

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    const renderSheet = async (onClose: () => void) => {
      await act(async () => {
        root.render(
          React.createElement(CashflowAddSheet, {
            defaultDate: "2026-12-14",
            onClose,
            onAddCashflow: (input) => store.addCashflow(input),
            onAddCashflowWithRecurringTemplate: (cfInput, tplInput) => {
              store.addCashflowWithRecurringTemplate(cfInput, tplInput);
            },
          }),
        );
      });
    };

    let closedCount = 0;
    await renderSheet(() => {
      closedCount += 1;
    });

    const amountInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const repeatBox = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!;
    const submitBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;
    expect(amountInput.placeholder).toContain("1500,00");

    await act(async () => {
      repeatBox.click();
      setInputValue(amountInput, "1.500");
    });
    await act(async () => {
      submitBtn.click();
    });

    expect(closedCount).toBe(0);
    expect(store.state.cashflows).toHaveLength(0);
    expect(store.state.recurringTemplates ?? []).toHaveLength(0);
    expect(document.body.querySelector(".kr-alert-error")?.textContent).toContain("1500,00");

    await act(async () => {
      setInputValue(amountInput, "1.500,00");
    });
    await act(async () => {
      submitBtn.click();
    });

    expect(closedCount).toBe(1);
    expect(store.state.cashflows).toHaveLength(1);
    expect(store.state.cashflows[0]?.amount).toBe("1500.00");
    expect(store.state.recurringTemplates ?? []).toHaveLength(1);
    expect(store.state.recurringTemplates?.[0]?.revisions[0]?.amount).toBe("1500.00");
  });

  it("gizlilik modunda boş bırakılan tutar korunur, yeni 234,56 tutarı güncellenir, 1.500 reddedilir", async () => {
    const entry = {
      id: "cf-gizli-1",
      flowType: "VARIABLE_EXPENSE" as const,
      category: "FOOD" as const,
      amount: "123.45",
      currency: "TRY" as const,
      flowDate: "2026-12-14",
      isRecurring: false,
      note: "Eski Not",
    };
    let currentState: StoredAppState = { ...emptyRealState(), cashflows: [entry] };
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    let closed = 0;
    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: true },
          React.createElement(CashflowEditSheet, {
            entry,
            onClose: () => {
              closed += 1;
            },
            onSave: (patch) => {
              currentState = applyCashflowUpdate(currentState, entry.id, patch);
            },
          }),
        ),
      );
    });

    const amountInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-amount"]')!;
    const form = document.body.querySelector<HTMLFormElement>('[data-testid="cashflow-edit-sheet"] form')!;
    expect(amountInput.value).toBe("");

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(closed).toBe(1);
    expect(currentState.cashflows[0]?.id).toBe("cf-gizli-1");
    expect(currentState.cashflows[0]?.amount).toBe("123.45");

    await act(async () => {
      setInputValue(amountInput, "1.500");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(closed).toBe(1);
    expect(currentState.cashflows[0]?.amount).toBe("123.45");

    await act(async () => {
      setInputValue(amountInput, "234,56");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(closed).toBe(2);
    expect(currentState.cashflows[0]?.id).toBe("cf-gizli-1");
    expect(currentState.cashflows[0]?.amount).toBe("234.56");
  });
});
