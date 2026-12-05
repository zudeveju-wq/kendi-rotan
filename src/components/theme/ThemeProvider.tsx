"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_TOKENS,
  isThemePreference,
  readThemePreference,
  resolveTheme,
  writeThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "./themeTokens";

export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function syncThemeColor(color: string): void {
  const nodes = Array.from(document.querySelectorAll('meta[name="theme-color"]'));
  const primary = nodes[0] ?? document.createElement("meta");
  if (!nodes.length) {
    primary.setAttribute("name", "theme-color");
    document.head.appendChild(primary);
  }
  primary.setAttribute("content", color);
  for (const extra of nodes.slice(1)) {
    extra.remove();
  }
}

function paintTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference, systemPrefersDark());
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-preference", preference);
  syncThemeColor(THEME_TOKENS[resolved].bgCanvas);
  try {
    writeThemePreference((key, value) => window.localStorage.setItem(key, value), preference);
  } catch {
    // Gizli sekmede depolama kapalıysa tema yine DOM'a yazılır.
  }
  return resolved;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(DEFAULT_THEME_PREFERENCE);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("dark");
  const themeTouched = useRef(false);

  useLayoutEffect(() => {
    if (!themeTouched.current) {
      const domPref = document.documentElement.getAttribute("data-theme-preference");
      const stored = isThemePreference(domPref)
        ? domPref
        : readThemePreference((key) => window.localStorage.getItem(key));
      setPreferenceState(stored);
      setResolvedTheme(paintTheme(stored));
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const current = readThemePreference((key) => window.localStorage.getItem(key));
      if (current === "system") {
        setResolvedTheme(paintTheme("system"));
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    themeTouched.current = true;
    setPreferenceState(next);
    setResolvedTheme(paintTheme(next));
  }, []);

  const value = useMemo(
    () => ({ preference, resolvedTheme, setPreference }),
    [preference, resolvedTheme, setPreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      preference: DEFAULT_THEME_PREFERENCE,
      resolvedTheme: "dark",
      setPreference: () => {},
    };
  }
  return ctx;
}

const THEME_OPTIONS: ReadonlyArray<{ id: ThemePreference; label: string; aria: string }> = [
  { id: "dark", label: "Koyu", aria: "Koyu tema" },
  { id: "light", label: "Açık", aria: "Sıcak açık tema" },
  { id: "system", label: "Sistem", aria: "Sistem teması" },
];

export function ThemeSwitcher() {
  const { preference, setPreference } = useTheme();

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return;
    }
    event.preventDefault();
    const index = THEME_OPTIONS.findIndex((item) => item.id === preference);
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const next = THEME_OPTIONS[(index + delta + THEME_OPTIONS.length) % THEME_OPTIONS.length];
    if (!next) {
      return;
    }
    setPreference(next.id);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="theme-option-${next.id}"]`)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label="Tema seçimi"
      data-testid="theme-switcher"
      className="flex flex-wrap gap-1"
      onKeyDown={onKeyDown}
    >
      {THEME_OPTIONS.map((item) => {
        const selected = preference === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={item.aria}
            data-testid={`theme-option-${item.id}`}
            data-theme-choice={item.id}
            onPointerDown={(event) => {
              if (event.pointerType === "mouse" && event.button !== 0) return;
              setPreference(item.id);
            }}
            onClick={() => setPreference(item.id)}
            className={`kr-touch-target rounded-md border px-3 text-xs font-semibold ${
              selected ? "kr-chip-active" : "border-slate-300 bg-white text-slate-800"
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
