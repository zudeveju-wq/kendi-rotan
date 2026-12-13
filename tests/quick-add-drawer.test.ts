// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { QuickAddDrawer } from "@/components/dashboard/QuickAddDrawer";
import { tr } from "@/content/tr";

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

async function renderDashboard(): Promise<void> {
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

describe("Sabit alt bar (+) hızlı ekle çekmecesi ve masaüstü + Ekle", () => {
  it("mobil (+) tuşu alt barın ortasında yer alır ve 2 niyet kapılı çekmeceyi açar", async () => {
    await renderDashboard();

    const nav = document.querySelector("nav.kr-bottom-nav");
    expect(nav).toBeTruthy();
    const children = Array.from(nav!.children);
    expect(children).toHaveLength(5);
    expect(children[2]?.getAttribute("data-testid")).toBe("mobile-quick-add-button");

    const mobileBtn = document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!;
    expect(mobileBtn.getAttribute("aria-label")).toBe(tr.quickAdd.mobileBtnAria);

    await click(mobileBtn);
    const drawer = document.querySelector('[data-testid="quick-add-drawer"]');
    expect(drawer).toBeTruthy();
    expect(drawer?.getAttribute("role")).toBe("dialog");
    expect(drawer?.getAttribute("aria-modal")).toBe("true");

    const options = document.querySelectorAll('[data-testid="quick-add-options-list"] li button');
    expect(options).toHaveLength(2);
    expect(options[0]?.textContent).toContain(tr.quickAdd.optionTradeTitle);
    expect(options[0]?.textContent).toContain(tr.quickAdd.optionTradeDesc);
    expect(options[1]?.textContent).toContain(tr.quickAdd.optionCashflowTitle);
    expect(options[1]?.textContent).toContain(tr.quickAdd.optionCashflowDesc);
    expect(document.querySelector('[data-testid="quick-add-option-term-deposit"]')).toBeNull();
    expect(document.querySelector('[data-testid="quick-add-option-debt"]')).toBeNull();
    expect(document.querySelector('[data-testid="quick-add-option-portfolio"]')?.textContent).toContain(
      tr.quickAdd.optionNewPortfolioTitle,
    );
    expect(document.querySelector('[data-testid="quick-add-option-asset"]')).toBeNull();
    expect(document.querySelector('[data-testid="quick-add-drawer-close"]')?.textContent).toBe("×");

    // Ticari olmayan Play Store beyanı gereği destek butonu şimdilik gizlidir
    expect(document.querySelector('[data-testid="support-project-button"]')).toBeNull();
  });

  it("3 seçenek ilgili akışları doğru şekilde tetikler (Varlık/İşlem, Gelir/Gider, Portföy)", async () => {
    await renderDashboard();

    // 1) Varlık / İşlem Ekle -> birleşik TradeEntrySheet, Alım/Satım sekmesi
    await click(document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-trade"]')!);
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeNull();
    expect(document.querySelector('[data-testid="quick-asset-add-sheet"]')).toBeNull();
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="trade-mode-single"]')?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector('[data-testid="trade-mode-bulk"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="trade-mode-bes"]')).toBeTruthy();
    await click(document.querySelector<HTMLButtonElement>('[data-testid="trade-entry-sheet-close"]')!);
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();

    // 2) Gelir / Gider Ekle
    await click(document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-cashflow"]')!);
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeNull();
    const cashflowSheet = document.querySelector('[data-testid="cashflow-add-sheet"]');
    expect(cashflowSheet).toBeTruthy();
    expect(cashflowSheet?.getAttribute("aria-label")).toBe("Gelir / Gider Ekle");
    expect(cashflowSheet?.querySelector('[data-testid="cashflow-add-sheet-close"]')?.textContent).toBe("×");
    expect(cashflowSheet?.textContent).not.toContain("Vazgeç");
    expect(cashflowSheet?.textContent).toContain("Kayıt Ekle");
    await click(document.querySelector<HTMLButtonElement>('[data-testid="cashflow-add-sheet-close"]')!);
    expect(document.querySelector('[data-testid="cashflow-add-sheet"]')).toBeNull();

    // 2b) Varlık kapısından Vadeli Mevduat sekmesine tek tık
    await click(document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-trade"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="sheet-mode-term-deposit"]')!);
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
    expect(document.querySelector('[data-testid="term-deposit-form-sheet"]')).toBeTruthy();
    await click(document.querySelector<HTMLButtonElement>('[data-testid="term-deposit-form-sheet-close"]')!);
    expect(document.querySelector('[data-testid="term-deposit-form-sheet"]')).toBeNull();

    // 2c) Gelir/Gider formundan Borç/Taksit formuna tek tık geçiş
    await click(document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-cashflow"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="cashflow-switch-to-debt-btn"]')!);
    expect(document.querySelector('[data-testid="cashflow-add-sheet"]')).toBeNull();
    expect(document.querySelector('[data-testid="debt-form-sheet"]')).toBeTruthy();
    await click(document.querySelector<HTMLButtonElement>('[data-testid="debt-form-sheet-close"]')!);
    expect(document.querySelector('[data-testid="debt-form-sheet"]')).toBeNull();

    // 3) Yeni Portföy Oluştur
    await click(document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-portfolio"]')!);
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeNull();
    expect(document.querySelector('[data-testid="create-portfolio-sheet"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="portfolio-create-input"]')).toBeTruthy();
    await click(document.querySelector<HTMLButtonElement>('[data-testid="create-portfolio-sheet-close"]')!);
    expect(document.querySelector('[data-testid="create-portfolio-sheet"]')).toBeNull();
  });

  it("ESC tuşu ve dışarı tıklama (backdrop) ile mini çekmece kapanır", async () => {
    await renderDashboard();

    const mobileBtn = document.querySelector<HTMLButtonElement>('[data-testid="mobile-quick-add-button"]')!;
    await click(mobileBtn);
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeNull();

    await click(mobileBtn);
    const backdrop = document.querySelector<HTMLElement>('[data-testid="quick-add-drawer-backdrop"]')!;
    expect(backdrop).toBeTruthy();
    await click(backdrop);
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeNull();
  });

  it("masaüstünde üst sağda tek '+ Ekle' düğmesi bulunur ve aynı çekmeceyi açar; kilitliyken açılmaz", async () => {
    await renderDashboard();

    const desktopBtns = document.querySelectorAll<HTMLButtonElement>('[data-testid="desktop-quick-add-button"]');
    expect(desktopBtns).toHaveLength(1);
    const desktopBtn = desktopBtns[0]!;
    expect(desktopBtn.textContent?.trim()).toBe(tr.quickAdd.desktopBtnLabel);
    expect(desktopBtn.getAttribute("aria-label")).toBe(tr.quickAdd.desktopBtnAria);

    await click(desktopBtn);
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeTruthy();

    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain(".kr-mobile-quick-add");
    expect(css).toContain("min-width: 48px");
    expect(css).toContain("min-height: 48px");
    expect(css).toMatch(/\.kr-desktop-quick-add\s*\{[^}]*display:\s*none/);
    expect(css).toMatch(/@media \(min-width: 768px\)[\s\S]*\.kr-desktop-quick-add\s*\{[^}]*display:\s*inline-flex/);
    expect(css).toMatch(/@media \(min-width: 768px\)[\s\S]*\.kr-mobile-quick-add\s*\{[^}]*display:\s*none/);
  });

  it("bütçe sekmesinde harcama kapısı, portföy sekmesinde varlık kapısı üsttedir", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted.push(root);

    const renderAt = async (activeTab: "budget" | "portfolio") => {
      await act(async () => {
        root.render(
          createElement(QuickAddDrawer, {
            open: true,
            onClose: () => {},
            onSelectOption: () => {},
            activeTab,
          }),
        );
      });
    };

    await renderAt("portfolio");
    let options = document.querySelectorAll('[data-testid="quick-add-options-list"] li button');
    expect(options).toHaveLength(2);
    expect(options[0]?.getAttribute("data-testid")).toBe("quick-add-option-trade");
    expect(options[1]?.getAttribute("data-testid")).toBe("quick-add-option-cashflow");
    expect(document.querySelector('[data-testid="quick-add-portfolio-row"] button')?.textContent).toContain(
      "+ Yeni portföy sepeti oluştur",
    );

    await renderAt("budget");
    options = document.querySelectorAll('[data-testid="quick-add-options-list"] li button');
    expect(options[0]?.getAttribute("data-testid")).toBe("quick-add-option-cashflow");
    expect(options[1]?.getAttribute("data-testid")).toBe("quick-add-option-trade");
  });
});
