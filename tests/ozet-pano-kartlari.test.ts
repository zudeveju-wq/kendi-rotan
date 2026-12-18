// @vitest-environment happy-dom
import React, { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { summarizeActiveMonthCashflow } from "@/components/dashboard/activeMonthCashflowSummary";
import { OverviewDebtCard } from "@/components/dashboard/OverviewDebtCard";
import { OverviewMonthCard } from "@/components/dashboard/OverviewMonthCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import type { CashflowEntry, DebtRecord } from "@/core/finance";

function mount(element: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(element));
  return {
    host,
    cleanup: () => {
      flushSync(() => root.unmount());
      host.remove();
    },
  };
}

function makeDebt(overrides: Partial<DebtRecord> & Pick<DebtRecord, "id" | "title">): DebtRecord {
  return {
    kind: "installment",
    currency: "TRY",
    remainingAmount: "0.00",
    includeInNetWorth: true,
    autoPayEnabled: false,
    autoPostToCashflow: false,
    processedMonths: [],
    status: "active",
    updatedAt: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

describe("KR03-A-02B — Özet Bu Ay ve Borç Özeti Kartları", () => {
  it("T1: Bu Ay kartı Aralık 2026 sentetik verisinde net 25.749,50 TL ve tasarruf %57,22 gösterir", () => {
    const entries: CashflowEntry[] = [
      { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "45000.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: false, note: "Maaş" },
      { id: "cf-2", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "18000.00", currency: "TRY", flowDate: "2026-12-05", isRecurring: false, note: "Kira" },
      { id: "cf-3", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "1250.50", currency: "TRY", flowDate: "2026-12-10", isRecurring: false, note: "Alışveriş" },
    ];
    const summary = summarizeActiveMonthCashflow(entries, [], "2026-12");
    const onOpenBudgetTab = vi.fn();

    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewMonthCard, { summary, onOpenBudgetTab }),
      ),
    );
    try {
      expect(host.querySelector('[data-testid="overview-month-net"]')?.textContent).toContain("25.749,50");
      expect(host.querySelector('[data-testid="overview-month-savings-rate"]')?.textContent).toContain("%57,22");
      expect(host.querySelector('[data-testid="overview-month-income"]')?.textContent).toContain("45.000,00");
      expect(host.querySelector('[data-testid="overview-month-expense"]')?.textContent).toContain("19.250,50");

      const goBtn = host.querySelector('[data-testid="overview-month-go-budget"]') as HTMLButtonElement | null;
      goBtn?.click();
      expect(onOpenBudgetTab).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
    }

    const priv = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(OverviewMonthCard, { summary, onOpenBudgetTab: vi.fn() }),
      ),
    );
    try {
      expect(priv.host.querySelector('[data-testid="overview-month-net"]')?.textContent).toBe("****");
      expect(priv.host.querySelector('[data-testid="overview-month-savings-rate"]')?.textContent).toBe("****");
    } finally {
      priv.cleanup();
    }

    const emptySummary = summarizeActiveMonthCashflow([], [], "2026-12");
    const emptyMount = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewMonthCard, { summary: emptySummary, onOpenBudgetTab: vi.fn() }),
      ),
    );
    try {
      expect(emptyMount.host.querySelector('[data-testid="overview-month-empty"]')).not.toBeNull();
    } finally {
      emptyMount.cleanup();
    }
  });

  it("T2: Borç özeti kartı aktif borçları toplar (58.950,00 TL / 9.150,00 TL / 2), kapalı ve silinmişi dışlar", () => {
    const debts: DebtRecord[] = [
      makeDebt({ id: "d1", title: "Taksit 1", remainingAmount: "10500.00", monthlyPayment: "4500.00", status: "active" }),
      makeDebt({ id: "d2", title: "Taksit 2", remainingAmount: "48450.00", monthlyPayment: "4650.00", status: "active" }),
      makeDebt({ id: "d3", title: "Kapalı", remainingAmount: "0.00", monthlyPayment: "1000.00", status: "paid" }),
      makeDebt({ id: "d4", title: "Silinmiş", remainingAmount: "9999.00", monthlyPayment: "500.00", status: "active", deletedAt: "2026-12-01T00:00:00Z" }),
    ];
    const onOpenDebtsTab = vi.fn();

    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewDebtCard, {
          debts,
          usdTryRate: "35.00",
          onOpenDebtsTab,
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      expect(host.querySelector('[data-testid="overview-debt-total"]')?.textContent).toContain("58.950,00");
      expect(host.querySelector('[data-testid="overview-debt-monthly"]')?.textContent).toContain("9.150,00");
      expect(host.querySelector('[data-testid="overview-debt-active-count"]')?.textContent?.trim()).toBe("2");
      expect(host.querySelector('[data-testid="overview-debt-next"]')?.textContent).toContain("9.150,00");

      const goBtn = host.querySelector('[data-testid="overview-debt-go-debts"]') as HTMLButtonElement | null;
      goBtn?.click();
      expect(onOpenDebtsTab).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
    }

    const emptyMount = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewDebtCard, {
          debts: [],
          usdTryRate: "35.00",
          onOpenDebtsTab: vi.fn(),
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      expect(emptyMount.host.querySelector('[data-testid="overview-debt-empty"]')).not.toBeNull();
    } finally {
      emptyMount.cleanup();
    }

    const priv = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(OverviewDebtCard, {
          debts,
          usdTryRate: "35.00",
          onOpenDebtsTab: vi.fn(),
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      expect(priv.host.querySelector('[data-testid="overview-debt-total"]')?.textContent).toBe("****");
      expect(priv.host.querySelector('[data-testid="overview-debt-monthly"]')?.textContent).toBe("****");
    } finally {
      priv.cleanup();
    }
  });
});
