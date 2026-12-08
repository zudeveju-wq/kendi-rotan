// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CashflowAddSheet } from "@/components/fire/CashflowAddSheet";
import {
  QUICK_EXPENSE_TAGS,
  QUICK_INCOME_TAGS,
  resolveQuickCashflowNote,
} from "@/components/fire/cashflowLabels";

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

afterEach(() => {
  while (mountedRoots.length > 0) {
    const entry = mountedRoots.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
});

describe("3 Saniyelik Hızlı Gelir/Gider Kategori Etiketleri", () => {
  it("Gider ve Gelir türüne göre doğru hızlı kategori etiketlerini listeler", () => {
    mountElement(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-08",
        initialFlowType: "VARIABLE_EXPENSE",
        onClose: vi.fn(),
        onAddCashflow: vi.fn(),
      }),
    );

    const expenseTags = document.querySelector('[data-testid="cashflow-quick-tags"]')!;
    for (const tag of QUICK_EXPENSE_TAGS) {
      expect(expenseTags.textContent).toContain(tag.label);
    }

    const incomeBtn = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-quick-income-btn"]')!;
    act(() => {
      incomeBtn.click();
    });

    const incomeTags = document.querySelector('[data-testid="cashflow-quick-tags"]')!;
    for (const tag of QUICK_INCOME_TAGS) {
      expect(incomeTags.textContent).toContain(tag.label);
    }
  });

  it("yalnızca Tutar yaz -> Etikete dokun -> Kaydet akışıyla açıklama girmeden kayıt ekler ve etiket adını başlık yapar", () => {
    const onAddCashflow = vi.fn();
    const onClose = vi.fn();

    mountElement(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-08",
        initialFlowType: "VARIABLE_EXPENSE",
        onClose,
        onAddCashflow,
      }),
    );

    const amountInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const faturaTag = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-tag-fatura"]')!;
    const submitBtn = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;

    act(() => {
      setInputValue(amountInput, "1450");
      faturaTag.click();
    });
    act(() => {
      submitBtn.click();
    });

    expect(onAddCashflow).toHaveBeenCalledTimes(1);
    expect(onAddCashflow).toHaveBeenCalledWith({
      flowType: "VARIABLE_EXPENSE",
      category: "UTILITIES",
      amount: "1450",
      currency: "TRY",
      flowDate: "2026-12-08",
      note: "Fatura",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Gelir modunda Temettü etiketine dokunup boş açıklamayla kayıt ekler; özel açıklama girilirse onu korur", () => {
    const onAddCashflow = vi.fn();

    mountElement(
      createElement(CashflowAddSheet, {
        defaultDate: "2026-12-08",
        initialFlowType: "INCOME",
        onClose: vi.fn(),
        onAddCashflow,
      }),
    );

    const amountInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-amount-input"]')!;
    const dividendTag = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-tag-temettu"]')!;
    const noteInput = document.querySelector<HTMLInputElement>('[data-testid="cashflow-note-input"]')!;
    const submitBtn = document.querySelector<HTMLButtonElement>('[data-testid="cashflow-submit-btn"]')!;

    act(() => {
      setInputValue(amountInput, "3200");
      dividendTag.click();
      setInputValue(noteInput, "THYAO yıllık temettü");
    });
    act(() => {
      submitBtn.click();
    });

    expect(onAddCashflow).toHaveBeenCalledTimes(1);
    expect(onAddCashflow).toHaveBeenCalledWith({
      flowType: "INCOME",
      category: "DIVIDEND",
      amount: "3200",
      currency: "TRY",
      flowDate: "2026-12-08",
      note: "THYAO yıllık temettü",
    });
  });

  it("resolveQuickCashflowNote boş açıklamada seçili etiket adını, dolu açıklamada kullanıcı metnini döndürür", () => {
    const diningTag = QUICK_EXPENSE_TAGS.find((t) => t.id === "yeme-icme")!;
    expect(resolveQuickCashflowNote("   ", diningTag, "ENTERTAINMENT")).toBe("Yeme-İçme");
    expect(resolveQuickCashflowNote("Akşam yemeği", diningTag, "ENTERTAINMENT")).toBe("Akşam yemeği");
    expect(resolveQuickCashflowNote("", null, "EDUCATION")).toBe("Eğitim");
  });
});
