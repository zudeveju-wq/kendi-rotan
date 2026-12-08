// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardChrome } from "@/components/dashboard/DashboardChrome";
import {
  TAB_STORAGE_KEY,
  normalizeAppTab,
  parseInitialTab,
  readSavedTab,
  writeSavedTab,
} from "@/components/dashboard/dashboardTab";
import { PrivacyProvider } from "@/components/privacy/PrivacyProvider";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { tr } from "@/content/tr";

const ROOT = path.resolve(__dirname, "..");

function collectStrings(obj: unknown, prefix = ""): Array<{ key: string; value: string }> {
  if (typeof obj === "string") {
    return [{ key: prefix, value: obj }];
  }
  if (obj && typeof obj === "object") {
    return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
      collectStrings(v, prefix ? `${prefix}.${k}` : k),
    );
  }
  return [];
}

describe("4 Sade Türkçe Sekme, Geriye Dönük Uyumluluk ve Jargon Temizliği", () => {
  it("4 sekme başlığı tam olarak Özet, Varlıklarım, Bütçe & Hedef ve Ayarlar olur", () => {
    expect(tr.nav.tabs.ozet.label).toBe("Özet");
    expect(tr.nav.tabs.portfoy.label).toBe("Varlıklarım");
    expect(tr.nav.tabs.fire.label).toBe("Bütçe & Hedef");
    expect(tr.nav.tabs.araclar.label).toBe("Ayarlar");

    const html = renderToStaticMarkup(
      createElement(
        ThemeProvider,
        null,
        createElement(
          PrivacyProvider,
          { defaultPrivate: false },
          createElement(DashboardChrome, {
            activeTab: "ozet",
            onSelectTab: () => {},
            onOpenQuickAdd: () => {},
            tradeEntryBlocked: false,
            displayCurrency: "TRY",
            onToggleCurrency: () => {},
            syncBadge: createElement("span", null, "Yalnızca Cihazda"),
          }),
        ),
      ),
    );

    expect(html).toContain(">Özet<");
    expect(html).toContain(">Varlıklarım<");
    expect(html).toContain(">Bütçe &amp; Hedef<");
    expect(html).toContain(">Ayarlar<");
    expect(html).toContain('data-testid="mobile-quick-add-button"');
    expect(html).toContain('data-testid="desktop-quick-add-button"');
  });

  it("eski ve yeni sekme anahtarları URL ve localStorage üzerinden kayıpsız yönlenir", () => {
    expect(normalizeAppTab("ozet")).toBe("ozet");
    expect(normalizeAppTab("portfoy")).toBe("portfoy");
    expect(normalizeAppTab("varliklarim")).toBe("portfoy");
    expect(normalizeAppTab("fire")).toBe("fire");
    expect(normalizeAppTab("butce-hedef")).toBe("fire");
    expect(normalizeAppTab("araclar")).toBe("araclar");
    expect(normalizeAppTab("ayarlar")).toBe("araclar");
    expect(normalizeAppTab("settings")).toBe("araclar");
    expect(normalizeAppTab("bilinmeyen")).toBeNull();

    const storage = new Map<string, string>();
    const getItem = (k: string) => storage.get(k) ?? null;
    const setItem = (k: string, v: string) => {
      storage.set(k, v);
    };

    // Eski localStorage kayıtları hatasız yönlenir
    storage.set(TAB_STORAGE_KEY, "portfoy");
    expect(readSavedTab(getItem)).toBe("portfoy");
    expect(parseInitialTab("", getItem)).toBe("portfoy");

    storage.set(TAB_STORAGE_KEY, "fire");
    expect(parseInitialTab("", getItem)).toBe("fire");

    storage.set(TAB_STORAGE_KEY, "araclar");
    expect(parseInitialTab("", getItem)).toBe("araclar");

    // URL parametresi localStorage'a göre önceliklidir
    expect(parseInitialTab("?tab=varliklarim", getItem)).toBe("portfoy");
    expect(parseInitialTab("?tab=ayarlar", getItem)).toBe("araclar");
    expect(parseInitialTab("?tab=butce-hedef", getItem)).toBe("fire");
    expect(parseInitialTab("?quick=expense", getItem)).toBe("fire");

    writeSavedTab("araclar", setItem);
    expect(storage.get(TAB_STORAGE_KEY)).toBe("araclar");
  });

  it("görünür Türkçe sözlükte teknik/İngilizce jargon sızıntısı bulunmaz", () => {
    const entries = collectStrings(tr);
    const forbiddenPatterns: Array<{ pattern: RegExp; name: string }> = [
      { pattern: /\bFIRE\b/i, name: "FIRE" },
      { pattern: /\bRunway\b/i, name: "Runway" },
      { pattern: /\bWAC\b/i, name: "WAC" },
      { pattern: /\bFIFO\b/i, name: "FIFO" },
      { pattern: /\bCiphertext\b/i, name: "Ciphertext" },
      { pattern: /\bSync Payload\b/i, name: "Sync Payload" },
      { pattern: /\bVault\b/i, name: "Vault" },
      { pattern: /\bDry-run\b/i, name: "Dry-run" },
      { pattern: /\bProvenance\b/i, name: "Provenance" },
      { pattern: /\bZero-Knowledge\b/i, name: "Zero-Knowledge" },
      { pattern: /\bSnapshot\b/i, name: "Snapshot" },
    ];

    for (const { key, value } of entries) {
      for (const { pattern, name } of forbiddenPatterns) {
        expect(
          pattern.test(value),
          `Sözlükte teknik/İngilizce jargon (${name}) tespit edildi: ${key} = "${value}"`,
        ).toBe(false);
      }
    }
  });

  it("mobil alt navigasyon 4 sekme + (+) için >= 48x48px dokunma hedefi ve taşmama kurallarını korur", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
    expect(css).toContain(".kr-nav-item");
    expect(css).toMatch(/\.kr-nav-item\s*\{[\s\S]*min-height:\s*48px[\s\S]*min-width:\s*48px/);
    expect(css).toMatch(/\.kr-mobile-quick-add\s*\{[\s\S]*min-width:\s*48px[\s\S]*min-height:\s*48px/);
  });
});
