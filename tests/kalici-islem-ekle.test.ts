// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { VAULT_LOCKED_EVENT } from "@/components/privacy/vaultAutoLock";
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
const TAB_IDS = ["ozet", "portfoy", "fire", "araclar"] as const;
const mounted: Root[] = [];

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function activeTabLabel(): string {
  return document.querySelector('button.kr-nav-item[data-active="true"]')?.textContent?.trim() ?? "";
}

function addButton(testId: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  if (!button) throw new Error(`${testId} bulunamadı`);
  return button;
}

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

function setReactInput(selector: string, value: string): void {
  const input = document.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error(`${selector} bulunamadı`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function openTradeViaQuickAdd(triggerTestId: "desktop-quick-add-button" | "mobile-quick-add-button") {
  await click(addButton(triggerTestId));
  const tradeOption = document.querySelector<HTMLButtonElement>('[data-testid="quick-add-option-trade"]');
  expect(tradeOption).toBeTruthy();
  await click(tradeOption!);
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

describe("Kalıcı hızlı ekle ve işlem akışı — sözlük, yerleşim ve tek sheet", () => {
  it("hızlı ekle metinleri, aria ve kilitli ipuçları merkezi tr sözlüğünden gelir", () => {
    expect(tr.quickAdd.desktopBtnLabel).toBe("+ Ekle");
    expect(tr.quickAdd.desktopBtnAria.trim().length).toBeGreaterThan(8);
    expect(tr.quickAdd.mobileBtnAria.trim().length).toBeGreaterThan(8);
    expect(tr.quickAdd.lockedAria.trim().length).toBeGreaterThan(8);
    expect(tr.quickAdd.lockedHint.trim().length).toBeGreaterThan(12);

    const chrome = read("src/components/dashboard/DashboardChrome.tsx");
    const overlays = read("src/components/dashboard/DashboardOverlays.tsx");
    expect(chrome).toContain("tr.quickAdd.desktopBtnLabel");
    expect(chrome).toContain("tr.quickAdd.desktopBtnAria");
    expect(chrome).toContain("tr.quickAdd.mobileBtnAria");
    expect(chrome).toContain("tr.quickAdd.lockedAria");
    expect(overlays.match(/<TradeEntrySheet/g)).toHaveLength(1);
  });

  it("masaüstü + Ekle ve mobil (+) butonları aynı çekmece üzerinden işlem sheet'ini açar; sekme ve kaydırma değişmez", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    await renderDashboard();

    for (const tabId of TAB_IDS) {
      scrollTo.mockClear();
      const target = Array.from(document.querySelectorAll<HTMLButtonElement>("button.kr-nav-item")).find(
        (el) => el.textContent?.trim() === tr.nav.tabs[tabId].label,
      );
      expect(target).toBeDefined();
      await click(target!);
      expect(activeTabLabel()).toBe(tr.nav.tabs[tabId].label);

      scrollTo.mockClear();
      await openTradeViaQuickAdd("desktop-quick-add-button");
      expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();
      expect(activeTabLabel()).toBe(tr.nav.tabs[tabId].label);
      expect(scrollTo).not.toHaveBeenCalled();

      await click(document.querySelector<HTMLButtonElement>('[data-testid="trade-entry-sheet-close"]')!);
      expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
      expect(activeTabLabel()).toBe(tr.nav.tabs[tabId].label);

      scrollTo.mockClear();
      await openTradeViaQuickAdd("mobile-quick-add-button");
      expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();
      expect(activeTabLabel()).toBe(tr.nav.tabs[tabId].label);
      expect(scrollTo).not.toHaveBeenCalled();
      await click(document.querySelector<HTMLButtonElement>('[data-testid="trade-entry-sheet-close"]')!);
    }
  });

  it("kayıt sonrası aynı sekmede kalır ve portföy listesi yeni sembolü gösterir", async () => {
    await renderDashboard();
    const portfoy = Array.from(document.querySelectorAll<HTMLButtonElement>("button.kr-nav-item")).find(
      (el) => el.textContent?.trim() === tr.nav.tabs.portfoy.label,
    );
    await click(portfoy!);
    await openTradeViaQuickAdd("mobile-quick-add-button");

    await act(async () => {
      setReactInput('[data-testid="symbol-autocomplete-input"]', "KALICI1");
      setReactInput('[data-testid="trade-entry-qty"]', "3");
      setReactInput('[data-testid="trade-entry-price"]', "12.50");
      const fx = document.querySelector<HTMLInputElement>('[data-testid="trade-entry-fx"]');
      if (fx && !fx.value.trim()) setReactInput('[data-testid="trade-entry-fx"]', "36");
    });
    await click(document.querySelector<HTMLButtonElement>('[data-testid="trade-entry-submit"]')!);
    const cleanStartBtn = document.querySelector<HTMLButtonElement>('[data-testid="demo-confirm-clean-start"]');
    if (cleanStartBtn) {
      await click(cleanStartBtn);
    }

    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
    expect(activeTabLabel()).toBe(tr.nav.tabs.portfoy.label);
    const bistToggle = document.querySelector<HTMLButtonElement>('[data-testid="category-group-toggle-BIST"]');
    if (bistToggle && bistToggle.getAttribute("aria-expanded") === "false") {
      await click(bistToggle);
    }
    expect(document.body.textContent).toContain("KALICI1");
  });

  it("kasa kilitliyken çekmece/form açılmaz ve açık sheet kapanır", async () => {
    await renderDashboard();
    await openTradeViaQuickAdd("desktop-quick-add-button");
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new CustomEvent(VAULT_LOCKED_EVENT));
    });

    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
    for (const testId of ["desktop-quick-add-button", "mobile-quick-add-button"] as const) {
      const button = addButton(testId);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("aria-label")).toBe(tr.quickAdd.lockedAria);
      expect(button.getAttribute("type")).toBe("button");
      await click(button);
    }
    expect(document.querySelector('[data-testid="quick-add-drawer"]')).toBeNull();
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
    expect(activeTabLabel()).toBe(tr.nav.tabs.ozet.label);
  });

  it("alt çubuk mobilde 5 sütun (+ ortada), masaüstünde 4 sütun ve safe-area boşluğunu korur", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
    expect(css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(css).toContain("overflow-x: hidden");
    expect(css).toContain("padding: 0.35rem 0.5rem calc(0.35rem + env(safe-area-inset-bottom, 0px))");
    expect(css).toContain("min-width: 48px");
    expect(css).toContain("min-height: 48px");
  });
});
