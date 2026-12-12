import type { ChartViewMode } from "@/core/finance";

export const THEME_STORAGE_KEY = "kendi_rotan_theme";
export const DEFAULT_THEME_PREFERENCE = "dark" as const;

export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

export interface ThemeTokenSet {
  bgCanvas: string;
  bgSurface1: string;
  bgSurface2: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  accentPrimary: string;
  accentGold: string;
  positive: string;
  negative: string;
  onAccent: string;
  onPositive: string;
}

/** Grafik tuvali hex/rgb kilitleri. CSS yüzeyleri aynı paletin OKLCH karşılığıdır. */
export const THEME_TOKENS: Record<ResolvedTheme, ThemeTokenSet> = {
  dark: {
    bgCanvas: "#000000",
    bgSurface1: "#0E1217",
    bgSurface2: "#161C24",
    borderSubtle: "rgba(255, 255, 255, 0.11)",
    textPrimary: "#F3F5F7",
    textSecondary: "#94A0B2",
    accentPrimary: "#4C8BF5",
    accentGold: "#F59E0B",
    positive: "#10B981",
    negative: "#F43F5E",
    onAccent: "#000000",
    onPositive: "#000000",
  },
  light: {
    bgCanvas: "#F3F6FA",
    bgSurface1: "#FFFFFF",
    bgSurface2: "#E8EDF4",
    borderSubtle: "rgba(15, 23, 42, 0.11)",
    textPrimary: "#0F172A",
    textSecondary: "#475569",
    accentPrimary: "#2563EB",
    accentGold: "#F59E0B",
    positive: "#059669",
    negative: "#E11D48",
    onAccent: "#FFFFFF",
    onPositive: "#0F172A",
  },
};

export function isThemePreference(value: string | null | undefined): value is ThemePreference {
  return value === "dark" || value === "light" || value === "system";
}

export function readThemePreference(getItem: (key: string) => string | null): ThemePreference {
  try {
    const raw = getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : DEFAULT_THEME_PREFERENCE;
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function writeThemePreference(
  setItem: (key: string, value: string) => void,
  preference: ThemePreference,
): void {
  setItem(THEME_STORAGE_KEY, preference);
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return preference;
}

export interface ChartPalette {
  background: string;
  text: string;
  grid: string;
  crosshair: string;
  border: string;
  positive: string;
  negative: string;
  areaTop: string;
  areaBottom: string;
  areaNegTop: string;
  areaNegBottom: string;
}

function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.replace("#", "");
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function chartPaletteFor(theme: ResolvedTheme): ChartPalette {
  const tokens = THEME_TOKENS[theme];
  return {
    background: tokens.bgSurface1,
    text: tokens.textSecondary,
    grid: tokens.borderSubtle,
    crosshair: tokens.textSecondary,
    border: tokens.borderSubtle,
    positive: tokens.positive,
    negative: tokens.negative,
    areaTop: hexToRgba(tokens.positive, 0.22),
    areaBottom: hexToRgba(tokens.positive, 0.02),
    areaNegTop: hexToRgba(tokens.negative, 0.22),
    areaNegBottom: hexToRgba(tokens.negative, 0.02),
  };
}

export function chartChromeOptions(palette: ChartPalette) {
  return {
    layout: {
      background: { type: "solid" as const, color: palette.background },
      textColor: palette.text,
      fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    },
    grid: {
      vertLines: { color: palette.grid },
      horzLines: { color: palette.grid },
    },
    crosshair: {
      vertLine: { color: palette.crosshair, width: 1 as const, style: 2 as const },
      horzLine: { color: palette.crosshair, width: 1 as const, style: 2 as const },
    },
    rightPriceScale: {
      visible: true,
      autoScale: true,
      alignLabels: true,
      borderVisible: true,
      borderColor: palette.border,
      minimumWidth: 84,
      entireTextOnly: false,
      ticksVisible: true,
      scaleMargins: { top: 0.12, bottom: 0.14 },
    },
    leftPriceScale: { visible: false },
    timeScale: { borderColor: palette.border, timeVisible: true },
  };
}

export function seriesPaintOptions(
  palette: ChartPalette,
  mode: ChartViewMode,
  isNegative = false,
): Record<string, string | number | boolean> {
  if (mode === "candlestick") {
    return {
      upColor: palette.positive,
      downColor: palette.negative,
      borderVisible: false,
      wickUpColor: palette.positive,
      wickDownColor: palette.negative,
    };
  }
  const stroke = isNegative ? palette.negative : palette.positive;
  if (mode === "line") {
    return { color: stroke, lineWidth: 2 as const, priceLineVisible: false };
  }
  return {
    lineColor: stroke,
    topColor: isNegative ? palette.areaNegTop : palette.areaTop,
    bottomColor: isNegative ? palette.areaNegBottom : palette.areaBottom,
    lineWidth: 2 as const,
    priceLineVisible: false,
  };
}

export interface ThemePaintable {
  applyOptions: (options: object) => void;
}

/** Grafik örneğini yok etmeden chrome ve seri boyasını günceller. */
export function applyChartTheme(
  chart: ThemePaintable,
  series: ThemePaintable,
  palette: ChartPalette,
  mode: ChartViewMode,
  isNegative = false,
): void {
  chart.applyOptions(chartChromeOptions(palette));
  series.applyOptions(seriesPaintOptions(palette, mode, isNegative));
}

export const THEME_BOOT_SCRIPT = `(function(){try{var k="${THEME_STORAGE_KEY}";var p=localStorage.getItem(k);if(p!=="dark"&&p!=="light"&&p!=="system")p="${DEFAULT_THEME_PREFERENCE}";var sys=window.matchMedia("(prefers-color-scheme: dark)").matches;var t=p==="light"||(p==="system"&&!sys)?"light":"dark";var root=document.documentElement;function paint(theme,bg){root.style.backgroundColor=theme==="light"?bg:"#000000";root.style.colorScheme=theme==="light"?"light":"dark";root.style.color=theme==="light"?"${THEME_TOKENS.light.textPrimary}":"${THEME_TOKENS.dark.textPrimary}";if(theme==="light"){root.classList.remove("bg-black","text-slate-100");}else{root.classList.add("bg-black","text-slate-100");}var nodes=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<nodes.length;i++){nodes[i].setAttribute("content",bg);}}root.setAttribute("data-theme",t);root.setAttribute("data-theme-preference",p);var c=t==="light"?"${THEME_TOKENS.light.bgCanvas}":"${THEME_TOKENS.dark.bgCanvas}";paint(t,c);if(localStorage.getItem("kendi_rotan_privacy")==="1"){root.setAttribute("data-privacy","1");}document.addEventListener("pointerdown",function(e){var el=e.target;if(el&&el.nodeType===3)el=el.parentElement;var n=el&&el.closest?el.closest("[data-theme-choice]"):null;if(!n)return;var choice=n.getAttribute("data-theme-choice");if(choice!=="dark"&&choice!=="light"&&choice!=="system")return;try{localStorage.setItem(k,choice);}catch(err){}var sys2=window.matchMedia("(prefers-color-scheme: dark)").matches;var next=choice==="light"||(choice==="system"&&!sys2)?"light":"dark";root.setAttribute("data-theme",next);root.setAttribute("data-theme-preference",choice);var color=next==="light"?"${THEME_TOKENS.light.bgCanvas}":"${THEME_TOKENS.dark.bgCanvas}";paint(next,color);},true);}catch(e){}})();`;
