// @vitest-environment happy-dom
import Decimal from "decimal.js";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertLinkedCashflowDateWithinStartMonth,
  isFlowDateWithinStartMonth,
} from "@/components/dashboard/linkedCashflowDateGuard";
import { createDefaultState, STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { applyCashflowUpdate } from "@/components/dashboard/recordCrud";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { CashflowEditSheet } from "@/components/records/CashflowEditSheet";
import type { CashflowEntry, RecurringCashflowTemplate } from "@/core/finance";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function makeCashflow(overrides: Partial<CashflowEntry> = {}): CashflowEntry {
  return {
    id: "cf-1",
    flowType: "VARIABLE_EXPENSE",
    category: "FOOD",
    amount: "123.45",
    currency: "TRY",
    flowDate: "2026-12-14",
    isRecurring: true,
    note: "Aylık Kayıt",
    ...overrides,
  };
}

function makeTemplate(overrides: Partial<RecurringCashflowTemplate> = {}): RecurringCashflowTemplate {
  return {
    id: "tpl-1",
    title: "Aylık Kayıt",
    flowType: "VARIABLE_EXPENSE",
    category: "FOOD",
    currency: "TRY",
    dayOfMonth: 14,
    startMonth: "2026-12",
    endMonth: null,
    active: true,
    note: "Aylık Kayıt",
    firstOccurrenceCashflowId: "cf-1",
    revisions: [{ effectiveFromMonth: "2026-12", amount: "123.45" }],
    ...overrides,
  };
}

describe("KR-KASA-TUTAR-01-R4 · Tarih koruması uç durumlar, geçersiz startMonth ve yapısal hata", () => {
  const roots: Root[] = [];

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("bağlı şablonun startMonth değeri bozukken fail-closed reddeder ve state/localStorage değişmez", () => {
    for (const badMonth of ["", "2026-13", "2026-00", "bozuk"]) {
      expect(isFlowDateWithinStartMonth("2026-12-14", badMonth)).toBe(false);
      const badTpl = makeTemplate({ startMonth: badMonth });
      expect(() =>
        assertLinkedCashflowDateWithinStartMonth([badTpl], "cf-1", "2026-12-14"),
      ).toThrow();

      const state = {
        ...createDefaultState(),
        isDemoData: false,
        cashflows: [makeCashflow()],
        recurringTemplates: [badTpl],
      };
      const serialized = JSON.stringify(state);
      window.localStorage.setItem(STORAGE_KEY, serialized);

      expect(() =>
        applyCashflowUpdate(state, "cf-1", { flowDate: "2026-12-20", amount: "234.56" }),
      ).toThrow();
      expect(state.cashflows[0]?.flowDate).toBe("2026-12-14");
      expect(new Decimal(state.cashflows[0]!.amount).equals(new Decimal("123.45"))).toBe(true);
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(serialized);
    }
  });

  it("bağlı gelir kaydında ay dışı düzenlemeyi reddeder, aynı ayda kabul eder", () => {
    const income = makeCashflow({
      id: "cf-inc-1",
      flowType: "FIXED_INCOME",
      category: "SALARY",
      amount: "45000.50",
      flowDate: "2026-12-05",
      note: "Aylık Maaş",
    });
    const incomeTpl = makeTemplate({
      id: "tpl-inc-1",
      title: "Aylık Maaş",
      flowType: "FIXED_INCOME",
      category: "SALARY",
      dayOfMonth: 5,
      startMonth: "2026-12",
      firstOccurrenceCashflowId: "cf-inc-1",
      revisions: [{ effectiveFromMonth: "2026-12", amount: "45000.50" }],
    });
    const state = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [income],
      recurringTemplates: [incomeTpl],
    };

    expect(() =>
      applyCashflowUpdate(state, "cf-inc-1", { flowDate: "2027-01-05", amount: "46000.75" }),
    ).toThrow(/Aralık 2026/);
    expect(state.cashflows[0]?.flowDate).toBe("2026-12-05");
    expect(new Decimal(state.cashflows[0]!.amount).equals(new Decimal("45000.50"))).toBe(true);

    const updated = applyCashflowUpdate(state, "cf-inc-1", {
      flowDate: "2026-12-28",
      amount: "46000.75",
    });
    expect(updated.cashflows[0]?.flowDate).toBe("2026-12-28");
    expect(new Decimal(updated.cashflows[0]!.amount).equals(new Decimal("46000.75"))).toBe(true);
    expect(updated.recurringTemplates?.[0]?.dayOfMonth).toBe(5);
  });

  it("pasif şablonun bağlı ilk kaydında ay dışı düzenlemeyi reddeder, aynı ayda kabul eder", () => {
    const passiveTpl = makeTemplate({ active: false });
    const state = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [makeCashflow()],
      recurringTemplates: [passiveTpl],
    };

    expect(() => applyCashflowUpdate(state, "cf-1", { flowDate: "2027-01-14" })).toThrow(
      /Aralık 2026/,
    );
    expect(state.cashflows[0]?.flowDate).toBe("2026-12-14");

    const updated = applyCashflowUpdate(state, "cf-1", { flowDate: "2026-12-01", amount: "150.25" });
    expect(updated.cashflows[0]?.flowDate).toBe("2026-12-01");
    expect(new Decimal(updated.cashflows[0]!.amount).equals(new Decimal("150.25"))).toBe(true);
  });

  it("Şubat 28/29 (2026 ve 2028 artık yıl), 30/31 günlük aylar ve yıl geçişi sınırlarını doğrular", () => {
    // 2026 Şubat (artık yıl değil): 28 kabul, 29 takvim hatası, 1 Mart ay dışı
    const feb2026 = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [makeCashflow({ flowDate: "2026-02-10" })],
      recurringTemplates: [makeTemplate({ startMonth: "2026-02", dayOfMonth: 10 })],
    };
    expect(applyCashflowUpdate(feb2026, "cf-1", { flowDate: "2026-02-28" }).cashflows[0]?.flowDate).toBe(
      "2026-02-28",
    );
    expect(() => applyCashflowUpdate(feb2026, "cf-1", { flowDate: "2026-02-29" })).toThrow();
    expect(() => applyCashflowUpdate(feb2026, "cf-1", { flowDate: "2026-03-01" })).toThrow(/Şubat 2026/);

    // 2028 Şubat (artık yıl): 29 kabul, 1 Mart ay dışı
    const feb2028 = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [makeCashflow({ flowDate: "2028-02-10" })],
      recurringTemplates: [makeTemplate({ startMonth: "2028-02", dayOfMonth: 10 })],
    };
    expect(applyCashflowUpdate(feb2028, "cf-1", { flowDate: "2028-02-29" }).cashflows[0]?.flowDate).toBe(
      "2028-02-29",
    );
    expect(() => applyCashflowUpdate(feb2028, "cf-1", { flowDate: "2028-03-01" })).toThrow(/Şubat 2028/);

    // 30 günlük ay (Nisan 2026) ve 31 günlük ay (Mart 2026)
    const apr2026 = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [makeCashflow({ flowDate: "2026-04-15" })],
      recurringTemplates: [makeTemplate({ startMonth: "2026-04", dayOfMonth: 15 })],
    };
    expect(applyCashflowUpdate(apr2026, "cf-1", { flowDate: "2026-04-30" }).cashflows[0]?.flowDate).toBe(
      "2026-04-30",
    );
    expect(() => applyCashflowUpdate(apr2026, "cf-1", { flowDate: "2026-04-31" })).toThrow();
    expect(() => applyCashflowUpdate(apr2026, "cf-1", { flowDate: "2026-05-01" })).toThrow(/Nisan 2026/);

    const mar2026 = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [makeCashflow({ flowDate: "2026-03-15" })],
      recurringTemplates: [makeTemplate({ startMonth: "2026-03", dayOfMonth: 15 })],
    };
    expect(applyCashflowUpdate(mar2026, "cf-1", { flowDate: "2026-03-31" }).cashflows[0]?.flowDate).toBe(
      "2026-03-31",
    );
    expect(() => applyCashflowUpdate(mar2026, "cf-1", { flowDate: "2026-04-01" })).toThrow(/Mart 2026/);

    // Yıl geçişi (2026-12 -> 2027-01 ve 2026-11)
    const dec2026 = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [makeCashflow({ flowDate: "2026-12-14" })],
      recurringTemplates: [makeTemplate({ startMonth: "2026-12", dayOfMonth: 14 })],
    };
    expect(applyCashflowUpdate(dec2026, "cf-1", { flowDate: "2026-12-31" }).cashflows[0]?.flowDate).toBe(
      "2026-12-31",
    );
    expect(() => applyCashflowUpdate(dec2026, "cf-1", { flowDate: "2027-01-01" })).toThrow(/Aralık 2026/);
    expect(() => applyCashflowUpdate(dec2026, "cf-1", { flowDate: "2026-11-30" })).toThrow(/Aralık 2026/);
  });

  it("bağsız eski kayıtlar (gelir ve gider) başka aya düzenlenebilir", () => {
    const legacyExpense = makeCashflow({ id: "cf-old-exp", flowDate: "2026-10-12", amount: "99.90" });
    const legacyIncome = makeCashflow({
      id: "cf-old-inc",
      flowType: "FIXED_INCOME",
      category: "SALARY",
      flowDate: "2026-10-01",
      amount: "12500.00",
    });
    const unlinkedTpl = makeTemplate({ id: "tpl-old", firstOccurrenceCashflowId: undefined });
    const state = {
      ...createDefaultState(),
      isDemoData: false,
      cashflows: [legacyExpense, legacyIncome],
      recurringTemplates: [unlinkedTpl],
    };

    const s1 = applyCashflowUpdate(state, "cf-old-exp", { flowDate: "2027-02-28", amount: "105.10" });
    expect(s1.cashflows[0]?.flowDate).toBe("2027-02-28");
    expect(new Decimal(s1.cashflows[0]!.amount).equals(new Decimal("105.10"))).toBe(true);

    const s2 = applyCashflowUpdate(s1, "cf-old-inc", { flowDate: "2027-03-31", amount: "13000.25" });
    expect(s2.cashflows[1]?.flowDate).toBe("2027-03-31");
    expect(new Decimal(s2.cashflows[1]!.amount).equals(new Decimal("13000.25"))).toBe(true);
  });

  it("CashflowEditSheet Türkçe metne bağlı olmadan yapısal hata kodunu tarih alanına yönlendirir ve geçersiz startMonth durumunda formu korur", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    const onClose = vi.fn();
    const onSave = vi.fn(() => {
      const err = new Error("Tarih kısıtı ihlali.") as Error & { code: string };
      err.code = "LINKED_CASHFLOW_DATE_OUT_OF_START_MONTH";
      throw err;
    });

    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          null,
          React.createElement(CashflowEditSheet, {
            entry: makeCashflow(),
            onClose,
            onSave,
          }),
        ),
      );
    });

    const dateInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-date"]')!;
    const amountInput = document.body.querySelector<HTMLInputElement>('[data-testid="cashflow-edit-amount"]')!;
    const saveBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-edit-save"]')!;

    await act(async () => {
      setInputValue(amountInput, "234,56");
      setInputValue(dateInput, "2026-12-20");
    });
    await act(async () => {
      saveBtn.click();
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(dateInput.getAttribute("aria-invalid")).toBe("true");
    expect(dateInput.getAttribute("aria-describedby")).toBe("cashflow-edit-date-error");
    const dateAlert = document.body.querySelector('[data-testid="cashflow-edit-date-error"]');
    expect(dateAlert?.getAttribute("role")).toBe("alert");
    expect(dateAlert?.textContent).toBe("Tarih kısıtı ihlali.");
    expect(amountInput.value).toBe("234,56");

    // Geçersiz linkedStartMonth ("2026-13") ile doğrudan form içinde reddedilir
    const onSaveInvalid = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(
          PrivacyProvider,
          null,
          React.createElement(CashflowEditSheet, {
            entry: makeCashflow(),
            linkedStartMonth: "2026-13",
            onClose,
            onSave: onSaveInvalid,
          }),
        ),
      );
    });

    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="cashflow-edit-save"]')!.click();
    });

    expect(onSaveInvalid).not.toHaveBeenCalled();
    expect(dateInput.getAttribute("aria-invalid")).toBe("true");
    expect(document.body.querySelector('[data-testid="cashflow-edit-date-error"]')?.getAttribute("role")).toBe(
      "alert",
    );
  });
});
