// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CashflowEntry } from "@/core/finance";
import { bumpExternalAdoptionSeq } from "@/components/dashboard/externalAdoptionSignal";
import { QuickAddDrawer } from "@/components/dashboard/QuickAddDrawer";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import { HoldingEditSheet } from "@/components/records/HoldingEditSheet";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function buildInitialState(): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    version: 1,
    isDemoData: false,
    deviceId: "11111111-1111-4111-8111-111111111111",
    usdTryRate: "35.00",
    holdings: [
      {
        id: "h-1",
        symbol: "THYAO",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "3000.00",
        costTry: "2500.00",
        portfolioId: "default",
      },
    ],
    cashflows: [
      {
        id: "cf-1",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "1250.00",
        currency: "TRY",
        flowDate: "2026-12-05",
        isRecurring: false,
        note: "Kira",
      },
    ],
    recurringTemplates: [],
  };
}

const WAIT_OPTS = { timeout: 2000 };

function simulateTabBUpdate(nextState: StoredAppState): void {
  const raw = JSON.stringify(nextState);
  window.localStorage.setItem(STORAGE_KEY, raw);
  window.dispatchEvent(
    new StorageEvent("storage", {
      key: STORAGE_KEY,
      newValue: raw,
    }),
  );
}

describe("KR-FIN-AY-02 · Sekmeler Arası Açık Form Benimseme Bütünlüğü (S6–S8)", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(async () => {
    await new Promise((r) => setTimeout(r, 0));
    for (const root of roots.splice(0)) {
      act(() => root.unmount());
    }
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("S6: Nakit düzenleme formu açıkken B tutarı 1.400,00 yapar; form kapanır ve depo 1.400,00 kalır", async () => {
    const initial = buildInitialState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

    function Harness() {
      const store = usePortfolioStore();
      const [open, setOpen] = useState(true);
      const entry = store.state.cashflows[0];
      if (!open || !entry) return null;
      return React.createElement(CashflowEditSheet, {
        entry: entry as CashflowEntry,
        onClose: () => setOpen(false),
        onSave: (patch) => store.updateCashflow(entry.id, patch),
      });
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(
        React.createElement(
          PrivacyProvider,
          null,
          React.createElement(ActionToastProvider, null, React.createElement(Harness)),
        ),
      );
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="cashflow-edit-sheet"]')).not.toBeNull(), WAIT_OPTS);

    const stateB: StoredAppState = {
      ...initial,
      cashflows: [{ ...initial.cashflows[0], amount: "1400.00" }],
    };
    act(() => {
      simulateTabBUpdate(stateB);
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="cashflow-edit-sheet"]')).toBeNull(), WAIT_OPTS);

    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect(persisted.cashflows[0]?.amount).toBe("1400.00");
  });

  it("S6b (çift güvence): benimseme sonrası form açık kalsa bile Kaydet düğmesi eski tutarı yazmaz", async () => {
    const initial = buildInitialState();
    const onSaveSpy = vi.fn();
    const onCloseSpy = vi.fn();

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(
        React.createElement(
          PrivacyProvider,
          null,
          React.createElement(
            ActionToastProvider,
            null,
            React.createElement(CashflowEditSheet, {
              entry: initial.cashflows[0] as CashflowEntry,
              onClose: onCloseSpy,
              onSave: onSaveSpy,
            }),
          ),
        ),
      );
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="cashflow-edit-sheet"] form')).not.toBeNull(), WAIT_OPTS);

    // Kanca henüz bileşeni unmount etmeden doğrudan form gönderimi (çift güvence testi)
    const form = document.querySelector('[data-testid="cashflow-edit-sheet"] form') as HTMLFormElement;
    act(() => {
      bumpExternalAdoptionSeq();
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(onCloseSpy).toHaveBeenCalled(), WAIT_OPTS);

    expect(onSaveSpy).not.toHaveBeenCalled();
  });

  it("S7: Varlık düzenleme formu açıkken B aynı varlığı siler; form kapanır ve varlık geri gelmez", async () => {
    const initial = buildInitialState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

    function Harness() {
      const store = usePortfolioStore();
      const [open, setOpen] = useState(true);
      const holding = store.state.holdings[0] ?? initial.holdings[0];
      if (!open) return null;
      return React.createElement(HoldingEditSheet, {
        holding,
        usdTryRate: store.state.usdTryRate,
        onClose: () => setOpen(false),
        onSave: (patch) => store.updateHolding(holding.id, patch),
      });
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(
        React.createElement(
          PrivacyProvider,
          null,
          React.createElement(ActionToastProvider, null, React.createElement(Harness)),
        ),
      );
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="holding-edit-sheet"]')).not.toBeNull(), WAIT_OPTS);

    const stateB: StoredAppState = {
      ...initial,
      holdings: [],
    };
    act(() => {
      simulateTabBUpdate(stateB);
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="holding-edit-sheet"]')).toBeNull(), WAIT_OPTS);

    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect(persisted.holdings).toHaveLength(0);
  });

  it("S8: Hızlı ekleme çekmecesi açıkken B kayıt ekler; çekmece kapanır ve yeni kayıt oluşmaz", async () => {
    const initial = buildInitialState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

    function Harness() {
      const store = usePortfolioStore();
      const [open, setOpen] = useState(true);
      return React.createElement(QuickAddDrawer, {
        open,
        onClose: () => setOpen(false),
        onSelectOption: () => {
          store.addCashflow({
            flowType: "VARIABLE_EXPENSE",
            category: "FOOD",
            amount: "99.00",
            currency: "TRY",
            flowDate: "2026-12-06",
            isRecurring: false,
            note: "Eski taslak",
          });
        },
      });
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(
        React.createElement(ActionToastProvider, null, React.createElement(Harness)),
      );
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="quick-add-drawer"]')).not.toBeNull(), WAIT_OPTS);

    const stateB: StoredAppState = {
      ...initial,
      cashflows: [
        ...initial.cashflows,
        {
          id: "cf-b-2",
          flowType: "INCOME",
          category: "SALARY",
          amount: "50000.00",
          currency: "TRY",
          flowDate: "2026-12-01",
          isRecurring: false,
          note: "Sekme B maaş",
        },
      ],
    };
    act(() => {
      simulateTabBUpdate(stateB);
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeNull(), WAIT_OPTS);

    const persisted = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredAppState;
    expect(persisted.cashflows.map((c) => c.id)).toEqual(["cf-1", "cf-b-2"]);
  });
});
