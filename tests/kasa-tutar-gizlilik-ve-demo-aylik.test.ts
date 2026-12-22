// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyCashflowUpdate } from "@/components/dashboard/recordCrud";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type StoreApi = ReturnType<typeof usePortfolioStore>;
type FeedbackApi = ReturnType<typeof useDashboardFeedbackActions>;

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("KR-KASA-TUTAR-01-R1 · Hata gizliliği ve demo modunda ilk aylık kayıt", () => {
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

  async function mountFeedbackHarness(
    onUpdate: (ctx: { store: StoreApi; feedback: FeedbackApi }) => void,
    showToast: ReturnType<typeof vi.fn>,
  ): Promise<void> {
    function Harness() {
      const store = usePortfolioStore();
      const feedback = useDashboardFeedbackActions(store, showToast);
      useEffect(() => {
        onUpdate({ store, feedback });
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

  it("gizlilikte 987.654 ve 987,654 reddedilir, hata metni girilen tutarı tekrar etmez, temizleyince uyarı kalkar", async () => {
    const entry = {
      id: "cf-priv-r1",
      flowType: "VARIABLE_EXPENSE" as const,
      category: "FOOD" as const,
      amount: "123.45",
      currency: "TRY" as const,
      flowDate: "2026-12-14",
      isRecurring: false,
      note: "Gizli Kayıt",
    };
    let state: StoredAppState = {
      ...createDefaultState(),
      holdings: [],
      cashflows: [entry],
      recurringTemplates: [],
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    let editClosed = 0;
    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          { defaultPrivate: true },
          React.createElement(CashflowEditSheet, {
            entry,
            onClose: () => {
              editClosed += 1;
            },
            onSave: (patch) => {
              state = applyCashflowUpdate(state, entry.id, patch);
            },
          }),
        ),
      );
    });

    const editInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-amount"]')!;
    const editForm = document.body.querySelector<HTMLFormElement>('[data-testid="cashflow-edit-sheet"] form')!;

    for (const secretAmount of ["987.654", "987,654"]) {
      await act(async () => {
        setInputValue(editInput, secretAmount);
      });
      await act(async () => {
        editForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(editClosed).toBe(0);
      const alertEl = document.body.querySelector('[data-testid="cashflow-edit-sheet"] [role="alert"]');
      expect(alertEl).not.toBeNull();
      expect(alertEl?.textContent).toContain("1500,00");
      expect(alertEl?.textContent).not.toContain("987.654");
      expect(alertEl?.textContent).not.toContain("987,654");
      expect(state.cashflows[0]?.amount).toBe("123.45");
    }

    // Alanı temizleyince uyarı kalkmalı ve gizli boş düzenleme eski tutarı korumalı
    await act(async () => {
      setInputValue(editInput, "");
    });
    expect(document.body.querySelector('[data-testid="cashflow-edit-sheet"] [role="alert"]')).toBeNull();

    await act(async () => {
      editForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(editClosed).toBe(1);
    expect(state.cashflows[0]?.amount).toBe("123.45");

    // Ekleme ekranında da 987.654 / 987,654 tekrar edilmemeli
    let addClosed = 0;
    let storeCtx!: { store: StoreApi; feedback: FeedbackApi };
    await mountFeedbackHarness((c) => {
      storeCtx = c;
    }, vi.fn());
    act(() => storeCtx.store.clearAllData());

    const addHost = document.createElement("div");
    document.body.appendChild(addHost);
    const addRoot = createRoot(addHost);
    roots.push(addRoot);
    await act(async () => {
      addRoot.render(
        React.createElement(CashflowAddSheet, {
          defaultDate: "2026-12-14",
          onClose: () => {
            addClosed += 1;
          },
          onAddCashflow: (input) => storeCtx.feedback.addCashflow(input),
          onAddCashflowWithRecurringTemplate: (cfInput, tplInput) => {
            storeCtx.feedback.addCashflowWithRecurringTemplate(cfInput, tplInput);
          },
        }),
      );
    });

    const addInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const addSubmit = document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;
    for (const secretAmount of ["987.654", "987,654"]) {
      await act(async () => {
        setInputValue(addInput, secretAmount);
      });
      await act(async () => {
        addSubmit.click();
      });
      expect(addClosed).toBe(0);
      const alertEl = document.body.querySelector('[data-testid="cashflow-add-sheet"] [role="alert"]');
      expect(alertEl).not.toBeNull();
      expect(alertEl?.textContent).toContain("1500,00");
      expect(alertEl?.textContent).not.toContain("987.654");
      expect(alertEl?.textContent).not.toContain("987,654");
    }
    await act(async () => {
      setInputValue(addInput, "");
    });
    expect(document.body.querySelector('[data-testid="cashflow-add-sheet"] [role="alert"]')).toBeNull();
  });

  it("boş başlangıçta geçersiz 1.500 formda hata verir, toast açmaz; geçerli 123,45 tek adımda kaydedilir", async () => {
    const showToast = vi.fn();
    let ctx!: { store: StoreApi; feedback: FeedbackApi };
    await mountFeedbackHarness((c) => {
      ctx = c;
    }, showToast);

    expect(ctx.store.state.cashflows).toHaveLength(0);
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(0);

    const mountSheet = async (onClose: () => void) => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      roots.push(root);
      await act(async () => {
        root.render(
          React.createElement(CashflowAddSheet, {
            defaultDate: "2026-12-14",
            onClose,
            onAddCashflow: (input) => ctx.feedback.addCashflow(input),
            onAddCashflowWithRecurringTemplate: (cfInput, tplInput) => {
              ctx.feedback.addCashflowWithRecurringTemplate(cfInput, tplInput);
            },
          }),
        );
      });
      return root;
    };

    // 1) Geçersiz 1.500 → formda hata, toast yok, kayıt eklenmez
    let closed = 0;
    const r1 = await mountSheet(() => {
      closed += 1;
    });
    const amt1 = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const rep1 = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!;
    const btn1 = document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;
    await act(async () => {
      rep1.click();
      setInputValue(amt1, "1.500");
    });
    await act(async () => {
      btn1.click();
    });
    expect(closed).toBe(0);
    expect(showToast).not.toHaveBeenCalled();
    expect(ctx.store.state.cashflows).toHaveLength(0);
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(0);
    expect(document.body.querySelector('[data-testid="cashflow-add-sheet"] [role="alert"]')?.textContent).toContain("1500,00");
    await act(async () => r1.unmount());

    // 2) Geçerli 123,45 aylık gider → demo sorusu olmadan tek adımda 1 gider + 1 şablon
    const r2 = await mountSheet(() => undefined);
    await act(async () => {
      document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!.click();
      setInputValue(document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!, "123,45");
      setInputValue(document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-note-input"]')!, "İlk Aylık Gider");
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!.click();
    });
    expect(ctx.store.state.cashflows).toHaveLength(1);
    expect(ctx.store.state.cashflows[0]?.amount).toBe("123.45");
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(1);
    expect(ctx.store.state.recurringTemplates?.[0]?.revisions[0]?.amount).toBe("123.45");
    await act(async () => r2.unmount());

    // 3) Mevcut kaydın yanına ek aylık gider → önceki korunur + 1 yeni gider + 1 yeni şablon
    const r3 = await mountSheet(() => undefined);
    await act(async () => {
      document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!.click();
      setInputValue(document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!, "123,45");
      setInputValue(document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-note-input"]')!, "İkinci Aylık Gider");
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!.click();
    });
    expect(ctx.store.state.cashflows).toHaveLength(2);
    const added = ctx.store.state.cashflows.find((c) => c.note === "İkinci Aylık Gider");
    expect(added?.amount).toBe("123.45");
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(2);
    const addedTpl = (ctx.store.state.recurringTemplates ?? []).find((t) => t.note === "İkinci Aylık Gider");
    expect(addedTpl?.revisions[0]?.amount).toBe("123.45");
    await act(async () => r3.unmount());
  });

  it("şablon doğrulaması başarısızken kısmi yazım olmaz (0 yeni gider, 0 yeni şablon)", async () => {
    let ctx!: { store: StoreApi; feedback: FeedbackApi };
    await mountFeedbackHarness((c) => {
      ctx = c;
    }, vi.fn());
    act(() => ctx.store.clearAllData());

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    let closed = 0;
    await act(async () => {
      root.render(
        React.createElement(CashflowAddSheet, {
          defaultDate: "2026-13-01",
          onClose: () => {
            closed += 1;
          },
          onAddCashflow: (input) => ctx.feedback.addCashflow(input),
          onAddCashflowWithRecurringTemplate: (cfInput, tplInput) => {
            ctx.feedback.addCashflowWithRecurringTemplate(cfInput, tplInput);
          },
        }),
      );
    });

    const amtInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const repBox = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!;
    const submitBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;

    await act(async () => {
      repBox.click();
      setInputValue(amtInput, "123,45");
    });
    await act(async () => {
      submitBtn.click();
    });

    expect(closed).toBe(0);
    expect(ctx.store.state.cashflows).toHaveLength(0);
    expect(ctx.store.state.recurringTemplates ?? []).toHaveLength(0);
  });
});
