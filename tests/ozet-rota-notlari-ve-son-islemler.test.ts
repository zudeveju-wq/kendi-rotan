// @vitest-environment happy-dom
import React, { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import {
  OverviewRecentRecordsCard,
  selectRecentCashflows,
} from "@/components/dashboard/OverviewRecentRecordsCard";
import { OverviewRouteNotes } from "@/components/dashboard/OverviewRouteNotes";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import type { CustomCashflowCategory } from "@/components/fire/customCashflowCategories";
import type { CashflowEntry, RecurringCashflowTemplate } from "@/core/finance";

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

const SYNTHETIC_CASHFLOWS: CashflowEntry[] = [
  { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "45000.00", currency: "TRY", flowDate: "2026-12-01", isRecurring: true, note: "Aralık maaşı" },
  { id: "cf-2", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "18000.00", currency: "TRY", flowDate: "2026-12-05", isRecurring: true, note: "Ev kirası" },
  { id: "cf-3", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "1250.50", currency: "TRY", flowDate: "2026-12-10", isRecurring: false, note: "Haftalık alışveriş" },
  { id: "cf-4", flowType: "VARIABLE_EXPENSE", category: "UTILITIES", amount: "890.00", currency: "TRY", flowDate: "2026-12-12", isRecurring: false, note: "Elektrik", updatedAt: "2026-12-12T09:00:00Z" },
  { id: "cf-5", flowType: "VARIABLE_EXPENSE", category: "TRANSPORT", amount: "420.00", currency: "TRY", flowDate: "2026-12-12", isRecurring: false, note: "Yakıt", updatedAt: "2026-12-12T18:00:00Z" },
  { id: "cf-6", flowType: "INCOME", category: "DIVIDEND", amount: "3200.00", currency: "TRY", flowDate: "2026-12-15", isRecurring: false, note: "Temettü ödemesi" },
  { id: "cf-7", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "540.00", currency: "TRY", flowDate: "2026-12-17", isRecurring: false, note: "Öğle yemeği" },
];

describe("KR03-A-02 — Rota Notları ve Son İşlemler", () => {
  it("selectRecentCashflows ileri tarihli kayıtları dışlar, aynı gün dahil en güncel 5 kaydı döndürür", () => {
    const withFutureAndToday: CashflowEntry[] = [
      ...SYNTHETIC_CASHFLOWS,
      { id: "cf-today", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "180.00", currency: "TRY", flowDate: "2026-12-18", isRecurring: false, note: "Bugünkü kahve" },
      { id: "cf-future", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "999.00", currency: "TRY", flowDate: "2026-12-20", isRecurring: false, note: "İleri tarihli plan" },
    ];
    const selected = selectRecentCashflows(withFutureAndToday, 5, "2026-12-18");
    expect(selected.map((item) => item.id)).toEqual(["cf-today", "cf-7", "cf-6", "cf-5", "cf-4"]);
    // Girdi dizisi mutasyona uğramamalı
    expect(SYNTHETIC_CASHFLOWS[0]?.id).toBe("cf-1");
  });

  it("OverviewRecentRecordsCard boş durumda sakin boş mesajı gösterir", () => {
    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewRecentRecordsCard, {
          cashflows: [],
          onOpenBudgetTab: vi.fn(),
        }),
      ),
    );
    try {
      expect(host.querySelector('[data-testid="recent-records-empty"]')?.textContent).toContain("Henüz gelir veya gider kaydı yok");
      expect(host.querySelector('[data-testid="recent-records-list"]')).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("OverviewRecentRecordsCard son 5 kaydı render eder, Tümünü gör sekme geçişini tetikler ve gizlilikte maskeler", () => {
    const onOpenBudgetTab = vi.fn();
    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewRecentRecordsCard, {
          cashflows: SYNTHETIC_CASHFLOWS,
          onOpenBudgetTab,
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      const items = Array.from(host.querySelectorAll('[data-testid^="recent-record-item-"]'));
      expect(items.map((el) => el.getAttribute("data-testid"))).toEqual([
        "recent-record-item-cf-7",
        "recent-record-item-cf-6",
        "recent-record-item-cf-5",
        "recent-record-item-cf-4",
        "recent-record-item-cf-3",
      ]);

      const seeAll = host.querySelector('[data-testid="recent-records-see-all"]') as HTMLButtonElement | null;
      expect(seeAll).not.toBeNull();
      seeAll?.click();
      expect(onOpenBudgetTab).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
    }

    const noNoteMount = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewRecentRecordsCard, {
          cashflows: [
            { id: "cf-nonote", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "200.00", currency: "TRY", flowDate: "2026-12-16", isRecurring: false, note: "" },
          ],
          onOpenBudgetTab: vi.fn(),
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      const rowText = noNoteMount.host.querySelector('[data-testid="recent-record-item-cf-nonote"]')?.textContent ?? "";
      expect(rowText).toContain("Gıda");
      expect(rowText).toContain("16.12.2026");
      expect(rowText).not.toContain("Gıda · 16.12.2026");
    } finally {
      noNoteMount.cleanup();
    }

    const priv = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(OverviewRecentRecordsCard, {
          cashflows: SYNTHETIC_CASHFLOWS,
          onOpenBudgetTab: vi.fn(),
        }),
      ),
    );
    try {
      const amtText = priv.host.querySelector('[data-testid="recent-record-amount-cf-7"]')?.textContent ?? "";
      expect(amtText).toBe("****");
      expect(amtText).not.toContain("540");
    } finally {
      priv.cleanup();
    }
  });

  it("OverviewRouteNotes boş dizide null döner, cümleleri kart dizisi olarak sunar", () => {
    const emptyMount = mount(createElement(OverviewRouteNotes, { lines: [] }));
    try {
      expect(emptyMount.host.innerHTML).toBe("");
    } finally {
      emptyMount.cleanup();
    }

    const filled = mount(
      createElement(OverviewRouteNotes, {
        lines: ["İlk rota notu.", "İkinci rota notu."],
      }),
    );
    try {
      expect(filled.host.querySelector('[data-testid="overview-route-notes"]')).not.toBeNull();
      expect(filled.host.querySelectorAll('[data-testid^="route-note-card-"]')).toHaveLength(2);
      expect(filled.host.querySelector('[data-testid="overview-human-summary"]')?.textContent).toContain("İlk rota notu.");
    } finally {
      filled.cleanup();
    }
  });

  it("OverviewRecentRecordsCard bugünün ayı ve önceki aydaki aktif tekrarlayan şablonları birleştirir, ileri tarihi dışlar", () => {
    const manualRecords: CashflowEntry[] = [
      { id: "cf-m1", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "350.00", currency: "TRY", flowDate: "2026-12-03", isRecurring: false, note: "Market" },
      { id: "cf-m2", flowType: "VARIABLE_EXPENSE", category: "TRANSPORT", amount: "220.00", currency: "TRY", flowDate: "2026-12-10", isRecurring: false, note: "Ulaşım" },
    ];
    const templates: RecurringCashflowTemplate[] = [
      {
        id: "tpl-before",
        title: "Ev Kirası",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        currency: "TRY",
        dayOfMonth: 5,
        startMonth: "2026-10",
        endMonth: null,
        note: "",
        revisions: [{ effectiveFromMonth: "2026-10", amount: "18000.00" }],
        active: true,
      },
      {
        id: "tpl-after",
        title: "Aidat",
        flowType: "FIXED_EXPENSE",
        category: "UTILITIES",
        currency: "TRY",
        dayOfMonth: 25,
        startMonth: "2026-10",
        endMonth: null,
        note: "",
        revisions: [{ effectiveFromMonth: "2026-10", amount: "1200.00" }],
        active: true,
      },
    ];

    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewRecentRecordsCard, {
          cashflows: manualRecords,
          recurringTemplates: templates,
          onOpenBudgetTab: vi.fn(),
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      const items = Array.from(host.querySelectorAll('[data-testid^="recent-record-item-"]'));
      expect(items.map((el) => el.getAttribute("data-testid"))).toEqual([
        "recent-record-item-cf-m2",
        "recent-record-item-rec:tpl-before:2026-12",
        "recent-record-item-cf-m1",
        "recent-record-item-rec:tpl-after:2026-11",
        "recent-record-item-rec:tpl-before:2026-11",
      ]);
    } finally {
      cleanup();
    }
  });

  it("2 ay önceki bağsız şablon kaydını da 6 aylık Özet penceresiyle yakalar", () => {
    const manualRecords: CashflowEntry[] = [
      {
        id: "cf-1",
        flowDate: "2026-12-10",
        flowType: "INCOME",
        category: "SALARY",
        amount: "45000.00",
        currency: "TRY",
        note: "Maaş",
        isRecurring: false,
        updatedAt: "2026-12-10T09:00:00Z",
      },
    ];

    const templates: RecurringCashflowTemplate[] = [
      {
        id: "tpl-two-months-ago",
        title: "Eski Kira",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        currency: "TRY",
        dayOfMonth: 15,
        startMonth: "2026-09",
        endMonth: "2026-10",
        note: "",
        revisions: [{ effectiveFromMonth: "2026-09", amount: "15000.00" }],
        active: true,
      },
    ];

    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewRecentRecordsCard, {
          cashflows: manualRecords,
          recurringTemplates: templates,
          onOpenBudgetTab: vi.fn(),
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      const items = Array.from(host.querySelectorAll('[data-testid^="recent-record-item-"]'));
      expect(items.map((el) => el.getAttribute("data-testid"))).toEqual([
        "recent-record-item-cf-1",
        "recent-record-item-rec:tpl-two-months-ago:2026-10",
        "recent-record-item-rec:tpl-two-months-ago:2026-09",
      ]);
    } finally {
      cleanup();
    }
  });

  it("bağlı şablonda (firstOccurrenceCashflowId) başlangıç ayını tekrarlamaz, sonraki ayları gösterir", () => {
    const manualRecords: CashflowEntry[] = [
      {
        id: "cf-first",
        flowDate: "2026-09-15",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "15000.00",
        currency: "TRY",
        note: "İlk Kira",
        isRecurring: false,
        updatedAt: "2026-09-15T09:00:00Z",
      },
    ];

    const templates: RecurringCashflowTemplate[] = [
      {
        id: "tpl-linked",
        title: "Kira",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        currency: "TRY",
        dayOfMonth: 15,
        startMonth: "2026-09",
        endMonth: "2026-11",
        note: "",
        revisions: [{ effectiveFromMonth: "2026-09", amount: "15000.00" }],
        active: true,
        firstOccurrenceCashflowId: "cf-first",
      },
    ];

    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewRecentRecordsCard, {
          cashflows: manualRecords,
          recurringTemplates: templates,
          onOpenBudgetTab: vi.fn(),
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      const items = Array.from(host.querySelectorAll('[data-testid^="recent-record-item-"]'));
      expect(items.map((el) => el.getAttribute("data-testid"))).toEqual([
        "recent-record-item-rec:tpl-linked:2026-11",
        "recent-record-item-rec:tpl-linked:2026-10",
        "recent-record-item-cf-first",
      ]);
    } finally {
      cleanup();
    }
  });

  it("OverviewRecentRecordsCard özel kategori adını iç kimlik yerine kullanıcı adıyla gösterir", () => {
    const customCategories: CustomCashflowCategory[] = [
      {
        id: "cat_aidat_test",
        name: "Aidat",
        flow: "EXPENSE",
        color: "oklch(0.60 0.16 292)",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ];
    const customCashflows: CashflowEntry[] = [
      {
        id: "cf-custom-aidat",
        flowType: "FIXED_EXPENSE",
        category: "cat_aidat_test" as CashflowEntry["category"],
        amount: "1450.00",
        currency: "TRY",
        flowDate: "2026-12-16",
        isRecurring: true,
        note: "",
      },
    ];

    const { host, cleanup } = mount(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(OverviewRecentRecordsCard, {
          cashflows: customCashflows,
          customCategories,
          onOpenBudgetTab: vi.fn(),
          todayIso: "2026-12-18",
        }),
      ),
    );
    try {
      const row = host.querySelector('[data-testid="recent-record-item-cf-custom-aidat"]');
      const paragraphs = row ? Array.from(row.querySelectorAll("p")) : [];
      const titleText = paragraphs[0]?.textContent ?? "";
      const subtitleText = paragraphs[1]?.textContent ?? "";
      expect(titleText).toBe("Aidat");
      expect(subtitleText).toBe("16.12.2026");
      expect(subtitleText).not.toContain("cat_aidat_test");
    } finally {
      cleanup();
    }
  });
});
