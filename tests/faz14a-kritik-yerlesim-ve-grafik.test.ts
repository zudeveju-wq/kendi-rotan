import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { changePctFromCandles, changePctFromDailyCloses } from "@/components/charts/usePortfolioChartFeed";
import { THEME_BOOT_SCRIPT } from "@/components/theme/themeTokens";

const ROOT = path.resolve(__dirname, "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

describe("Faz 14A — donut merkez, sheet kilidi, grafik resize", () => {
  it("halka merkezi absolute ve iç çapa sığan tabular etiket kullanır", () => {
    const chart = read("src/components/portfolio/AllocationDonutChart.tsx");
    const css = read("src/app/globals.css");
    expect(chart).toContain("relative h-48 w-48 overflow-hidden");
    expect(chart).toContain(
      "pointer-events-none absolute inset-0 flex flex-col items-center justify-center",
    );
    expect(chart).toContain("kr-donut-figure");
    expect(css).toContain(".relative { position: relative; }");
    expect(css).toContain(".absolute { position: absolute; }");
    expect(css).toContain(".kr-donut-figure");
    expect(css).toContain("font-variant-numeric: tabular-nums");
  });

  it("portal sheet gövde kaydırmasını kilitler ve kaydet düğmesini sabit footer'da tutar", () => {
    const shell = read("src/components/ui/BottomSheetShell.tsx");
    const trade = read("src/components/portfolio/TradeEntrySingleForm.tsx");
    const css = read("src/app/globals.css");
    expect(shell).toContain('document.body.style.overflow = "hidden"');
    expect(shell).toContain('document.body.style.overscrollBehavior = "contain"');
    expect(shell).toContain("previousOverflow");
    expect(shell).toContain('main.style.overflow = "hidden"');
    expect(shell).toContain("shrink-0");
    expect(trade).not.toContain("sticky bottom-0");
    expect(trade).toContain("trade-entry-submit");
    expect(css).toContain(".sticky { position: sticky; }");
    expect(css).toContain("overscroll-behavior: contain");
  });

  it("grafik kabı min-w-0 ile contentRect genişliğine resize edilir", () => {
    const chart = read("src/components/charts/LightweightMarketChart.tsx");
    expect(chart).toContain("min-w-0 w-full overflow-hidden");
    expect(chart).toContain("kr-chart-host");
    expect(chart).toContain("entries[0]?.contentRect.width");
    expect(chart).toContain("chart.applyOptions({ width })");
    expect(chart).toContain("chart.resize(width, height)");
    expect(chart).not.toContain("Math.max(280");
  });
});

describe("Faz 14A — kripto fallback 24s değişim", () => {
  it("son 24 saatteki kapanışı, yoksa en yakın önceki kapanışı kullanır", () => {
    expect(
      changePctFromCandles([
        { time: "2026-12-03", close: 100 },
        { time: "2026-12-04", close: 110 },
      ]),
    ).toBe("10.00");

    const latest = 1_700_000_000;
    expect(
      changePctFromCandles([
        { time: latest - 25 * 3600, close: 200 },
        { time: latest - 2 * 3600, close: 250 },
        { time: latest, close: 220 },
      ]),
    ).toBe("10.00");

    expect(
      changePctFromCandles([
        { time: latest - 2 * 3600, close: 80 },
        { time: latest, close: 76 },
      ]),
    ).toBe("-5.00");
    expect(changePctFromCandles([{ time: latest, close: 10 }])).toBeNull();
  });

  it("24s değişim seçili aralığın mumlarından değil, ticker veya günlük kapanıştan gelir", () => {
    const feed = read("src/components/charts/usePortfolioChartFeed.ts");
    const live = read("src/components/charts/useCryptoLiveFeed.ts");
    const watch = read("src/components/charts/PortfolioWatchlistChart.tsx");
    expect(feed).not.toContain("changePctFromCandles(points)");
    expect(feed).toContain("changePctFromDailyCloses");
    expect(feed).toContain("timeframe=1Y");
    expect(feed).toContain("24s Değişim: %");
    expect(live).toContain("@ticker");
    expect(live).toContain("tickerChangePct");
    expect(watch).toContain("data-change-24h");
    expect(
      changePctFromDailyCloses([
        { close: 100 },
        { close: 110 },
      ]),
    ).toBe("10.00");
  });
});

describe("Faz 14A — select oku ve tema ilk tık", () => {
  it("select okunu sağa sabitler ve temayı ilk pointerdown'da boyar", () => {
    const css = read("src/app/globals.css");
    const theme = read("src/components/theme/ThemeProvider.tsx");
    expect(css).toContain("appearance: none");
    expect(css).toContain("background-position: right 0.7rem center");
    expect(theme).toContain("data-theme-choice");
    expect(theme).toContain("onPointerDown");
    expect(theme).toContain("themeTouched");
    expect(THEME_BOOT_SCRIPT).toContain("data-theme-choice");
    expect(THEME_BOOT_SCRIPT).toContain('addEventListener("pointerdown"');
  });
});
