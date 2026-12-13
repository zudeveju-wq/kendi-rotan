// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DebtItemCard } from "@/components/debt/DebtItemCard";
import { computePartialProgress } from "@/components/debt/debtProgress";
import { CashflowBarAndCategoryCard } from "@/components/fire/CashflowBarAndCategoryCard";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import Decimal from "decimal.js";
import {
  PRIVACY_MASK,
  createCashflowEntry,
  createDebtRecord,
  summarizeCashflows,
  type MonthlyCashflowSummary,
} from "@/core/finance";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function mount(node: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => {
    root.render(node);
  });
  return host;
}

afterEach(() => {
  while (mounted.length > 0) {
    const item = mounted.pop();
    if (item) {
      act(() => {
        item.root.unmount();
      });
      item.host.remove();
    }
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function renderCard(
  remainingAmount: string,
  paidThisMonthAmount: string | undefined,
  defaultPrivate = false,
  status: "active" | "paid" = "active",
): HTMLDivElement {
  const debt = createDebtRecord({
    id: "cc-test",
    title: "Sentetik Kart",
    kind: "credit_card",
    currency: "TRY",
    remainingAmount,
    status,
    dueDay: 20,
    processedMonths: paidThisMonthAmount && paidThisMonthAmount !== "0.00" ? ["2026-12"] : [],
  });
  return mount(
    createElement(
      PrivacyProvider,
      { defaultPrivate },
      createElement(DebtItemCard, {
        debt,
        todayIso: "2026-12-13",
        paidThisMonthAmount,
        customCategories: [],
        onPayClick: () => {},
        onResetStatementClick: () => {},
        onEditClick: () => {},
        onDelete: () => {},
      }),
    ),
  );
}

describe("Paket 3.2 — Ödeme ilerleme çubuğu ve gizlilik modu", () => {
  it("normal modda 250/750 kısmi ödeme 6px çubuk, gerçek oran ve erişilebilir metin gösterir", () => {
    const host = renderCard("750.00", "250.00", false);
    const bar = host.querySelector<HTMLElement>('[role="progressbar"]');
    expect(bar).toBeTruthy();
    expect(bar?.style.height).toBe("6px");
    expect(bar?.getAttribute("aria-valuemin")).toBe("0");
    expect(bar?.getAttribute("aria-valuemax")).toBe("100");
    expect(bar?.getAttribute("aria-valuetext")).toBe("%25 ödendi");
    const fill = bar?.firstElementChild as HTMLElement | null;
    expect(fill?.style.width).toBe("25%");
    expect(host.textContent).toContain("%25 ödendi");
  });

  it("sınır oranları: 1/1000 için <%1, 999/1000 için >%99 ve gerçek doluluk genişliği korunur", () => {
    const low = renderCard("999.00", "1.00", false);
    const lowBar = low.querySelector<HTMLElement>('[role="progressbar"]');
    expect(lowBar?.getAttribute("aria-valuetext")).toBe("<%1 ödendi");
    expect((lowBar?.firstElementChild as HTMLElement | null)?.style.width).toBe("0.1%");
    expect(low.textContent).toContain("<%1 ödendi");

    const high = renderCard("1.00", "999.00", false);
    const highBar = high.querySelector<HTMLElement>('[role="progressbar"]');
    expect(highBar?.getAttribute("aria-valuetext")).toBe(">%99 ödendi");
    expect((highBar?.firstElementChild as HTMLElement | null)?.style.width).toBe("99.9%");
    expect(high.textContent).toContain(">%99 ödendi");
  });

  it("uç kuruş oranları: 1.000 TL ve 100.000 TL ilk/son 0,01 TL değerleri 0 veya 100'e yuvarlanmaz", () => {
    const cases = [
      { remaining: "999.99", paid: "0.01", pct: 0.001, width: "0.001%", label: "<%1 ödendi" },
      { remaining: "0.01", paid: "999.99", pct: 99.999, width: "99.999%", label: ">%99 ödendi" },
      { remaining: "99999.99", paid: "0.01", pct: 0.00001, width: "0.00001%", label: "<%1 ödendi" },
      { remaining: "0.01", paid: "99999.99", pct: 99.99999, width: "99.99999%", label: ">%99 ödendi" },
    ];
    for (const c of cases) {
      const host = renderCard(c.remaining, c.paid, false);
      const bar = host.querySelector<HTMLElement>('[role="progressbar"]');
      expect(bar, `${c.paid}/${c.remaining} bar`).toBeTruthy();
      expect(bar?.getAttribute("aria-valuetext")).toBe(c.label);
      expect(Number(bar?.getAttribute("aria-valuenow"))).toBeCloseTo(c.pct, 6);
      expect(Number(bar?.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
      expect(Number(bar?.getAttribute("aria-valuenow"))).toBeLessThan(100);
      const fillWidth = (bar?.firstElementChild as HTMLElement | null)?.style.width ?? "";
      expect(fillWidth).toBe(c.width);
      expect(Number.parseFloat(fillWidth)).toBeCloseTo(c.pct, 6);
      expect(host.textContent).toContain(c.label);

      const privHost = renderCard(c.remaining, c.paid, true);
      expect(privHost.querySelector('[role="progressbar"]')).toBeNull();
      expect(privHost.textContent).not.toContain(c.label);
    }
  });

  it("büyük sentetik toplamda (250.000.000 TL) ilk/son kuruş sabit 8 basamağa yuvarlanmaz", () => {
    const cases = [
      { paid: "0.01", remaining: "249999999.99", expectedText: "0.000000004", expectedNum: 0.000000004, label: "<%1 ödendi" },
      { paid: "249999999.99", remaining: "0.01", expectedText: "99.999999996", expectedNum: 99.999999996, label: ">%99 ödendi" },
    ];
    for (const c of cases) {
      const progress = computePartialProgress(new Decimal(c.paid), new Decimal(c.remaining));
      expect(progress).not.toBeNull();
      expect(progress!.widthPct).toBe(`${c.expectedText}%`);
      expect(progress!.valueNow).toBe(c.expectedNum);
      expect(progress!.valueNow).toBeGreaterThan(0);
      expect(progress!.valueNow).toBeLessThan(100);
      expect(progress!.label).toBe(c.label);

      const host = renderCard(c.remaining, c.paid, false);
      const bar = host.querySelector<HTMLElement>('[role="progressbar"]');
      expect(bar).toBeTruthy();
      expect(Number(bar?.getAttribute("aria-valuenow"))).toBe(c.expectedNum);
      expect(Number(bar?.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
      expect(Number(bar?.getAttribute("aria-valuenow"))).toBeLessThan(100);
      expect(bar?.getAttribute("aria-valuetext")).toBe(c.label);
      expect(host.textContent).toContain(c.label);

      const privHost = renderCard(c.remaining, c.paid, true);
      expect(privHost.querySelector('[role="progressbar"]')).toBeNull();
      expect(privHost.textContent).not.toContain(c.label);
    }
  });

  it("sıfır ödeme ve tamamlanmış borçta kısmi ilerleme göstergesi üretilmez", () => {
    const zeroPaid = renderCard("1000.00", "0.00", false);
    expect(zeroPaid.querySelector('[role="progressbar"]')).toBeNull();
    expect(zeroPaid.textContent).not.toContain("ödendi");

    const completed = renderCard("0.00", "1000.00", false, "paid");
    expect(completed.querySelector('[role="progressbar"]')).toBeNull();
    expect(completed.textContent).not.toContain("Kısmi ödendi");
  });

  it("gizlilik modunda kısmi çubuk ve oran DOM'dan çıkar, rozet ve MaskedAmount kalır", () => {
    const host = renderCard("750.00", "250.00", true);
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.textContent).not.toContain("%25");
    expect(host.textContent).not.toContain("250,00");
    expect(host.textContent).not.toContain("750,00");
    expect(host.textContent).toContain("◐ Kısmi ödendi");

    const maskedFields = host.querySelectorAll('[data-privacy-masked="true"]');
    expect(maskedFields.length).toBe(2);
    maskedFields.forEach((field) => {
      expect(field.textContent).toBe(PRIVACY_MASK);
      expect(field.getAttribute("aria-label")).toBe("Gizli tutar");
    });
  });

  it("Kategori Dağılımı 60/30/10 ve %1 paylarda her iki modda sabit %50 veya %2 alt sınır kullanmaz", () => {
    const entries = [
      createCashflowEntry({
        id: "e1",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "600.00",
        currency: "TRY",
        flowDate: "2026-12-01",
        isRecurring: false,
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
      createCashflowEntry({
        id: "e2",
        flowType: "VARIABLE_EXPENSE",
        category: "HOUSING",
        amount: "300.00",
        currency: "TRY",
        flowDate: "2026-12-02",
        isRecurring: false,
        updatedAt: "2026-12-02T00:00:00.000Z",
      }),
      createCashflowEntry({
        id: "e3",
        flowType: "VARIABLE_EXPENSE",
        category: "OTHER_EXPENSE",
        amount: "90.00",
        currency: "TRY",
        flowDate: "2026-12-03",
        isRecurring: false,
        updatedAt: "2026-12-03T00:00:00.000Z",
      }),
      createCashflowEntry({
        id: "e4",
        flowType: "VARIABLE_EXPENSE",
        category: "HEALTH",
        amount: "10.00",
        currency: "TRY",
        flowDate: "2026-12-04",
        isRecurring: false,
        updatedAt: "2026-12-04T00:00:00.000Z",
      }),
    ];
    const summary = summarizeCashflows(entries, { currency: "TRY" });

    for (const priv of [false, true]) {
      const host = mount(
        createElement(
          PrivacyProvider,
          { defaultPrivate: priv },
          createElement(CashflowBarAndCategoryCard, {
            monthlySummaries: [],
            selectedMonth: "2026-12",
            selectedMonthSummary: summary,
          }),
        ),
      );
      const getBarWidth = (cat: string) => {
        const li = host.querySelector(`[data-category="${cat}"]`);
        const fill = li?.querySelector<HTMLElement>("div.h-full");
        return fill?.style.width;
      };
      expect(getBarWidth("FOOD")).toBe("60%");
      expect(getBarWidth("HOUSING")).toBe("30%");
      expect(getBarWidth("OTHER_EXPENSE")).toBe("9%");
      expect(getBarWidth("HEALTH")).toBe("1%");
      expect(host.querySelector('[data-category="HEALTH"]')?.textContent).toContain("%1");
      if (priv) {
        expect(host.querySelector('[data-category="FOOD"]')?.textContent).toContain(PRIVACY_MASK);
        expect(host.querySelector('[data-category="FOOD"]')?.textContent).not.toContain("600,00");
        expect(host.querySelector('[data-category="FOOD"]')?.textContent).toContain("%60,00");
      }
    }
  });

  it("Aylık Nakit Akışı gizlilikte boş, tek ay, çok ay ve forcePrivate için nötr renk ve açıklama gösterir", () => {
    const emptyPrivate = renderToStaticMarkup(
      createElement(
        PrivacyProvider,
        { defaultPrivate: true },
        createElement(CashflowBarAndCategoryCard, {
          monthlySummaries: [],
          selectedMonth: "2026-12",
          selectedMonthSummary: summarizeCashflows([], { currency: "TRY" }),
        }),
      ),
    );
    expect(emptyPrivate).toContain("Grafik gizlilik modunda gizlendi.");
    expect(emptyPrivate).not.toContain("<svg");

    const pos: MonthlyCashflowSummary = {
      period: "2026-12",
      currency: "TRY",
      totalIncome: "50000",
      totalExpense: "20000",
      netCashflow: "30000",
      savingsRatePct: "60.00",
    };
    const neg: MonthlyCashflowSummary = {
      period: "2026-12",
      currency: "TRY",
      totalIncome: "20000",
      totalExpense: "50000",
      netCashflow: "-30000",
      savingsRatePct: "-150.00",
    };
    const zero: MonthlyCashflowSummary = {
      period: "2026-12",
      currency: "TRY",
      totalIncome: "20000",
      totalExpense: "20000",
      netCashflow: "0",
      savingsRatePct: "0.00",
    };

    const colors = [pos, neg, zero].map((row) => {
      const host = mount(
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(CashflowBarAndCategoryCard, {
            monthlySummaries: [row],
            selectedMonth: "2026-12",
            selectedMonthSummary: summarizeCashflows([], { currency: "TRY" }),
            forcePrivate: true,
          }),
        ),
      );
      expect(host.textContent).toContain("Grafik gizlilik modunda gizlendi.");
      expect(host.querySelector("svg")).toBeNull();
      const summaryBox = host.querySelector('[data-testid="cashflow-combo-selected-summary"]')!;
      const netSpan = summaryBox.querySelector<HTMLElement>("span.font-bold");
      expect(netSpan?.textContent).toContain(PRIVACY_MASK);
      return netSpan?.style.color;
    });

    expect(colors[0]).toBeTruthy();
    expect(colors[0]).toBe(colors[1]);
    expect(colors[1]).toBe(colors[2]);
    expect(colors[0]).not.toContain("positive");
    expect(colors[0]).not.toContain("negative");
  });
});
