// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { DebtFormSheet } from "@/components/debt/DebtFormSheet";
import { SheetModeTabs } from "@/components/ui/SheetModeTabs";
import { TermDepositFormSheet } from "@/components/term-deposit/TermDepositFormSheet";
import type { DebtRecord, TermDepositRecord } from "@/core/finance";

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

const ROOT = path.resolve(__dirname, "..");
const mounted: Root[] = [];
const JARGON = /decimal\.js|tombstone|localStorage|\bRFC\b/;

const TERM_EDIT: TermDepositRecord = {
  id: "td-1",
  currency: "TRY",
  principal: "1000",
  annualGrossRate: "40",
  withholdingTaxRate: "15",
  startDate: "2026-01-01",
  maturityDate: "2026-02-02",
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const DEBT_EDIT: DebtRecord = {
  id: "debt-1",
  title: "Bilgisayar",
  kind: "installment",
  currency: "TRY",
  remainingAmount: "1000",
  includeInNetWorth: true,
  autoPayEnabled: false,
  autoPostToCashflow: false,
  processedMonths: [],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function ModeHarness({
  first,
  second,
}: {
  first: { id: string; label: string };
  second: { id: string; label: string };
}) {
  const [value, setValue] = useState(first.id);
  return createElement(SheetModeTabs, {
    ariaLabel: "Çekmece modu",
    value,
    onChange: setValue,
    tabs: [
      { id: first.id, label: first.label, testId: `mode-${first.id}` },
      { id: second.id, label: second.label, testId: `mode-${second.id}` },
    ],
  });
}

async function render(node: ReactNode): Promise<void> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(node);
  });
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
  );
});

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("SheetModeTabs çekmece geçişi ve form jargonu", () => {
  it("İşlem / BES ile Vadeli Mevduat ve Gelir / Gider ile Borç / Taksit sekmeleri seçilir", async () => {
    await render(
      createElement(
        "div",
        null,
        createElement(ModeHarness, {
          first: { id: "trade", label: "İşlem / BES" },
          second: { id: "termDeposit", label: "Vadeli Mevduat" },
        }),
        createElement(ModeHarness, {
          first: { id: "cashflow", label: "Gelir / Gider" },
          second: { id: "debt", label: "Borç / Taksit" },
        }),
      ),
    );
    const trade = document.querySelector<HTMLButtonElement>('[data-testid="mode-trade"]')!;
    const deposit = document.querySelector<HTMLButtonElement>('[data-testid="mode-termDeposit"]')!;
    expect(trade.getAttribute("aria-selected")).toBe("true");
    expect(deposit.textContent).toContain("Vadeli Mevduat");
    await click(deposit);
    expect(deposit.getAttribute("aria-selected")).toBe("true");
    expect(trade.getAttribute("aria-selected")).toBe("false");
    await click(trade);
    expect(trade.getAttribute("aria-selected")).toBe("true");
    const cashflow = document.querySelector<HTMLButtonElement>('[data-testid="mode-cashflow"]')!;
    const debt = document.querySelector<HTMLButtonElement>('[data-testid="mode-debt"]')!;
    expect(cashflow.getAttribute("aria-selected")).toBe("true");
    await click(debt);
    expect(debt.getAttribute("aria-selected")).toBe("true");
    expect(debt.textContent).toContain("Borç / Taksit");
    await click(cashflow);
    expect(cashflow.getAttribute("aria-selected")).toBe("true");
  });

  it("panodan iki yönlü yatırım ve bütçe geçişi yapılır, düzenlemede sekme gizlenir", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted.push(root);
    await act(async () => {
      root.render(createElement(Faz3Dashboard));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });

    await click(document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-trade"]')!);
    expect(document.querySelector('[data-testid="sheet-mode-trade"]')?.getAttribute("aria-selected")).toBe("true");
    await click(document.querySelector<HTMLButtonElement>('[data-testid="sheet-mode-term-deposit"]')!);
    const depositSheet = document.querySelector('[data-testid="term-deposit-form-sheet"]');
    expect(depositSheet?.textContent).toContain("Hesaplamalar yalnızca cihazınızda yapılır.");
    expect(depositSheet?.textContent).not.toMatch(JARGON);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="sheet-mode-trade"]')!);
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();
    await click(document.querySelector<HTMLButtonElement>('[data-testid="trade-entry-sheet-close"]')!);

    await click(document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-cashflow"]')!);
    expect(document.querySelector('[data-testid="cashflow-add-sheet"]')?.textContent).toContain(
      "Bu ayın nakit akışına işlenir.",
    );
    await click(document.querySelector<HTMLButtonElement>('[data-testid="cashflow-switch-to-debt-btn"]')!);
    const debtSheet = document.querySelector('[data-testid="debt-form-sheet"]');
    expect(debtSheet?.textContent).toContain("Gelecek 6 ayın taksit yüküne ve istenirse net varlığa yansır.");
    expect(debtSheet?.textContent).not.toMatch(JARGON);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="sheet-mode-cashflow"]')!);
    expect(document.querySelector('[data-testid="cashflow-add-sheet"]')).toBeTruthy();

    await render(
      createElement(TermDepositFormSheet, {
        open: true,
        editing: TERM_EDIT,
        onClose: () => {},
        onSave: () => {},
        modeSwitch: createElement("div", { "data-testid": "mode-marker" }, "sekme"),
      }),
    );
    expect(document.querySelector('[data-testid="mode-marker"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(JARGON);

    await render(
      createElement(DebtFormSheet, {
        open: true,
        editing: DEBT_EDIT,
        onClose: () => {},
        onSave: () => {},
        modeSwitch: createElement("div", { "data-testid": "mode-marker" }, "sekme"),
      }),
    );
    expect(document.querySelectorAll('[data-testid="mode-marker"]')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(JARGON);
  });

  it("kullanıcıya görünen form metinlerinde teknik kütüphane jargonu yoktur", () => {
    const files = [
      "src/components/term-deposit/TermDepositFormSheet.tsx",
      "src/components/term-deposit/TermDepositRenewSheet.tsx",
      "src/components/debt/DebtFormSheet.tsx",
      "src/components/debt/DebtPaymentSheet.tsx",
      "src/components/dashboard/QuickAddDrawer.tsx",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(src, rel).not.toMatch(JARGON);
    }
  });
});
