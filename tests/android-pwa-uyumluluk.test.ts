import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { convertTryToDisplay } from "@/components/dashboard/usePortfolioStore";

const ROOT = path.resolve(__dirname, "..");

describe("Android & Play Store (PWA/TWA) Uyumlulugu", () => {
  it("manifest Android TWA ve PWA kurulum gereksinimlerini karsilar", () => {
    const data = manifest();
    expect(data.start_url).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.orientation).toBe("portrait");
    expect(data.icons?.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(data.icons?.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(data.icons?.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
    expect((data.shortcuts ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("zorunlu PWA ikonlari, service worker ve assetlinks.json mevcuttur", () => {
    const requiredFiles = [
      "public/icons/icon-192.png",
      "public/icons/icon-512.png",
      "public/icons/icon-maskable-512.png",
      "public/sw.js",
      "public/.well-known/assetlinks.json",
    ];

    for (const relPath of requiredFiles) {
      const fullPath = path.join(ROOT, relPath);
      expect(fs.existsSync(fullPath), `${relPath} eksik`).toBe(true);
      expect(fs.statSync(fullPath).size, `${relPath} bos`).toBeGreaterThan(0);
    }

    const assetLinks = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/.well-known/assetlinks.json"), "utf8"),
    ) as Array<{ target?: { namespace?: string; package_name?: string } }>;
    expect(assetLinks[0]?.target?.namespace).toBe("android_app");
    expect(assetLinks[0]?.target?.package_name).toBe("com.kendirotan.app");
  });

  it("TL <-> USD gorunum donusumu Decimal hassasiyetiyle calisir", () => {
    expect(convertTryToDisplay("360000", "TRY", "36.00")).toBe("360000.00");
    expect(convertTryToDisplay("360000", "USD", "36.00")).toBe("10000.00");
    expect(convertTryToDisplay("360000", "USD", "0")).toBe("360000.00");
  });
});
