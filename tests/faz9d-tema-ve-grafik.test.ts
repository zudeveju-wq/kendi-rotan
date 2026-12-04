import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  THEME_BOOT_SCRIPT,
  THEME_STORAGE_KEY,
  THEME_TOKENS,
  applyChartTheme,
  chartChromeOptions,
  chartPaletteFor,
  readThemePreference,
  resolveTheme,
  seriesPaintOptions,
  writeThemePreference,
} from "@/components/theme/themeTokens";

const ROOT = path.resolve(__dirname, "..");

function memoryStorage() {
  const bag = new Map<string, string>();
  return {
    getItem: (key: string) => bag.get(key) ?? null,
    setItem: (key: string, value: string) => {
      bag.set(key, value);
    },
  };
}

describe("Faz 9D — Calm Fintech tema token kilidi", () => {
  it("DESIGN.md ve globals.css Deep Obsidian ile Warm Paper tokenlarini tasir", () => {
    const design = fs.readFileSync(path.join(ROOT, "DESIGN.md"), "utf8").toLowerCase();
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8").toLowerCase();
    const names = [
      "--bg-canvas",
      "--bg-surface-1",
      "--bg-surface-2",
      "--border-subtle",
      "--text-primary",
      "--text-secondary",
      "--accent-primary",
      "--accent-gold",
      "--positive",
      "--negative",
    ];

    for (const theme of ["dark", "light"] as const) {
      for (const name of names) {
        expect(design, name).toContain(name);
        expect(css, name).toContain(name);
      }
      const tokens = THEME_TOKENS[theme];
      for (const hex of Object.values(tokens)) {
        expect(css, hex).toContain(hex.toLowerCase());
        expect(design, hex).toContain(hex.toLowerCase());
      }
    }
  });

  it("Koyu, sicak acik ve sistem tercihini cozer; bos depoda koyu varsayilandir", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");

    const store = memoryStorage();
    expect(readThemePreference(store.getItem)).toBe("dark");
    writeThemePreference(store.setItem, "light");
    expect(readThemePreference(store.getItem)).toBe("light");
    expect(store.getItem(THEME_STORAGE_KEY)).toBe("light");
    writeThemePreference(store.setItem, "system");
    expect(readThemePreference(store.getItem)).toBe("system");
  });

  it("engelleyici tema betigi koyu flas, theme-color ve gizlilik anahtarini kurar", () => {
    expect(THEME_BOOT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_BOOT_SCRIPT).toContain('setAttribute("data-theme"');
    expect(THEME_BOOT_SCRIPT).toContain('meta[name="theme-color"]');
    expect(THEME_BOOT_SCRIPT).toContain(THEME_TOKENS.dark.bgCanvas);
    expect(THEME_BOOT_SCRIPT).toContain(THEME_TOKENS.light.bgCanvas);
    expect(THEME_BOOT_SCRIPT).toContain("kendi_rotan_privacy");
    expect(THEME_BOOT_SCRIPT).toContain('p="dark"');
  });
});

describe("Faz 9D — lightweight-charts tema eslemesi", () => {
  it("grafik zemini, izgara, eksen, crosshair ve seri renklerini tokenlara baglar", () => {
    for (const theme of ["dark", "light"] as const) {
      const palette = chartPaletteFor(theme);
      const tokens = THEME_TOKENS[theme];
      const chrome = chartChromeOptions(palette);
      const area = seriesPaintOptions(palette, "area");
      const line = seriesPaintOptions(palette, "line");
      const candle = seriesPaintOptions(palette, "candlestick");

      expect(palette.background).toBe(tokens.bgSurface1);
      expect(chrome.layout.background.color).toBe(tokens.bgSurface1);
      expect(chrome.layout.textColor).toBe(tokens.textSecondary);
      expect(chrome.grid.vertLines.color).toBe(tokens.borderSubtle);
      expect(chrome.grid.horzLines.color).toBe(tokens.borderSubtle);
      expect(chrome.crosshair.vertLine.color).toBe(tokens.textSecondary);
      expect(chrome.crosshair.horzLine.color).toBe(tokens.textSecondary);
      expect(area.lineColor).toBe(tokens.positive);
      expect(line.color).toBe(tokens.positive);
      expect(candle.upColor).toBe(tokens.positive);
      expect(candle.downColor).toBe(tokens.negative);
    }
  });

  it("applyOptions cagrisini grafik ornegini yeniden kurmadan yapar", () => {
    const calls: string[] = [];
    const chart = {
      applyOptions: (options: object) => {
        calls.push(`chart:${"layout" in options ? "chrome" : "other"}`);
      },
    };
    const series = {
      applyOptions: () => {
        calls.push("series");
      },
    };
    applyChartTheme(chart, series, chartPaletteFor("light"), "area");
    expect(calls).toEqual(["chart:chrome", "series"]);
    expect(chartPaletteFor("light").background).toBe("#FFFFFF");
    expect(chartPaletteFor("dark").positive).toBe("#2FB380");
    expect(chartPaletteFor("dark").negative).toBe("#E06C75");
  });
});
