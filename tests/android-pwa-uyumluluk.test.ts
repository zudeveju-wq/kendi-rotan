import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildAssetLinksPayload } from "@/app/.well-known/assetlinks.json/assetLinksService";
import { GET as getAssetLinks } from "@/app/.well-known/assetlinks.json/route";
import manifest from "@/app/manifest";
import { buildAndroidCashflowSummaryPayload } from "@/components/dashboard/androidCashflowBridge";
import { convertTryToDisplay } from "@/components/dashboard/usePortfolioStore";
import { THEME_TOKENS } from "@/components/theme/themeTokens";

const ROOT = path.resolve(__dirname, "..");

describe("Android & Play Store (PWA/TWA) Uyumlulugu", () => {
  it("manifest Android 16 (API 36) TWA ve PWA kurulum gereksinimlerini karsilar", () => {
    const data = manifest();
    expect(data.id).toBe("/");
    expect(data.start_url).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.orientation).toBe("portrait");
    expect(data.lang).toBe("tr");
    expect(data.theme_color).toBe(THEME_TOKENS.dark.bgCanvas);
    expect(data.background_color).toBe(THEME_TOKENS.dark.bgCanvas);
    expect(data.prefer_related_applications).toBe(false);
    expect(data.icons?.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(data.icons?.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(data.icons?.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
    expect((data.shortcuts ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("zorunlu PWA ikonlari, service worker ve dinamik assetlinks route mevcuttur", async () => {
    const requiredFiles = [
      "public/favicon.ico",
      "public/icons/favicon-32.png",
      "public/icons/icon-192.png",
      "public/icons/icon-512.png",
      "public/icons/icon-maskable-512.png",
      "public/apple-touch-icon.png",
      "public/sw.js",
      "src/app/.well-known/assetlinks.json/route.ts",
    ];

    for (const relPath of requiredFiles) {
      const fullPath = path.join(ROOT, relPath);
      expect(fs.existsSync(fullPath), `${relPath} eksik`).toBe(true);
      expect(fs.statSync(fullPath).size, `${relPath} bos`).toBeGreaterThan(0);
    }

    expect(buildAssetLinksPayload(undefined, undefined)).toEqual([]);
    const sampleFp =
      "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
    const assetLinks = buildAssetLinksPayload("app.kendirotan.twa", sampleFp);
    expect(assetLinks[0]?.relation).toContain("delegate_permission/common.handle_all_urls");
    expect(assetLinks[0]?.target?.namespace).toBe("android_app");
    expect(assetLinks[0]?.target?.package_name).toBe("app.kendirotan.twa");
    expect(assetLinks[0]?.target?.sha256_cert_fingerprints).toEqual([sampleFp]);

    const prevPkg = process.env.TWA_PACKAGE_NAME;
    const prevFp = process.env.TWA_SHA256_FINGERPRINTS;
    try {
      process.env.TWA_PACKAGE_NAME = "app.kendirotan.twa";
      process.env.TWA_SHA256_FINGERPRINTS = sampleFp;
      const res = await getAssetLinks();
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("application/json");
      expect(res.headers.get("Cache-Control")).toContain("max-age=300");
      const body = (await res.json()) as typeof assetLinks;
      expect(body[0]?.target?.package_name).toBe("app.kendirotan.twa");
    } finally {
      if (prevPkg === undefined) delete process.env.TWA_PACKAGE_NAME;
      else process.env.TWA_PACKAGE_NAME = prevPkg;
      if (prevFp === undefined) delete process.env.TWA_SHA256_FINGERPRINTS;
      else process.env.TWA_SHA256_FINGERPRINTS = prevFp;
    }

    const swSource = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(swSource).toContain("resolveCacheVersion");
    expect(swSource).toContain("kendi-rotan-${resolveCacheVersion()}");
    expect(swSource).toContain("/_next/static/");
    expect(swSource).toContain("background:#0b0f14;color:#e6edf3");
    expect(swSource).toContain("prefers-color-scheme: light");
    expect(swSource).toContain("/.well-known/");
    expect(swSource).toContain("/api/");
    expect(swSource).toContain("/icons/icon-maskable-512.png");

    const layoutSource = fs.readFileSync(path.join(ROOT, "src/app/layout.tsx"), "utf8");
    expect(layoutSource).toContain('interactiveWidget: "resizes-content"');
  });

  it("TL <-> USD gorunum donusumu Decimal hassasiyetiyle calisir", () => {
    expect(convertTryToDisplay("360000", "TRY", "36.00")).toBe("360000.00");
    expect(convertTryToDisplay("360000", "USD", "36.00")).toBe("10000.00");
    expect(convertTryToDisplay("360000", "USD", "0")).toBe("360000.00");
  });

  it("manifest tek dokunusla hizli gider/gelir kisayollarini ve Android widget ozet payloadunu uretir", () => {
    const data = manifest();
    const shortcuts = data.shortcuts ?? [];
    expect(shortcuts.some((s) => s.url === "/?quick=expense")).toBe(true);
    expect(shortcuts.some((s) => s.url === "/?quick=income")).toBe(true);

    const unmasked = buildAndroidCashflowSummaryPayload({
      monthFlow: {
        activeMonth: "2026-12",
        totalIncome: "50000.00",
        netCashflow: "15000.00",
        savingsRatePct: "30.00",
        monthlySavingsTry: "15000.00",
      },
      displayCurrency: "TRY",
      usdTryRate: "35.00",
      masked: false,
    });
    expect(unmasked).toEqual({
      month: "2026-12",
      currency: "TRY",
      masked: false,
      totalIncome: "50000.00",
      totalExpense: "35000.00",
      netCashflow: "15000.00",
      savingsRatePct: "30.00",
    });

    const masked = buildAndroidCashflowSummaryPayload({
      monthFlow: {
        activeMonth: "2026-12",
        totalIncome: "50000.00",
        netCashflow: "15000.00",
        savingsRatePct: "30.00",
        monthlySavingsTry: "15000.00",
      },
      displayCurrency: "TRY",
      usdTryRate: "35.00",
      masked: true,
    });
    expect(masked).toEqual({
      month: "2026-12",
      currency: "TRY",
      masked: true,
      totalIncome: null,
      totalExpense: null,
      netCashflow: null,
      savingsRatePct: null,
    });
  });
});
