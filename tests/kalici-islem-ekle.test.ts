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

function scopeText(): string {
  return document.querySelector('[data-testid="tab-scope-banner"]')?.textContent ?? "";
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

describe("Kalıcı işlem ekle — sözlük, yerleşim ve tek sheet", () => {
  it("buton metni, aria ve ipucu yalnızca tr.nav üzerinden gelir", () => {
    expect(tr.nav.addTradeLabel).toBe("+ İşlem Ekle");
    expect(tr.nav.addTradeAria.trim().length).toBeGreaterThan(8);
    expect(tr.nav.addTradeHint.trim().length).toBeGreaterThan(12);
    expect(tr.nav.addTradeLockedAria.trim().length).toBeGreaterThan(8);
    expect(tr.nav.addTradeLockedHint.trim().length).toBeGreaterThan(12);

    const chrome = read("src/components/dashboard/DashboardChrome.tsx");
    const dashboard = read("src/components/dashboard/Faz3Dashboard.tsx");
    expect(chrome).toContain("tr.nav.addTradeLabel");
    expect(chrome).toContain("tr.nav.addTradeAria");
    expect(chrome).toContain("tr.nav.addTradeLockedAria");
    expect(chrome).not.toContain("+ İşlem Ekle");
    expect(dashboard).toContain("onAddTrade={openTradeSheet}");
    expect(dashboard).toContain("onOpenTradeSheet={openTradeSheet}");
    expect(dashboard).toContain("if (isVaultLocked) return;");
    expect(dashboard.match(/<TradeEntrySheet/g)).toHaveLength(1);
  });

  it("masaüstü ve mobil butonları aynı sheet'i açar; sekme ve kaydırma değişmez", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    await renderDashboard();

    for (const testId of ["persistent-add-trade-header", "persistent-add-trade-dock"] as const) {
      const button = addButton(testId);
      expect(button.getAttribute("type")).toBe("button");
      expect(button.getAttribute("aria-label")).toBe(tr.nav.addTradeAria);
      expect(button.textContent).toContain(tr.nav.addTradeLabel);
    }

    for (const tabId of TAB_IDS) {
      scrollTo.mockClear();
      const tab = document.querySelector<HTMLButtonElement>(
        `button.kr-nav-item[data-active], button.kr-nav-item`,
      );
      const target = Array.from(document.querySelectorAll<HTMLButtonElement>("button.kr-nav-item")).find(
        (el) => el.textContent?.trim() === tr.nav.tabs[tabId].label,
      );
      expect(target).toBeDefined();
      await click(target!);
      expect(scopeText()).toContain(tr.nav.tabs[tabId].scope);
      expect(tab).toBeTruthy();

      scrollTo.mockClear();
      await click(addButton("persistent-add-trade-header"));
      expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();
      expect(scopeText()).toContain(tr.nav.tabs[tabId].scope);
      expect(scrollTo).not.toHaveBeenCalled();

      await click(document.querySelector<HTMLButtonElement>('[data-testid="trade-entry-sheet-close"]')!);
      expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
      expect(scopeText()).toContain(tr.nav.tabs[tabId].scope);

      scrollTo.mockClear();
      await click(addButton("persistent-add-trade-dock"));
      expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();
      expect(scopeText()).toContain(tr.nav.tabs[tabId].scope);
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
    await click(addButton("persistent-add-trade-dock"));

    await act(async () => {
      setReactInput('[data-testid="symbol-autocomplete-input"]', "KALICI1");
      setReactInput('[data-testid="trade-entry-qty"]', "3");
      setReactInput('[data-testid="trade-entry-price"]', "12.50");
      const fx = document.querySelector<HTMLInputElement>('[data-testid="trade-entry-fx"]');
      if (fx && !fx.value.trim()) setReactInput('[data-testid="trade-entry-fx"]', "36");
    });
    await click(document.querySelector<HTMLButtonElement>('[data-testid="trade-entry-submit"]')!);

    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
    expect(scopeText()).toContain(tr.nav.tabs.portfoy.scope);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="category-group-toggle-BIST"]')!);
    expect(document.body.textContent).toContain("KALICI1");
  });

  it("kasa kilitliyken form açılmaz ve açık sheet kapanır", async () => {
    await renderDashboard();
    await click(addButton("persistent-add-trade-header"));
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new CustomEvent(VAULT_LOCKED_EVENT));
    });

    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
    for (const testId of ["persistent-add-trade-header", "persistent-add-trade-dock"] as const) {
      const button = addButton(testId);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("aria-label")).toBe(tr.nav.addTradeLockedAria);
      expect(button.getAttribute("type")).toBe("button");
      await click(button);
    }
    expect(document.querySelector('[data-testid="trade-entry-sheet"]')).toBeNull();
    expect(scopeText()).toContain(tr.nav.tabs.ozet.scope);
  });

  it("alt çubuk 4 sekme ızgarasını, 44px dokunmayı ve safe-area boşluğunu korur", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(css).toContain("overflow-x: hidden");
    expect(css).toContain("padding: 0.35rem 0.5rem calc(0.35rem + env(safe-area-inset-bottom, 0px))");
    expect(css).toContain("grid-column: 1 / -1");
    expect(css).toContain("min-width: 44px");
    expect(css).toContain("min-height: 48px");
    expect(css).toMatch(/\.kr-persistent-add-header\s*\{[^}]*display:\s*none/);
    expect(css).toMatch(/@media \(min-width: 768px\)[\s\S]*\.kr-persistent-add-header\s*\{[^}]*display:\s*inline-flex/);
    expect(css).toMatch(/@media \(min-width: 768px\)[\s\S]*\.kr-persistent-add-dock\s*\{[^}]*display:\s*none/);
  });
});
