// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FireAndCashflowPanel } from "@/components/fire/FireAndCashflowPanel";
import {
  formatShortMonthTr,
  resolveOpeningBudgetMonth,
} from "@/components/fire/cashflowLabels";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { createCashflowEntry, createRecurringTemplate } from "@/core/finance";

vi.mock("lightweight-charts", () => ({
  createChart: () => ({
    addSeries: () => ({ setData: () => {}, applyOptions: () => {} }),
    applyOptions: () => {},
    timeScale: () => ({ fitContent: () => {}, setVisibleRange: () => {} }),
    subscribeCrosshairMove: () => {},
    unsubscribeCrosshairMove: () => {},
    remove: () => {},
  }),
  AreaSeries: "AreaSeries",
  LineSeries: "LineSeries",
  CandlestickSeries: "CandlestickSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

async function mountPanel(
  props: Partial<React.ComponentProps<typeof FireAndCashflowPanel>> = {},
  defaultPrivate = false,
) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });

  const noop = () => {};
  await act(async () => {
    root.render(
      createElement(
        PrivacyProvider,
        { defaultPrivate },
        createElement(FireAndCashflowPanel, {
          annualExpense: "420000",
          expectedRealReturn: "0.05",
          currentPortfolio: "1000000",
          monthlyContribution: "25000",
          cashflows: [],
          recurringTemplates: [],
          onUpdateFireSettings: noop,
          onAddCashflow: noop,
          onRemoveCashflow: noop,
          onUpdateCashflow: noop,
          onAddRecurringTemplate: noop,
          onReviseRecurringTemplate: noop,
          onToggleRecurringTemplate: noop,
          onRemoveRecurringTemplate: noop,
          ...props,
        }),
      ),
    );
  });

  return { host, root };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

afterEach(async () => {
  while (mounted.length > 0) {
    const item = mounted.pop();
    if (item) {
      await act(async () => {
        item.root.unmount();
      });
      item.host.remove();
    }
  }
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("Paket B2-B — Bütçe & Hedef Calm Fintech Sadeleştirme", () => {
  it("2'li alt sekme: varsayılan Bütçe açık, Hedef sekmesine geçince hedef özeti + 2x2 kilometre taşları + grafik açılır", async () => {
    const { host } = await mountPanel();

    const budgetBtn = host.querySelector('[data-testid="budget-subtab-btn"]');
    const goalBtn = host.querySelector('[data-testid="goal-subtab-btn"]');
    expect(budgetBtn?.getAttribute("aria-selected")).toBe("true");
    expect(goalBtn?.getAttribute("aria-selected")).toBe("false");

    expect(host.querySelector('[data-testid="monthly-budget-header"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="budget-unified-list-card"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="cashflow-bar-chart-card"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="goal-settings-summary"]')).toBeNull();
    expect(host.querySelector('[data-testid="fire-milestones-card"]')).toBeNull();

    await act(async () => {
      goalBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(budgetBtn?.getAttribute("aria-selected")).toBe("false");
    expect(goalBtn?.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-testid="monthly-budget-header"]')).toBeNull();
    expect(host.querySelector('[data-testid="goal-settings-summary"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="fire-milestones-card"]')).not.toBeNull();
    expect(host.textContent).toContain("Hedef Projeksiyonu");
  });

  it("Tek liste kartı Bu Ayın İşlemleri ↔ Düzenli Şablonlar geçişini yapar ve sayfa içi form barındırmaz", async () => {
    const tpl = createRecurringTemplate({
      id: "tpl-kira",
      title: "Ev Kirası",
      flowType: "FIXED_EXPENSE",
      category: "HOUSING",
      amount: "22000",
      currency: "TRY",
      dayOfMonth: 5,
      startMonth: "2026-12",
    });

    const { host } = await mountPanel({ recurringTemplates: [tpl] });

    expect(host.querySelectorAll("form").length).toBe(0);
    expect(host.querySelector('[data-testid="manual-cashflow-list-section"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="recurring-templates-section"]')).toBeNull();

    const recurringTabBtn = host.querySelector('[data-testid="budget-list-tab-recurring"]');
    await act(async () => {
      recurringTabBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(host.querySelector('[data-testid="manual-cashflow-list-section"]')).toBeNull();
    expect(host.querySelector('[data-testid="recurring-templates-section"]')).not.toBeNull();
    expect(host.querySelectorAll("form").length).toBe(0);
    expect(host.querySelector('[data-testid="recurring-open-add-sheet-btn"]')).not.toBeNull();
  });

  it("Çekmece formlar: + Şablon Ekle ve Zam / Güncelle çekmeceleri üzerinden ekleme ve revizyon çalışır", async () => {
    const onAddRecurringTemplate = vi.fn();
    const onReviseRecurringTemplate = vi.fn();
    const tpl = createRecurringTemplate({
      id: "tpl-maas",
      title: "Aylık Maaş",
      flowType: "FIXED_INCOME",
      category: "SALARY",
      amount: "90000",
      currency: "TRY",
      dayOfMonth: 1,
      startMonth: "2026-10",
    });

    const { host } = await mountPanel({
      recurringTemplates: [tpl],
      onAddRecurringTemplate,
      onReviseRecurringTemplate,
    });

    await act(async () => {
      host
        .querySelector('[data-testid="budget-list-tab-recurring"]')
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    await act(async () => {
      host
        .querySelector('[data-testid="recurring-open-add-sheet-btn"]')
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const createSheet = document.body.querySelector('[data-testid="recurring-template-sheet"]');
    expect(createSheet).not.toBeNull();

    await act(async () => {
      setInputValue(
        createSheet!.querySelector('[data-testid="recurring-title-input"]') as HTMLInputElement,
        "İnternet",
      );
      setInputValue(
        createSheet!.querySelector('[data-testid="recurring-amount-input"]') as HTMLInputElement,
        "750",
      );
      setInputValue(
        createSheet!.querySelector('[data-testid="recurring-start-month-input"]') as HTMLInputElement,
        "2026-12",
      );
    });

    await act(async () => {
      createSheet!.querySelector("form")?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(onAddRecurringTemplate).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[data-testid="recurring-template-sheet"]')).toBeNull();

    await act(async () => {
      host
        .querySelector('[data-testid="recurring-revise-btn-tpl-maas"]')
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const reviseSheet = document.body.querySelector('[data-testid="recurring-revise-sheet"]');
    expect(reviseSheet).not.toBeNull();

    await act(async () => {
      setInputValue(
        reviseSheet!.querySelector('[data-testid="recurring-rev-month-tpl-maas"]') as HTMLInputElement,
        "2027-01",
      );
      setInputValue(
        reviseSheet!.querySelector('[data-testid="recurring-rev-amount-tpl-maas"]') as HTMLInputElement,
        "105000",
      );
    });

    await act(async () => {
      reviseSheet!.querySelector("form")?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(onReviseRecurringTemplate).toHaveBeenCalledWith("tpl-maas", "2027-01", "105000");
    expect(document.body.querySelector('[data-testid="recurring-revise-sheet"]')).toBeNull();
  });

  it("Hedef sekmesinde Düzenle çekmecesi açılır ve Gizlilik Modunda ham tutarı sızdırmaz", async () => {
    const onUpdateFireSettings = vi.fn();
    const { host } = await mountPanel(
      {
        initialSubTab: "goal",
        annualExpense: "543210",
        onUpdateFireSettings,
      },
      true,
    );

    const summary = host.querySelector('[data-testid="goal-settings-summary"]');
    expect(summary?.textContent).toContain("****");
    expect(summary?.textContent).not.toContain("543210");

    await act(async () => {
      host
        .querySelector('[data-testid="goal-settings-edit-btn"]')
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const sheet = document.body.querySelector('[data-testid="fire-settings-sheet"]');
    expect(sheet).not.toBeNull();
    const expenseInput = sheet!.querySelector('[data-testid="fire-annual-expense-input"]') as HTMLInputElement;
    expect(expenseInput.getAttribute("placeholder")).toBe("****");
    expect(expenseInput.value).toBe("");
    expect(sheet!.textContent).not.toContain("543210");

    await act(async () => {
      setInputValue(
        sheet!.querySelector('[data-testid="real-return-pct-input"]') as HTMLInputElement,
        "6",
      );
      sheet!.querySelector("form")?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(onUpdateFireSettings).toHaveBeenCalledWith({ expectedRealReturn: "0.06" });
    expect(document.body.querySelector('[data-testid="fire-settings-sheet"]')).toBeNull();
  });

  it("2x2 kilometre taşı ızgarası ve Hedef Süresi dili kullanılır (FIRE jargonu görünmez)", async () => {
    const { host } = await mountPanel({ initialSubTab: "goal" });

    const list = host.querySelector('[data-testid="fire-milestones-card"] ul');
    expect(list?.className).toContain("grid-cols-2");
    expect(host.textContent).toContain("Hedef Kilometre Taşları");
    expect(host.textContent).toContain("Tahmini Hedef Süresi");
    expect(host.textContent).not.toMatch(/\bFIRE\b/);
  });

  it("Oca 27 regresyonu: gelecek kayıt varken grafik 2027-01 sızdırmaz, açılış ayı geçmişte kalır ve formatShortMonthTr apostrof kullanır", async () => {
    expect(formatShortMonthTr("2027-01")).toBe("Oca '27");
    expect(formatShortMonthTr("2026-12")).toBe("Ara '26");

    const novEntry = createCashflowEntry({
      id: "cf-nov",
      flowType: "INCOME",
      category: "SALARY",
      amount: "80000",
      currency: "TRY",
      flowDate: "2026-11-10",
    });
    const jan27Entry = createCashflowEntry({
      id: "cf-jan27",
      flowType: "INCOME",
      category: "SALARY",
      amount: "95000",
      currency: "TRY",
      flowDate: "2027-01-05",
    });

    expect(resolveOpeningBudgetMonth([novEntry, jan27Entry], [], "2026-12")).toBe("2026-11");
    expect(resolveOpeningBudgetMonth([jan27Entry], [], "2026-12")).toBe("2027-01");

    const decEntry = createCashflowEntry({
      id: "cf-dec",
      flowType: "INCOME",
      category: "SALARY",
      amount: "85000",
      currency: "TRY",
      flowDate: "2026-12-05",
    });

    // Grafik "bugun"e bagli: test hangi gun kosarsa kossun Aralik 2026 sinanir.
    vi.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
    const { host } = await mountPanel({
      cashflows: [decEntry, jan27Entry],
    });

    const chart = host.querySelector('[data-testid="cashflow-bar-chart-card"]');
    expect(chart).not.toBeNull();
    expect(chart?.querySelector('[data-period="2026-12"]')).not.toBeNull();
    expect(chart?.querySelector('[data-period="2027-01"]')).toBeNull();
    expect(chart?.textContent).not.toContain("Oca '27");
  });
});
