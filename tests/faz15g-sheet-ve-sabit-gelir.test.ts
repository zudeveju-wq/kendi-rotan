// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import { CashflowBarAndCategoryCard } from "@/components/fire/CashflowBarAndCategoryCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { RecordEditSheet } from "@/components/records/recordUi";
import {
  createCashflowEntry,
  createRecurringTemplate,
  materializeRecurringForMonth,
  mergeManualAndRecurringCashflows,
  summarizeCashflows,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function entry(
  id: string,
  flowType: "fixed_income" | "income" | "INCOME" | "fixed_expense" | "variable_expense" | "FIXED_EXPENSE",
  category: string,
  amount: string,
) {
  return createCashflowEntry({
    id,
    flowType,
    category,
    amount,
    currency: "TRY",
    flowDate: "2026-12-03",
  });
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

async function chooseFlowType(value: string) {
  const select = document.querySelector<HTMLSelectElement>('[data-testid="cashflow-type-select"]');
  if (!select) throw new Error("Tür seçici yok");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setter?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("Faz 15G — backdrop sürükleme ve sabit gelir", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("içeride başlayan işaretçide backdrop tıklaması kapatmaz, doğrudan backdrop tıklaması kapatır", async () => {
    const onClose = vi.fn();
    const { root } = await render(
      createElement(
        RecordEditSheet,
        { title: "Kayıt", testId: "drag-sheet", onClose },
        createElement("input", { "data-testid": "inner-input", defaultValue: "metin" }),
      ),
    );
    const backdrop = document.querySelector<HTMLDivElement>(".kr-sheet-backdrop");
    const input = document.querySelector<HTMLInputElement>('[data-testid="inner-input"]');
    expect(backdrop).not.toBeNull();
    expect(input).not.toBeNull();

    input!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    backdrop!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();

    backdrop!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    backdrop!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });

  it("sabit gelir ve eski income kayıtlarını kuruşuna kadar gelir sayar; kredi kategorileri giderde toplanır", () => {
    const fixedIncome = createRecurringTemplate({
      id: "tpl-maas",
      title: "Maaş",
      flowType: "fixed_income",
      category: "SALARY",
      amount: "10000.10",
      currency: "TRY",
      dayOfMonth: 5,
      startMonth: "2026-12",
    });
    const legacyIncome = createRecurringTemplate({
      id: "tpl-ek",
      title: "Ek iş",
      flowType: "income",
      category: "FREELANCE",
      amount: "2500.25",
      currency: "TRY",
      dayOfMonth: 10,
      startMonth: "2026-12",
    });
    expect(fixedIncome.flowType).toBe("FIXED_INCOME");
    expect(legacyIncome.flowType).toBe("INCOME");
    expect(materializeRecurringForMonth([fixedIncome], "2026-12")[0]?.flowType).toBe("FIXED_INCOME");

    const manual = [
      entry("old-income", "INCOME", "SALARY", "100.05"),
      entry("rent", "fixed_expense", "HOUSING", "3000.10"),
      entry("loan", "FIXED_EXPENSE", "loan_installment", "1500.20"),
      entry("food", "variable_expense", "FOOD", "400.30"),
      entry("card", "variable_expense", "credit_card", "99.40"),
    ];
    expect(manual[0]?.flowType).toBe("INCOME");
    expect(manual[2]?.category).toBe("LOAN_INSTALLMENT");
    expect(manual[4]?.category).toBe("CREDIT_CARD");

    const merged = mergeManualAndRecurringCashflows(manual, [fixedIncome, legacyIncome], ["2026-12"]);
    const summary = summarizeCashflows(merged, { currency: "TRY" });

    expect(summary.totalIncome).toBe("12600.40");
    expect(summary.totalFixedExpense).toBe("4500.30");
    expect(summary.totalVariableExpense).toBe("499.70");
    expect(summary.totalExpense).toBe("5000.00");
    expect(summary.netCashflow).toBe("7600.40");
    expect(summary.savingsRatePct).toBe("60.32");
    expect(summary.incomeByCategory.SALARY).toBe("10100.15");
    expect(summary.incomeByCategory.FREELANCE).toBe("2500.25");
    expect(summary.expenseByCategory.HOUSING).toBe("3000.10");
    expect(summary.expenseByCategory.LOAN_INSTALLMENT).toBe("1500.20");
    expect(summary.expenseByCategory.FOOD).toBe("400.30");
    expect(summary.expenseByCategory.CREDIT_CARD).toBe("99.40");

    const custom = entry("aidat", "variable_expense", "Site aidatı", "12.50");
    expect(custom.category).toBe("Site aidatı");
    expect(summarizeCashflows([custom]).totalExpense).toBe("12.50");
    expect(() => entry("bad", "income", "HOUSING", "10")).toThrow();

    const html = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(CashflowBarAndCategoryCard, {
          monthlySummaries: [],
          selectedMonth: "2026-12",
          selectedMonthSummary: summary,
        }),
      ),
    );
    expect(html).toContain("Kredi / Taksit");
    expect(html).toContain("Kredi Kartı");
    expect(html).toContain("var(--accent-gold)");
    expect(html).toContain("var(--accent-primary)");
    expect(html).toContain("Konut / Kira");
  });

  it("sabit türde işaretli her ay tekrarla şablon oluşturur, işaretsiz tekil kayıt ekler", async () => {
    const onClose = vi.fn();
    const onAddCashflow = vi.fn();
    const onAddCashflowWithRecurringTemplate = vi.fn();
    const { root } = await render(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-05",
        onClose,
        onAddCashflow,
        onAddCashflowWithRecurringTemplate,
      }),
    );

    const checkbox = document.querySelector<HTMLInputElement>('[data-testid="cashflow-repeat-monthly"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox!.checked).toBe(false);
    await chooseFlowType("FIXED_INCOME");
    expect(document.body.textContent).toContain("Her ay tekrarla (düzenli şablon oluştur)");
    expect(document.body.textContent).toContain("Sabit Gelir");
    expect(document.body.textContent).toContain("Değişken Gelir");

    const amountInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(amountInput, "3500");
      amountInput.dispatchEvent(new Event("input", { bubbles: true }));
      amountInput.dispatchEvent(new Event("change", { bubbles: true }));
      checkbox!.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!.click();
    });

    expect(onAddCashflow).toHaveBeenCalledTimes(0);
    expect(onAddCashflowWithRecurringTemplate).toHaveBeenCalledTimes(1);
    expect(onAddCashflowWithRecurringTemplate.mock.calls[0]?.[0]).toMatchObject({
      flowType: "FIXED_INCOME",
      category: "SALARY",
      amount: "3500",
      flowDate: "2026-12-05",
      isRecurring: true,
    });
    expect(onAddCashflowWithRecurringTemplate.mock.calls[0]?.[1]).toMatchObject({
      flowType: "FIXED_INCOME",
      category: "SALARY",
      amount: "3500",
      dayOfMonth: 5,
      startMonth: "2026-12",
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });
});
