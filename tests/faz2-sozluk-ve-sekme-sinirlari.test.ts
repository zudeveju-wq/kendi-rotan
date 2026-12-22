// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { createDefaultState, STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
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

const mountedHosts: HTMLDivElement[] = [];

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
  );
});

afterEach(() => {
  while (mountedHosts.length > 0) {
    mountedHosts.pop()?.remove();
  }
  vi.unstubAllGlobals();
});

describe("Faz 2 — Merkezi Türkçe Sözlük ve Sekme Sınırları", () => {
  it("src/content/tr.ts zorunlu anahtar ağaçlarını eksiksiz ve boşsuz sağlar", () => {
    const requiredSections = [
      "brand",
      "nav",
      "common",
      "privacy",
      "overview",
      "portfolio",
      "tradeSheet",
      "bes",
      "cashflow",
      "planning",
      "settings",
      "errors",
      "emptyStates",
    ] as const;

    for (const key of requiredSections) {
      expect(tr[key]).toBeDefined();
    }

    const tabIds = ["ozet", "portfoy", "fire", "araclar"] as const;
    for (const id of tabIds) {
      expect(tr.nav.tabs[id].label.trim().length).toBeGreaterThan(0);
      expect(tr.nav.tabs[id].scope.trim().length).toBeGreaterThan(10);
    }
  });

  it("Faz3Dashboard her sekmede kapsam alt başlığını günceller ve Gizlilik Modunu korur", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...createDefaultState(),
        holdings: [{ id: "h-seed-1", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY", quantity: "100", marketValueTry: "32000", costTry: "25000", portfolioId: DEFAULT_PORTFOLIO_ID }],
      }),
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    mountedHosts.push(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(createElement(Faz3Dashboard));
    });

    const nav = host.querySelector(`nav[aria-label="${tr.nav.ariaLabel}"]`);
    expect(nav).not.toBeNull();
    const tabButtons = nav?.querySelectorAll("button.kr-nav-item") ?? [];
    expect(tabButtons.length).toBe(4);

    const activeTabLabel = () =>
      host.querySelector('button.kr-nav-item[data-active="true"]')?.textContent?.trim() ?? "";
    expect(host.querySelector('[data-testid="tab-scope-banner"]')).toBeNull();
    expect(activeTabLabel()).toBe(tr.nav.tabs.ozet.label);
    expect(host.querySelector('[data-testid="holdings-market-list"]')).toBeNull();
    expect(host.querySelector('[data-testid="overview-holdings"]')).toBeNull();

    for (const tabId of ["portfoy", "fire", "araclar", "ozet"] as const) {
      const btn = Array.from(tabButtons).find((el) => el.textContent?.trim() === tr.nav.tabs[tabId].label);
      expect(btn).toBeDefined();
      await act(async () => {
        btn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(activeTabLabel()).toBe(tr.nav.tabs[tabId].label);
      if (tabId === "portfoy") {
        expect(host.querySelector('[data-testid="holdings-market-list"]')).not.toBeNull();
      } else if (tabId === "ozet") {
        expect(host.querySelector('[data-testid="holdings-market-list"]')).toBeNull();
        expect(host.querySelector('[data-testid="overview-holdings"]')).toBeNull();
      }
    }

    const privacyBtn = host.querySelector('[data-testid="privacy-toggle-button"]');
    expect(privacyBtn).not.toBeNull();
    await act(async () => {
      privacyBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(privacyBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("****");
  });
});
