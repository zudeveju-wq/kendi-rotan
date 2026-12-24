// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import {
  BENCHMARK_PORTFOLIO_COLOR,
  BENCHMARK_TARGET_COLOR,
  BENCHMARK_ZERO_COLOR,
  formatBenchmarkQuoteTr,
} from "@/components/charts/BenchmarkCompareChartSvg";
import { PortfolioBenchmarkCompareCard } from "@/components/charts/PortfolioBenchmarkCompareCard";
import { TradeEntrySheet } from "@/components/portfolio/TradeEntrySheet";
import { TrCalculatorsPanel } from "@/components/portfolio/TrCalculatorsPanel";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { THEME_BOOT_SCRIPT, THEME_STORAGE_KEY } from "@/components/theme/themeTokens";
import {
  BES_2026_ANNUAL_GROSS_MIN_WAGE,
  BES_2026_ANNUAL_STATE_MATCH_CAP,
  BES_STATE_MATCH_RATE,
  calculateBesContribution,
  getBesAnnualGrossMinWageForYear,
  computeBenchmarkComparison,
  type BenchmarkId,
  type OhlcPoint,
} from "@/core/finance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, "..");
const mounted: Root[] = [];

function bar(time: string, close: number): OhlcPoint {
  return { time, open: close, high: close, low: close, close, value: close };
}

async function mount(node: ReactNode, isPrivate = false) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(createElement(PrivacyProvider, { defaultPrivate: isPrivate }, node));
  });
  return host;
}

afterEach(async () => {
  for (const root of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
  }
  document.body.innerHTML = "";
  window.localStorage.clear();
});

