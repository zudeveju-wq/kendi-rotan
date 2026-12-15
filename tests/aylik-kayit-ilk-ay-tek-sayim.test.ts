// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/dashboardInsights";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { useDashboardFeedbackActions } from "@/components/dashboard/useDashboardFeedbackActions";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import {
  createCashflowEntry,
  formatMoney,
  groupCashflowsByMonth,
  mergeManualAndRecurringCashflows,
  summarizeCashflows,
} from "@/core/finance";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function readBudgetMetric(labelText: string): string {
  const header = document.body.querySelector('[data-testid="monthly-budget-header"]');
  if (!header) return "";
  const cards = Array.from(header.querySelectorAll("div.rounded-md"));
  for (const card of cards) {
    const label = card.querySelector("p")?.textContent?.trim() ?? "";
    if (label.toLocaleLowerCase("tr-TR") === labelText.toLocaleLowerCase("tr-TR")) {
      return card.querySelectorAll("p")[1]?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    }
  }
  return "";
}

describe("KR-KASA-TUTAR-01-R3 · Aylık kaydın ilk ayını bir kez say", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00.000Z"));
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
    vi.useRealTimers();
  });

  it("gerçek form → store → görünür Bütçe akışında 2026-12-14 Temiz Başla ile tek aylık 123,45 gideri bir kez sayar", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(React.createElement(Faz3Dashboard as React.FC<{ initialTab?: "fire" }>, { initialTab: "fire" }));
    });
    await act(async () => {
      await Promise.resolve();
    });

    const openBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="budget-add-cashflow-btn"]')!;
    expect(openBtn).not.toBeNull();
    await act(async () => {
      openBtn.click();
    });

    const amountInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const noteInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-note-input"]')!;
    const repeatCheckbox = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]')!;
    const submitBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;

    await act(async () => {
      setInputValue(amountInput, "123,45");
      setInputValue(noteInput, "Aylık Test Gideri");
      repeatCheckbox.click();
    });
    await act(async () => {
      submitBtn.click();
    });

    const cleanStartBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="demo-confirm-clean-start"]')!;
    expect(cleanStartBtn).not.toBeNull();
    await act(async () => {
      cleanStartBtn.click();
    });

    const expenseText = readBudgetMetric("Gider");
    const netText = readBudgetMetric("Net Nakit Akışı");
    expect(expenseText).toBe(formatMoney("123.45", "TRY", false));
    expect(netText).toBe(formatMoney("-123.45", "TRY", false));
  });

  async function mountStoreHarness(
    onUpdate: (ctx: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    }) => void,
    showToast = vi.fn(),
  ): Promise<Root> {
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
    return root;
  }

  function expectAllViewsMatch(
    store: ReturnType<typeof usePortfolioStore>,
    month: string,
    expected: { income: string; expense: string; net: string },
  ): void {
    const manual = store.state.cashflows.map((c) => createCashflowEntry(c));
    const templates = store.state.recurringTemplates ?? [];
    const merged = mergeManualAndRecurringCashflows(manual, templates, [month]);
    const monthEntries = merged.filter((entry) => entry.flowDate.startsWith(month));
    const budget = summarizeCashflows(monthEntries, { currency: "TRY" });
    const overview = summarizeActiveMonthCashflow(manual, templates, month);
    const chartMonth = groupCashflowsByMonth(merged, "TRY").find((item) => item.period === month);

    expect(budget.totalIncome).toBe(expected.income);
    expect(budget.totalExpense).toBe(expected.expense);
    expect(budget.netCashflow).toBe(expected.net);
    expect(overview.totalIncome).toBe(expected.income);
    expect(overview.netCashflow).toBe(expected.net);
    if (expected.income === "0.00" && expected.expense === "0.00") {
      expect(chartMonth).toBeUndefined();
    } else {
      expect(chartMonth?.totalIncome).toBe(expected.income);
      expect(chartMonth?.totalExpense).toBe(expected.expense);
      expect(chartMonth?.netCashflow).toBe(expected.net);
    }
  }

  function makeLinked(
    note: string,
    overrides?: { flowType?: "VARIABLE_EXPENSE" | "FIXED_INCOME"; category?: string; dayOfMonth?: number },
  ) {
    const flowType = overrides?.flowType ?? "VARIABLE_EXPENSE";
    const category = overrides?.category ?? "FOOD";
    const dayOfMonth = overrides?.dayOfMonth ?? 14;
    return {
      cf: { flowType, category, amount: "123,45", currency: "TRY" as const, flowDate: "2026-12-14", isRecurring: true, note },
      tpl: { title: note, flowType, category, amount: "123,45", currency: "TRY" as const, dayOfMonth, startMonth: "2026-12", note },
    };
  }

  it("Temiz Başla, Örneklerin Yanına Ekle ve normal modda gider/gelir tam 123,45 artar ve tek bildirim verir", async () => {
    const showToast = vi.fn();
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    await mountStoreHarness((next) => {
      ctx = next;
    }, showToast);

    const { cf: cfExpense, tpl: tplExpense } = makeLinked("Aylık Kahve");
    const { cf: cfIncome, tpl: tplIncome } = makeLinked("Aylık Ek Gelir", {
      flowType: "FIXED_INCOME",
      category: "SALARY",
    });

    // 1) Temiz Başla (gider)
    act(() => ctx.feedback.addCashflowWithRecurringTemplate(cfExpense, tplExpense));
    expect(ctx.feedback.demoConfirmOpen).toBe(true);
    expect(showToast).toHaveBeenCalledTimes(0);
    act(() => ctx.feedback.confirmCleanStart());
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(ctx.store.state.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(
      ctx.store.state.cashflows[0]?.id,
    );
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "123.45", net: "-123.45" });
    expectAllViewsMatch(ctx.store, "2027-01", { income: "0.00", expense: "123.45", net: "-123.45" });

    // 2) Normal modda aylık gelir (+123,45)
    showToast.mockClear();
    act(() => ctx.feedback.addCashflowWithRecurringTemplate(cfIncome, tplIncome));
    expect(showToast).toHaveBeenCalledTimes(1);
    expectAllViewsMatch(ctx.store, "2026-12", { income: "123.45", expense: "123.45", net: "0.00" });
    expectAllViewsMatch(ctx.store, "2027-01", { income: "123.45", expense: "123.45", net: "0.00" });

    // 3) Örneklerin Yanına Ekle → demo toplamından tam +123,45 artış
    act(() => ctx.store.resetToDemo());
    showToast.mockClear();
    const readDec = () => {
      const m = ctx.store.state.cashflows.map((c) => createCashflowEntry(c));
      const t = ctx.store.state.recurringTemplates ?? [];
      return {
        overview: summarizeActiveMonthCashflow(m, t, "2026-12"),
        budget: summarizeCashflows(
          mergeManualAndRecurringCashflows(m, t, ["2026-12"]).filter((c) => c.flowDate.startsWith("2026-12")),
          { currency: "TRY" },
        ),
      };
    };
    const before = readDec();
    act(() => ctx.feedback.addCashflowWithRecurringTemplate(cfExpense, tplExpense));
    act(() => ctx.feedback.confirmKeepDemo());
    expect(showToast).toHaveBeenCalledTimes(1);
    const after = readDec();
    expect(Number(after.overview.netCashflow)).toBeCloseTo(Number(before.overview.netCashflow) - 123.45, 2);
    expect(Number(after.budget.totalExpense)).toBeCloseTo(Number(before.budget.totalExpense) + 123.45, 2);
  });

  it("Aralık 123,45 → F5 → 234,56 → sil 0,00 → geri al 234,56 → bağımsız 123,45 = 358,01; Ocak hep 123,45 ve bağımsızla 246,90", async () => {
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    const root1 = await mountStoreHarness((next) => {
      ctx = next;
    });
    const { cf, tpl } = makeLinked("Abonelik");
    act(() => ctx.feedback.addCashflowWithRecurringTemplate(cf, tpl));
    act(() => ctx.feedback.confirmCleanStart());
    const firstId = ctx.store.state.cashflows[0]!.id;
    const tplId = ctx.store.state.recurringTemplates![0]!.id;
    expect(ctx.store.state.recurringTemplates![0]!.firstOccurrenceCashflowId).toBe(firstId);
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "123.45", net: "-123.45" });
    expectAllViewsMatch(ctx.store, "2027-01", { income: "0.00", expense: "123.45", net: "-123.45" });

    // İlk ayda aynı tutar, tarih, kategori ve notlu bağımsız ikinci gider → 246,90
    act(() => ctx.feedback.addCashflow({ ...cf, isRecurring: false }));
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "246.90", net: "-246.90" });
    act(() => ctx.feedback.removeCashflow(ctx.store.state.cashflows[1]!.id));
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "123.45", net: "-123.45" });

    // F5 (yeniden mount) → aynı kimlikle 234,56 düzenle → sil 0,00 → geri al 234,56
    await act(async () => root1.unmount());
    expect(window.localStorage.getItem(STORAGE_KEY)).not.toBeNull();
    await mountStoreHarness((next) => {
      ctx = next;
    });
    expect(ctx.store.state.cashflows[0]?.id).toBe(firstId);
    expect(ctx.store.state.recurringTemplates?.[0]?.id).toBe(tplId);
    expect(ctx.store.state.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);

    act(() => ctx.feedback.updateCashflow(firstId, { amount: "234,56" }));
    expect(ctx.store.state.cashflows[0]?.id).toBe(firstId);
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "234.56", net: "-234.56" });
    expectAllViewsMatch(ctx.store, "2027-01", { income: "0.00", expense: "123.45", net: "-123.45" });

    act(() => ctx.feedback.removeCashflow(firstId));
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "0.00", net: "0.00" });
    expectAllViewsMatch(ctx.store, "2027-01", { income: "0.00", expense: "123.45", net: "-123.45" });
    expect(ctx.store.state.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);

    act(() => ctx.store.undoLastDelete());
    expect(ctx.store.state.cashflows.map((c) => c.id)).toEqual([firstId]);
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "234.56", net: "-234.56" });
    expectAllViewsMatch(ctx.store, "2027-01", { income: "0.00", expense: "123.45", net: "-123.45" });

    // Geri alma sonrası bağımsız 123,45 → Aralık 358,01; Ocakta bağımsız 123,45 → 246,90
    act(() => ctx.feedback.addCashflow({ ...cf, isRecurring: false }));
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "358.01", net: "-358.01" });
    act(() => ctx.feedback.addCashflow({ ...cf, flowDate: "2027-01-14", isRecurring: false }));
    expectAllViewsMatch(ctx.store, "2027-01", { income: "0.00", expense: "246.90", net: "-246.90" });

    // Şablonu silince manuel kayıtlar silinmez
    act(() => ctx.feedback.removeRecurringTemplate(tplId));
    expect(ctx.store.state.cashflows.some((c) => c.id === firstId)).toBe(true);
  });

  it("ilk kaydı silip F5 yapınca Aralık 0,00 kalır, gider geri doğmaz ve Ocak 123,45 sürer", async () => {
    let ctx!: {
      store: ReturnType<typeof usePortfolioStore>;
      feedback: ReturnType<typeof useDashboardFeedbackActions>;
    };
    const root1 = await mountStoreHarness((next) => {
      ctx = next;
    });
    const { cf, tpl } = makeLinked("Silinecek İlk Ay", { dayOfMonth: 31 });
    act(() => ctx.feedback.addCashflowWithRecurringTemplate(cf, tpl));
    act(() => ctx.feedback.confirmCleanStart());
    const firstId = ctx.store.state.cashflows[0]!.id;
    act(() => ctx.feedback.removeCashflow(firstId));
    await act(async () => root1.unmount());

    await mountStoreHarness((next) => {
      ctx = next;
    });
    expect(ctx.store.state.cashflows).toHaveLength(0);
    expect(ctx.store.state.recurringTemplates?.[0]?.firstOccurrenceCashflowId).toBe(firstId);
    expectAllViewsMatch(ctx.store, "2026-12", { income: "0.00", expense: "0.00", net: "0.00" });
    expectAllViewsMatch(ctx.store, "2027-01", { income: "0.00", expense: "123.45", net: "-123.45" });
    const febEntries = mergeManualAndRecurringCashflows([], ctx.store.state.recurringTemplates ?? [], ["2027-02"]);
    expect(febEntries).toHaveLength(1);
    expect(febEntries[0]?.flowDate).toBe("2027-02-28");
  });
});
