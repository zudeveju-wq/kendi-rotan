// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addDebtToState,
  makeDeterministicDebtCashflowId,
  payDebtInState,
} from "@/components/dashboard/debtWrites";
import { createDefaultState, getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { DebtFormSheet } from "@/components/debt/DebtFormSheet";
import { DebtSection } from "@/components/debt/DebtSection";
import { DebtUpcomingStrip } from "@/components/debt/DebtUpcomingStrip";
import { BudgetUnifiedListCard } from "@/components/fire/BudgetUnifiedListCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import {
  createCashflowEntry,
  createDebtRecord,
  projectDebtLoadSixMonths,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

function mountWithPrivacy(node: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  act(() => {
    root.render(createElement(PrivacyProvider, null, node));
  });
  return host;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    nativeSetter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  act(() => {
    nativeSetter?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function click(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

afterEach(() => {
  for (const root of mounted.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("v1.1 Paket 2.7: Kredi kartı ekstresi, 4 durumlu görsel hiyerarşi ve bütçe netliği", () => {
  it("DebtFormSheet Kredi Kartı türünde taksit ve otomatik düşüm alanlarını gizler, temiz payload kaydeder", () => {
    const onSave = vi.fn();
    mountWithPrivacy(
      createElement(DebtFormSheet, {
        open: true,
        editing: null,
        onClose: () => {},
        onSave,
      }),
    );

    const kindSelect = document.querySelector<HTMLSelectElement>('[data-testid="debt-kind-select"]')!;
    setSelectValue(kindSelect, "credit_card");

    expect(document.querySelector('[data-testid="debt-mode-from-total"]')).toBeNull();
    expect(document.querySelector('[data-testid="debt-mode-from-monthly"]')).toBeNull();
    expect(document.querySelector('[data-testid="debt-remaining-installments-input"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Ödeme gününde taksiti otomatik düş");
    expect(document.body.textContent).toContain("Dönem Borcu / Kalan Bakiye (TRY)");
    expect(document.body.textContent).toContain("Son Ödeme Tarihi");

    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-title-input"]')!, "Enpara Ekstre");
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-institution-input"]')!, "Enpara");
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-remaining-input"]')!, "12500");
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-first-due-date-input"]')!, "2027-01-13");

    const form = document.querySelector("form")!;
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]![0];
    expect(saved.kind).toBe("credit_card");
    expect(saved.remainingAmount).toBe("12500");
    expect(saved.monthlyPayment).toBeUndefined();
    expect(saved.remainingInstallments).toBeUndefined();
    expect(saved.totalInstallments).toBeUndefined();
    expect(saved.autoPayEnabled).toBe(false);
    expect(saved.autoPostToCashflow).toBe(false);
  });

  it("DebtSection ekstre/taksit gruplarını ayırır, kısmi ödemeyi ve ikincil Ödedim butonunu doğru gösterir", () => {
    const todayIso = getTodayIsoDate();
    const currentYm = todayIso.slice(0, 7);
    const onUpdateDebt = vi.fn();

    const card = createDebtRecord({
      id: "cc-1",
      title: "Garanti Bonus Ekstre",
      institution: "Garanti",
      kind: "credit_card",
      currency: "TRY",
      remainingAmount: "6000.00",
      dueDay: Number(todayIso.slice(8, 10)),
      processedMonths: [currentYm],
    });
    const paidInstallment = createDebtRecord({
      id: "inst-paid",
      title: "Laptop Taksiti",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "4000.00",
      monthlyPayment: "2000.00",
      dueDay: Number(todayIso.slice(8, 10)),
      processedMonths: [currentYm],
    });
    const autoInstallment = createDebtRecord({
      id: "inst-auto",
      title: "Telefon Taksiti",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "6000.00",
      monthlyPayment: "1000.00",
      firstDueDate: "2099-01-20",
      autoPayEnabled: true,
    });

    const partialPayment = createCashflowEntry({
      id: makeDeterministicDebtCashflowId("cc-1", currentYm),
      flowType: "VARIABLE_EXPENSE",
      category: "CREDIT_CARD",
      amount: "4000.00",
      currency: "TRY",
      flowDate: todayIso,
      isRecurring: false,
      note: `Garanti Bonus Ekstre (${currentYm})`,
      updatedAt: `${todayIso}T10:00:00.000Z`,
    });

    const host = mountWithPrivacy(
      createElement(DebtSection, {
        debts: [card, paidInstallment, autoInstallment],
        cashflows: [partialPayment],
        onAddDebt: () => {},
        onUpdateDebt,
        onPayDebt: () => {},
        onCloseDebtEarly: () => {},
        onDeleteDebt: () => {},
      }),
    );

    expect(document.querySelector('[data-testid="debt-group-credit-cards"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="debt-group-installments"]')).toBeTruthy();
    expect(host.textContent).toContain("Kredi Kartı Ekstreleri");
    expect(host.textContent).toContain("Taksitler & Krediler");

    // Kısmi ödenen ekstre kartı
    const cardRow = document.querySelector('[data-testid="debt-row-cc-1"]')!;
    expect(cardRow.getAttribute("data-debt-state")).toBe("partial");
    expect(cardRow.textContent).toContain("Kısmi ödendi");
    expect(cardRow.textContent).toContain("Bu ay ödenen:");
    expect(cardRow.textContent).toContain("4.000,00");
    expect(document.querySelector('[data-testid="debt-partial-progress-cc-1"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="debt-pay-btn-cc-1"]')?.className).toContain("kr-btn-primary");

    // Bu ay ödenmiş taksit -> ikincil gri Ödedim + ✓ Bu ay ödendi
    const paidRow = document.querySelector('[data-testid="debt-row-inst-paid"]')!;
    expect(paidRow.getAttribute("data-debt-state")).toBe("paid_this_month");
    expect(paidRow.textContent).toContain("Bu ay ödendi");
    expect(document.querySelector('[data-testid="debt-pay-btn-inst-paid"]')?.className).toContain("kr-btn-secondary");

    // Otomatik taksit -> ikincil gri Ödedim + ↻ Otomatik
    const autoRow = document.querySelector('[data-testid="debt-row-inst-auto"]')!;
    expect(autoRow.getAttribute("data-debt-state")).toBe("auto_scheduled");
    expect(autoRow.textContent).toContain("Otomatik");
    expect(document.querySelector('[data-testid="debt-pay-btn-inst-auto"]')?.className).toContain("kr-btn-secondary");

    // DebtUpcomingStrip alt notu (taksitsiz kart ekstresi mevcut)
    expect(document.querySelector('[data-testid="debt-upcoming-strip-note"]')?.textContent).toContain(
      "Taksitsiz kart ekstresi hariç",
    );

    // Yeni Ekstre penceresi -> dönemi sıfırlar
    click(document.querySelector<HTMLButtonElement>('[data-testid="debt-reset-statement-btn-cc-1"]')!);
    expect(document.querySelector('[data-testid="debt-statement-reset-sheet"]')).toBeTruthy();
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-reset-amount-input"]')!, "18000");
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-reset-due-date-input"]')!, "2027-01-15");
    act(() => {
      document
        .querySelector('[data-testid="debt-statement-reset-sheet"] form')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onUpdateDebt).toHaveBeenCalledWith(
      "cc-1",
      expect.objectContaining({
        remainingAmount: "18000",
        firstDueDate: "2027-01-15",
        dueDay: 15,
        processedMonths: [],
      }),
    );
  });

  it("BudgetUnifiedListCard borç ödemesi satırında Tekrarlayan yerine Borç Ödemesi rozeti ve başlıkta borç adı gösterir", () => {
    const entry = createCashflowEntry({
      id: makeDeterministicDebtCashflowId("cc-1", "2026-12"),
      flowType: "VARIABLE_EXPENSE",
      category: "CREDIT_CARD",
      amount: "4000.00",
      currency: "TRY",
      flowDate: "2026-12-13",
      isRecurring: false,
      note: "Enpara Ekstre (2026-12)",
      updatedAt: "2026-12-13T10:00:00.000Z",
    });

    const host = mountWithPrivacy(
      createElement(BudgetUnifiedListCard, {
        selectedMonth: "2026-12",
        allManualCashflows: [entry],
        selectedMonthEntries: [entry],
        recurringTemplates: [],
        onRemoveCashflow: () => {},
        onUpdateCashflow: () => {},
        onOpenAddCashflowSheet: () => {},
      }),
    );

    expect(host.textContent).toContain("Enpara Ekstre (2026-12)");
    expect(host.textContent).toContain("Borç Ödemesi");
    expect(host.textContent).not.toContain("Tekrarlayan");
  });

  it("payDebtInState kredi kartında aynı ay 2. kısmi ödemeyi ilkini ezmeden kaydeder (isRecurring: false)", () => {
    const base = { ...createDefaultState(), cashflows: [], debts: [] };
    const { state: s1, created } = addDebtToState(base, {
      title: "Enpara Ekstre",
      kind: "credit_card",
      currency: "TRY",
      remainingAmount: "10000.00",
      dueDay: 20,
    });
    const r1 = payDebtInState(s1, created.id, {
      amount: "3000.00",
      yearMonth: "2026-12",
      flowDate: "2026-12-10",
      postToCashflow: true,
    });
    const r2 = payDebtInState(r1.state, created.id, {
      amount: "2000.00",
      yearMonth: "2026-12",
      flowDate: "2026-12-13",
      postToCashflow: true,
    });

    expect(r2.state.cashflows).toHaveLength(2);
    expect(r2.state.cashflows[0]?.isRecurring).toBe(false);
    expect(r2.state.cashflows[1]?.isRecurring).toBe(false);
    expect(r2.state.cashflows[0]?.id).toBe(makeDeterministicDebtCashflowId(created.id, "2026-12"));
    expect(r2.state.cashflows[1]?.id).toBe(`${makeDeterministicDebtCashflowId(created.id, "2026-12")}:p2`);
    expect(r2.state.debts![0]!.remainingAmount).toBe("5000.00");
  });

  it("DebtUpcomingStrip taksitsiz borç olmadığında alt notu gizler", () => {
    const inst = createDebtRecord({
      id: "d-1",
      title: "Taksit",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "2000.00",
      monthlyPayment: "1000.00",
      dueDay: 10,
    });
    const proj = projectDebtLoadSixMonths([inst], "2026-12-01");
    mountWithPrivacy(createElement(DebtUpcomingStrip, { projection: proj, hasExcludedNonInstallment: false }));
    expect(document.querySelector('[data-testid="debt-upcoming-strip-note"]')).toBeNull();
  });
});