describe("Yayın öncesi — işlem sekmeleri, benchmark teyit ve PWA ilk boya", () => {
  it("Yeni İşlem Ekle sekmeleri grid-cols-3 tek satır sınıflarını taşır", async () => {
    await mount(
      createElement(TradeEntrySheet, {
        holdings: [],
        usdTryRate: "35",
        onClose: vi.fn(),
        onSubmitTrade: vi.fn(),
      }),
    );

    const tablist = document.querySelector('[role="tablist"]');
    expect(tablist?.className).toContain("grid");
    expect(tablist?.className).toContain("grid-cols-3");
    expect(tablist?.className).toContain("gap-1.5");

    const bulk = document.querySelector('[data-testid="trade-mode-bulk"]');
    expect(bulk?.className).toContain("px-2");
    expect(bulk?.className).toContain("text-xs");
    expect(bulk?.className).toContain("sm:text-sm");
    expect(bulk?.className).toContain("whitespace-nowrap");
    expect(bulk?.className).toContain("min-h-[48px]");
    expect(document.querySelectorAll('[role="tab"]')).toHaveLength(3);

    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain(".grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }");
    expect(css).toContain(".sm\\:text-sm { font-size: 0.875rem; line-height: 1.25rem; }");
  });

  it("benchmark motoru başlangıç ve güncel fiyatı üretir; kart teyit ve lejantı çizer", async () => {
    const portfolio = [bar("2026-11-02", 100), bar("2026-11-06", 105), bar("2026-11-10", 112)];
    const sp = [bar("2026-11-02", 6845.2), bar("2026-11-06", 6900), bar("2026-11-10", 7082.37)];
    const gold = [bar("2026-11-02", 5985.85), bar("2026-11-06", 6000), bar("2026-11-10", 6118.7)];

    const spResult = computeBenchmarkComparison({
      benchmarkId: "SP500",
      portfolioPoints: portfolio,
      benchmarkPoints: sp,
    });
    expect(spResult.benchmarkStartPrice).toBe("6845.20");
    expect(spResult.benchmarkEndPrice).toBe("7082.37");
    expect(formatBenchmarkQuoteTr(spResult.benchmarkStartPrice ?? "0")).toBe("6.845,20");
    expect(formatBenchmarkQuoteTr(spResult.benchmarkEndPrice ?? "0")).toBe("7.082,37");

    const goldResult = computeBenchmarkComparison({
      benchmarkId: "GOLD",
      portfolioPoints: portfolio,
      benchmarkPoints: gold,
    });
    expect(goldResult.benchmarkStartPrice).toBe("5985.85");
    expect(goldResult.benchmarkEndPrice).toBe("6118.70");

    const empty = computeBenchmarkComparison({
      benchmarkId: "USD",
      portfolioPoints: [bar("2026-11-02", 10)],
      benchmarkPoints: [bar("2026-11-02", 35)],
    });
    expect(empty.benchmarkStartPrice).toBeNull();
    expect(empty.benchmarkEndPrice).toBeNull();

    const histories: Partial<Record<BenchmarkId, OhlcPoint[]>> = { SP500: sp, GOLD: gold };
    await mount(
      createElement(PortfolioBenchmarkCompareCard, {
        portfolioPoints: portfolio,
        defaultBenchmarkId: "SP500",
        defaultRange: "TÜMÜ",
        benchmarkHistoriesOverride: histories,
      }),
    );
    const host = document.body;

    expect(host.querySelector('[data-testid="benchmark-price-confirm"]')?.textContent).toBe(
      "S&P 500: 6.845,20 → 7.082,37",
    );
    const portfolioSwatch = host.querySelector('[data-testid="benchmark-legend-portfolio-swatch"]');
    const targetSwatch = host.querySelector('[data-testid="benchmark-legend-target-swatch"]');
    expect(portfolioSwatch?.querySelector("rect")?.getAttribute("fill")).toBe(BENCHMARK_PORTFOLIO_COLOR);
    expect(portfolioSwatch?.getAttribute("class")).toContain("h-[3px]");
    expect(portfolioSwatch?.getAttribute("class")).toContain("w-4");
    expect(portfolioSwatch?.getAttribute("class")).toContain("rounded-full");
    expect(targetSwatch?.querySelector("rect")?.getAttribute("fill")).toBe(BENCHMARK_TARGET_COLOR);
    expect(host.querySelector('[data-testid="benchmark-legend-zero-swatch"] line')?.getAttribute("stroke")).toBe(
      BENCHMARK_ZERO_COLOR,
    );
    expect(host.querySelector('[data-testid="benchmark-range-1A"]')?.className).toContain("focus-visible:ring-inset");
    const toggleBtn = host.querySelector('[data-testid="benchmark-toggle-selectors"]') as HTMLButtonElement | null;
    expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      toggleBtn?.click();
    });
    expect(host.querySelector('[data-testid="benchmark-chip-GOLD"]')?.className).toContain(
      "focus-visible:outline-none",
    );

    const svg = host.querySelector<SVGSVGElement>('[data-testid="benchmark-compare-svg"]');
    expect(svg).not.toBeNull();
    svg!.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 640,
        bottom: 200,
        width: 640,
        height: 200,
        toJSON: () => ({}),
      }) as DOMRect;

    await act(async () => {
      svg!.dispatchEvent(new PointerEvent("pointermove", { clientX: 341, bubbles: true }));
    });
    const hover = host.querySelector('[data-testid="benchmark-hover-readout"]');
    expect(hover?.textContent).toContain("2026-11-06");
    expect(hover?.textContent).toContain("Portföy:");
    expect(hover?.textContent).toContain("S&P 500:");
    expect(host.querySelector('[data-testid="benchmark-hover-guide"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="benchmark-summary-badges"]')).toBeNull();

    await act(async () => {
      svg!.dispatchEvent(
        new PointerEvent("pointerout", { bubbles: true, relatedTarget: document.body }),
      );
    });
    expect(host.querySelector('[data-testid="benchmark-hover-readout"]')).toBeNull();
    expect(host.querySelector('[data-testid="benchmark-summary-badges"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="benchmark-hover-guide"]')).toBeNull();

    await mount(
      createElement(PortfolioBenchmarkCompareCard, {
        portfolioPoints: portfolio,
        defaultBenchmarkId: "GOLD",
        defaultRange: "TÜMÜ",
        benchmarkHistoriesOverride: histories,
      }),
    );
    const confirms = document.body.querySelectorAll('[data-testid="benchmark-price-confirm"]');
    expect(confirms[confirms.length - 1]?.textContent).toBe("Gram Altın: 5.985,85 → 6.118,70 TL");
  });

  it("gizlilik modu benchmark fiyat teyidini maskeler", async () => {
    const portfolio = [bar("2026-11-02", 100), bar("2026-11-10", 110)];
    const gold = [bar("2026-11-02", 5985.85), bar("2026-11-10", 6118.7)];
    await mount(
      createElement(PortfolioBenchmarkCompareCard, {
        portfolioPoints: portfolio,
        defaultBenchmarkId: "GOLD",
        defaultRange: "TÜMÜ",
        benchmarkHistoriesOverride: { GOLD: gold },
      }),
      true,
    );
    const text = document.body.querySelector('[data-testid="benchmark-price-confirm"]')?.textContent ?? "";
    expect(text).toContain("****");
    expect(text).not.toContain("5.985");
    expect(text).not.toContain("5985");
  });

  it("manifest, layout ve tema betiği OLED siyah ilk boyayı kilitler", () => {
    const m = manifest();
    expect(m.background_color).toBe("#000000");
    expect(m.theme_color).toBe("#000000");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    expect(m.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icons/icon-192.png?v=2", sizes: "192x192", purpose: "any" }),
        expect.objectContaining({ src: "/icons/icon-512.png?v=2", sizes: "512x512", purpose: "any" }),
        expect.objectContaining({
          src: "/icons/icon-maskable-512.png?v=2",
          sizes: "512x512",
          purpose: "maskable",
        }),
      ]),
    );

    const layout = fs.readFileSync(path.join(ROOT, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain("suppressHydrationWarning");
    expect(layout).toContain("bg-black");
    expect(layout).toContain('colorScheme: "dark"');
    expect(layout).toContain("/favicon.ico?v=2");
    expect(layout).toContain("/icons/favicon-32.png?v=2");
    expect(layout).toContain("/apple-touch-icon.png?v=2");

    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toMatch(/html,\s*body\s*\{[^}]*background-color:\s*#000000/);
    expect(css).toMatch(/html,\s*body\s*\{[^}]*color-scheme:\s*dark/);

    expect(THEME_BOOT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_BOOT_SCRIPT).toContain("style.backgroundColor");
    expect(THEME_BOOT_SCRIPT).toContain("style.colorScheme");
    expect(THEME_BOOT_SCRIPT).toContain('"#000000"');

    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    new Function(THEME_BOOT_SCRIPT)();
    const darkBg = document.documentElement.style.backgroundColor.replace(/\s/g, "").toLowerCase();
    expect(["#000000", "rgb(0,0,0)"]).toContain(darkBg);
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(document.documentElement.classList.contains("bg-black")).toBe(true);

    localStorage.setItem(THEME_STORAGE_KEY, "light");
    new Function(THEME_BOOT_SCRIPT)();
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.documentElement.classList.contains("bg-black")).toBe(false);
    expect(document.documentElement.style.backgroundColor.replace(/\s/g, "").toLowerCase()).not.toBe("rgb(0,0,0)");
  });

  it("BES hesaplayıcı etiketi ve 2026 %20 tavanı kullanılır", async () => {
    const panel = fs.readFileSync(path.join(ROOT, "src/components/portfolio/TrCalculatorsPanel.tsx"), "utf8");
    const tools = fs.readFileSync(path.join(ROOT, "src/content/trTools.ts"), "utf8");
    expect(panel).toContain('tabButton("BES", "BES %20")');
    expect(panel).not.toContain("BES %30");
    expect(panel).not.toContain("%30");
    expect(tools).toContain("BES %20");
    expect(tools).not.toContain("BES %30");

    expect(BES_STATE_MATCH_RATE).toBe("0.20");
    expect(BES_2026_ANNUAL_GROSS_MIN_WAGE).toBe("396360.00");
    expect(BES_2026_ANNUAL_STATE_MATCH_CAP).toBe("79272.00");
    const calc = calculateBesContribution({
      contributionAmount: "1000.00",
      annualGrossMinimumWage: BES_2026_ANNUAL_GROSS_MIN_WAGE,
    });
    expect(calc.stateMatchRatePct).toBe("20.00");
    expect(calc.annualStateMatchCap).toBe("79272.00");
    expect(calc.eligibleStateMatch).toBe("200.00");

    await mount(createElement(TrCalculatorsPanel, { initialTab: "BES" }));
    const besTab = Array.from(document.querySelectorAll("button")).find((btn) => btn.textContent === "BES %20");
    expect(besTab).toBeTruthy();
    const wageInput = Array.from(document.querySelectorAll("label"))
      .find((label) => label.textContent?.includes("Yıllık Brüt Asgari Ücret"))
      ?.querySelector("input") as HTMLInputElement | null;
    expect(wageInput?.value).toBe(getBesAnnualGrossMinWageForYear(new Date().getFullYear()).annualGrossMinimumWage);
    expect(document.body.textContent).toContain("Hak Edilen %20 Katkı");
    expect(document.body.textContent).not.toContain("BES %30");
  });

  it("service worker yeni önbelleği, skipWaiting, clients.claim ve navigate network-first kullanır", () => {
    const sw = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(sw).toContain("const CACHE_NAME = `kendi-rotan-${resolveCacheVersion()}`");
    expect(sw).not.toContain("kendi-rotan-v5");
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).toContain("self.clients.claim()");
    expect(sw).toContain('request.mode === "navigate"');
    const navStart = sw.indexOf("async function handleNavigateRequest");
    const navEnd = sw.indexOf('self.addEventListener("install"');
    const nav = sw.slice(navStart, navEnd);
    expect(nav.indexOf("fetchWithTimeout")).toBeGreaterThan(-1);
    expect(nav.indexOf("fetchWithTimeout")).toBeLessThan(nav.indexOf("caches.match"));
  });

  it("alım formu alt boşluk bırakır ve mobil alt menü etiketini kesmez", () => {
    const trade = fs.readFileSync(path.join(ROOT, "src/components/portfolio/TradeEntrySingleForm.tsx"), "utf8");
    const chrome = fs.readFileSync(path.join(ROOT, "src/components/dashboard/DashboardChrome.tsx"), "utf8");
    const globalsCss = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(trade).not.toContain("pb-28");
    expect(trade).not.toContain("bg-white");
    expect(trade).not.toContain("sticky bottom-0");
    expect(trade).toContain("border-t");
    expect(trade).toContain("trade-entry-single-form");
    expect(chrome).toContain("text-[10.5px]");
    expect(chrome).toContain("px-0.5");
    expect(chrome).toContain("leading-tight");
    expect(chrome).toContain("sm:text-xs");
    expect(chrome).not.toContain("truncate");
    expect(globalsCss).toContain("minmax(0, 1.55fr)");
    expect(globalsCss).toContain("48px");
  });
});
