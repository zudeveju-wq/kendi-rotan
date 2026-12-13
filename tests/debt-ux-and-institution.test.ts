// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DebtFormSheet } from "@/components/debt/DebtFormSheet";
import { DebtSection } from "@/components/debt/DebtSection";
import { DebtUpcomingStrip } from "@/components/debt/DebtUpcomingStrip";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { createDebtRecord, projectDebtLoadSixMonths } from "@/core/finance";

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

describe("Borç UX, canlı taksit hesaplama modu ve kurum/kart filtresi", () => {
  it("DebtFormSheet mod geçişi (Toplam tutardan böl <-> Aylık taksitten hesapla) alanları değiştirir ve canlı önizleme üretir", () => {
    const onSave = vi.fn();
    mountWithPrivacy(
      createElement(DebtFormSheet, {
        open: true,
        editing: null,
        existingInstitutions: ["Garanti", "Enpara"],
        onClose: () => {},
        onSave,
      }),
    );

    // Eski hesapla butonları kaldırılmış olmalı
    expect(document.body.textContent).not.toContain("Toplamdan taksiti hesapla");
    expect(document.body.textContent).not.toContain("Taksitten toplamı hesapla");

    // Mod 1: Toplam tutardan böl (varsayılan)
    expect(document.querySelector('[data-testid="debt-mode-from-total"]')?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector('[data-testid="debt-remaining-input"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="debt-monthly-input"]')).toBeNull();

    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-remaining-input"]')!, "10000");
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-remaining-installments-input"]')!, "3");

    const preview1 = document.querySelector('[data-testid="debt-live-preview"]')?.textContent ?? "";
    expect(preview1).toContain("3.333,33");
    expect(preview1).toContain("3.333,34");

    // Mod 2: Aylık taksitten hesapla
    click(document.querySelector<HTMLButtonElement>('[data-testid="debt-mode-from-monthly"]')!);
    expect(document.querySelector('[data-testid="debt-mode-from-monthly"]')?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector('[data-testid="debt-monthly-input"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="debt-remaining-input"]')).toBeNull();

    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-monthly-input"]')!, "2500");
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-remaining-installments-input"]')!, "4");

    const preview2 = document.querySelector('[data-testid="debt-live-preview"]')?.textContent ?? "";
    expect(preview2).toContain("10.000,00");

    // Takvim seçici açıklaması
    setInputValue(document.querySelector<HTMLInputElement>('[data-testid="debt-first-due-date-input"]')!, "2099-01-10");
    expect(document.querySelector('[data-testid="debt-first-due-hint"]')?.textContent).toContain("Her ayın 10. günü");
    expect(document.querySelector('[data-testid="debt-first-due-hint"]')?.textContent).toContain("Ocak 2099'den başlar");
  });

  it("DebtSection Takvime Ekle butonunu ve Garanti/Enpara kurum filtre çiplerini doğru çalıştırır", () => {
    const garanti = createDebtRecord({
      id: "d-garanti",
      title: "Televizyon",
      institution: "Garanti",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "12000.00",
      monthlyPayment: "3000.00",
      totalInstallments: 4,
      remainingInstallments: 4,
      dueDay: 15,
    });
    const enpara = createDebtRecord({
      id: "d-enpara",
      title: "İhtiyaç Kredisi",
      institution: "Enpara",
      kind: "loan",
      currency: "TRY",
      remainingAmount: "30000.00",
      monthlyPayment: "5000.00",
      dueDay: 20,
    });
    const unlabeled = createDebtRecord({
      id: "d-other",
      title: "Elden Borç",
      kind: "other",
      currency: "TRY",
      remainingAmount: "2000.00",
      monthlyPayment: "1000.00",
      dueDay: 5,
    });

    const host = mountWithPrivacy(
      createElement(DebtSection, {
        debts: [garanti, enpara, unlabeled],
        onAddDebt: () => {},
        onUpdateDebt: () => {},
        onPayDebt: () => {},
        onCloseDebtEarly: () => {},
        onDeleteDebt: () => {},
      }),
    );

    // .ics Takvim yerine Takvime Ekle
    const icsBtn = document.querySelector<HTMLButtonElement>('[data-testid="debt-ics-btn-d-garanti"]')!;
    expect(icsBtn.textContent?.trim()).toBe("Takvime Ekle");
    expect(host.textContent).not.toContain(".ics Takvim");

    // Başlangıçta Tümü: 12000 + 30000 + 2000 = 44.000,00
    expect(host.textContent).toContain("44.000,00");
    expect(document.querySelector('[data-testid="debt-filter-Garanti"]')?.textContent).toContain("Garanti (1)");
    expect(document.querySelector('[data-testid="debt-filter-Enpara"]')?.textContent).toContain("Enpara (1)");
    expect(document.querySelector('[data-testid="debt-filter-other"]')?.textContent).toContain("Diğer (1)");

    // Garanti filtresi: sadece 12.000,00 ve Televizyon görünmeli
    click(document.querySelector<HTMLButtonElement>('[data-testid="debt-filter-Garanti"]')!);
    expect(host.textContent).toContain("12.000,00");
    expect(document.querySelector('[data-testid="debt-row-d-garanti"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="debt-row-d-enpara"]')).toBeNull();
    expect(document.querySelector('[data-testid="debt-row-d-other"]')).toBeNull();

    // Enpara filtresi
    click(document.querySelector<HTMLButtonElement>('[data-testid="debt-filter-Enpara"]')!);
    expect(host.textContent).toContain("30.000,00");
    expect(document.querySelector('[data-testid="debt-row-d-enpara"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="debt-row-d-garanti"]')).toBeNull();
  });

  it("hiçbir aktif borçta kurum etiketi yoksa filtre şeridi gizlenir ve DebtUpcomingStrip bitiş satırı kırpılmaz", () => {
    const plain = createDebtRecord({
      id: "d-plain",
      title: "Kulaklık",
      kind: "installment",
      currency: "TRY",
      remainingAmount: "2000.00",
      monthlyPayment: "1000.00",
      totalInstallments: 2,
      remainingInstallments: 2,
      dueDay: 10,
    });

    mountWithPrivacy(
      createElement(DebtSection, {
        debts: [plain],
        onAddDebt: () => {},
        onUpdateDebt: () => {},
        onPayDebt: () => {},
        onCloseDebtEarly: () => {},
        onDeleteDebt: () => {},
      }),
    );
    expect(document.querySelector('[data-testid="debt-institution-filters"]')).toBeNull();

    const projection = projectDebtLoadSixMonths([plain], "2026-12-01");
    const stripHost = mountWithPrivacy(createElement(DebtUpcomingStrip, { projection }));
    expect(stripHost.textContent).toContain("Bitiş:");
    expect(stripHost.textContent).not.toContain("rahatlama");
    const finishingP = Array.from(stripHost.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("Bitiş:"),
    );
    expect(finishingP?.className).not.toContain("truncate");
  });
});
