// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import { metadata, viewport } from "@/app/layout";
import { DashboardHydratingSkeleton } from "@/components/dashboard/DashboardHydratingSkeleton";
import { OnboardingGuideCard } from "@/components/help/OnboardingGuideCard";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ROOT = path.resolve(__dirname, "..");

const PNG_SPECS = [
  { relPath: "public/icons/favicon-32.png", width: 32, height: 32 },
  { relPath: "public/icons/icon-192.png", width: 192, height: 192 },
  { relPath: "public/icons/icon-512.png", width: 512, height: 512 },
  { relPath: "public/icons/icon-maskable-512.png", width: 512, height: 512 },
  { relPath: "public/apple-touch-icon.png", width: 180, height: 180 },
] as const;

describe("Kilitli Rota Uygulama İkonu, İlk Açılış Güven Vaadi ve İskelet", () => {
  const roots: Root[] = [];

  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await act(async () => {
        root.unmount();
      });
    }
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("kendi-rotan-mark.svg mevcuttur ve harici bağımlılık/script içermez", () => {
    const svgPath = path.join(ROOT, "public", "icons", "kendi-rotan-mark.svg");
    expect(fs.existsSync(svgPath)).toBe(true);

    const svg = fs.readFileSync(svgPath, "utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain('id="kilitli-rota-sembol"');
    expect(svg).toContain("scale(0.88)");
    expect(svg.toLowerCase()).not.toContain("<script");
    expect(svg).not.toContain("https://");
    const withoutXmlns = svg.replace('xmlns="http://www.w3.org/2000/svg"', "");
    expect(withoutXmlns).not.toContain("http://");
  });

  it("üretilen 4 PNG ikon geçerli PNG imzasına ve birebir IHDR boyutlarına sahiptir", () => {
    const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

    for (const spec of PNG_SPECS) {
      const fullPath = path.join(ROOT, spec.relPath);
      expect(fs.existsSync(fullPath), `${spec.relPath} bulunamadı`).toBe(true);

      const buf = fs.readFileSync(fullPath);
      expect(buf.length).toBeGreaterThan(32);
      expect(Array.from(buf.subarray(0, 8))).toEqual(pngSignature);
      expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");

      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      expect(width, `${spec.relPath} genişlik`).toBe(spec.width);
      expect(height, `${spec.relPath} yükseklik`).toBe(spec.height);
    }

    const icoPath = path.join(ROOT, "public", "favicon.ico");
    expect(fs.existsSync(icoPath), "public/favicon.ico bulunamadı").toBe(true);
    const ico = fs.readFileSync(icoPath);
    expect(ico.length).toBeGreaterThan(64);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(2);
  });

  it("manifest ve layout ikon referansları ile tema renkleri tutarlıdır", () => {
    const m = manifest();
    expect(m.theme_color).toBe(m.background_color);
    expect(viewport.themeColor).toBe(m.theme_color);

    const manifestIcons = m.icons ?? [];
    expect(manifestIcons).toEqual(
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

    const layoutIcons = metadata.icons as {
      icon?: Array<{ url: string; sizes?: string }>;
      shortcut?: Array<{ url: string }>;
      apple?: Array<{ url: string; sizes?: string }>;
    };
    expect(layoutIcons.icon).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ url: "/favicon.ico?v=2", sizes: "any" }),
        expect.objectContaining({ url: "/icons/favicon-32.png?v=2", sizes: "32x32" }),
        expect.objectContaining({ url: "/icons/icon-192.png?v=2", sizes: "192x192" }),
        expect.objectContaining({ url: "/icons/icon-512.png?v=2", sizes: "512x512" }),
      ]),
    );
    expect(layoutIcons.shortcut).toEqual(
      expect.arrayContaining([expect.objectContaining({ url: "/favicon.ico?v=2" })]),
    );
    expect(layoutIcons.apple).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ url: "/apple-touch-icon.png?v=2", sizes: "180x180" }),
      ]),
    );
  });

  it("OnboardingGuideCard amblemi ve 3 net güven vaadini hatasız render eder", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        createElement(OnboardingGuideCard, {
          hasHoldings: false,
          hasCashflows: false,
          onOpenPortfolioTab: vi.fn(),
          onOpenFireTab: vi.fn(),
        }),
      );
    });

    const card = document.querySelector('[data-testid="onboarding-guide-card"]');
    expect(card).not.toBeNull();
    const markImg = card?.querySelector<HTMLImageElement>('img[src="/icons/kendi-rotan-mark.svg"]');
    expect(markImg).not.toBeNull();

    const promises = document.querySelector('[data-testid="onboarding-trust-promises"]');
    expect(promises?.textContent).toContain(
      "Verileriniz önce kendi cihazınızda kalır (hesap açma ve banka şifresi yok)",
    );
    expect(promises?.textContent).toContain("Tamamen ücretsiz ve reklamsız");
    expect(promises?.textContent).toContain(
      "İstediğiniz an kendi Google Drive'ınıza veya dosyaya yedekleyin",
    );
  });

  it("DashboardHydratingSkeleton hatasız ve erişilebilir biçimde render edilir", () => {
    const html = renderToStaticMarkup(createElement(DashboardHydratingSkeleton));
    expect(html).toContain('data-testid="dashboard-hydrating-skeleton"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Portföy verileri yükleniyor...");
  });
});
