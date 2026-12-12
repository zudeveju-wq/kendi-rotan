import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { buildAssetLinksPayload } from "@/app/.well-known/assetlinks.json/assetLinksService";
import { GET as getAssetLinks } from "@/app/.well-known/assetlinks.json/route";
import { buildHealthPayload } from "@/app/api/health/healthService";
import { GET as getHealth } from "@/app/api/health/route";
import type { SqlExecutor, SqlQueryResult } from "@/core/db";
import { metadata, viewport } from "@/app/layout";
import { validateDonationUrl } from "@/components/dashboard/donationUrl";
import { VoluntarySupportCard } from "@/components/dashboard/VoluntarySupportCard";
import { THEME_TOKENS } from "@/components/theme/themeTokens";

const ROOT = path.resolve(__dirname, "..");

const ORIGINAL_ENV = {
  DATABASE_URL: process.env.DATABASE_URL,
  TWA_PACKAGE_NAME: process.env.TWA_PACKAGE_NAME,
  TWA_SHA256_FINGERPRINTS: process.env.TWA_SHA256_FINGERPRINTS,
};

afterEach(() => {
  process.env.DATABASE_URL = ORIGINAL_ENV.DATABASE_URL;
  process.env.TWA_PACKAGE_NAME = ORIGINAL_ENV.TWA_PACKAGE_NAME;
  process.env.TWA_SHA256_FINGERPRINTS = ORIGINAL_ENV.TWA_SHA256_FINGERPRINTS;
});

describe("Faz 10A — iOS PWA, TWA AssetLinks, Health, Cron ve Destek Guvenligi", () => {
  it("iOS PWA metadata, viewport-fit=cover, safe-area ve opak 180x180 PNG dogrulanir", () => {
    expect(viewport.viewportFit).toBe("cover");
    expect(viewport.themeColor).toBe(THEME_TOKENS.dark.bgCanvas);

    const appleWebApp = metadata.appleWebApp as {
      capable?: boolean;
      statusBarStyle?: string;
      title?: string;
    };
    expect(appleWebApp?.capable).toBe(true);
    expect(appleWebApp?.statusBarStyle).toBe("black-translucent");
    expect(appleWebApp?.title).toBe("Kendi Rotan");

    const icons = metadata.icons as { apple?: Array<{ url: string; sizes?: string }> };
    expect(icons?.apple?.[0]?.url).toBe("/apple-touch-icon.png?v=2");
    expect(icons?.apple?.[0]?.sizes).toBe("180x180");

    const iconBuf = fs.readFileSync(path.join(ROOT, "public/apple-touch-icon.png"));
    expect(iconBuf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
    // PNG IHDR: width=180, height=180, colorType=2 (RGB, alpha yok -> opak)
    expect(iconBuf.readUInt32BE(16)).toBe(180);
    expect(iconBuf.readUInt32BE(20)).toBe(180);
    expect(iconBuf[25]).toBe(2);

    const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
    expect(css).toContain("env(safe-area-inset-top");
    expect(css).toContain("env(safe-area-inset-bottom");
  });

  it("assetlinks route env tanimliysa coklu parmak izini ayristirir, bos ise [] doner", async () => {
    delete process.env.TWA_PACKAGE_NAME;
    delete process.env.TWA_SHA256_FINGERPRINTS;

    const emptyRes = await getAssetLinks();
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.headers.get("content-type")).toContain("application/json");
    expect(emptyRes.headers.get("cache-control")).toBeTruthy();
    expect(await emptyRes.json()).toEqual([]);

    const fp1 =
      "aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99:aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99";
    const fp2 =
      "11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF:11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF";

    process.env.TWA_PACKAGE_NAME = "com.kendirotan.app";
    process.env.TWA_SHA256_FINGERPRINTS = `${fp1}, gecersiz-fp, ${fp2}`;

    const fullRes = await getAssetLinks();
    const json = (await fullRes.json()) as ReturnType<typeof buildAssetLinksPayload>;
    expect(json).toHaveLength(1);
    expect(json[0]?.target.package_name).toBe("com.kendirotan.app");
    expect(json[0]?.target.sha256_cert_fingerprints).toEqual([fp1.toUpperCase(), fp2]);
  });

  it("/api/health DATABASE_URL yokken cokmez ve gizli bilgi sizdirmaz", async () => {
    delete process.env.DATABASE_URL;
    const res = await getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const body = (await res.json()) as {
      status: string;
      timestamp: string;
      db: string;
      marketCache: unknown;
    };
    expect(body.status).toBe("degraded");
    expect(body.db).toBe("unconfigured");
    expect(body.marketCache).toBeNull();
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);

    const mockExecutor: SqlExecutor = async <T extends Record<string, unknown>>(sql: string) => {
      if (sql.includes("SELECT 1")) {
        return { rows: [{ ok: 1 }], rowCount: 1 } as unknown as SqlQueryResult<T>;
      }
      return {
        rows: [
          {
            total_assets: 4,
            stale_count: 1,
            last_updated_at: "2026-12-04T12:00:00.000Z",
            earliest_stale_since: "2026-12-04T11:30:00.000Z",
          },
        ],
        rowCount: 1,
      } as unknown as SqlQueryResult<T>;
    };
    const okPayload = await buildHealthPayload(mockExecutor);
    expect(okPayload.status).toBe("ok");
    expect(okPayload.db).toBe("connected");
    expect(okPayload.marketCache).toEqual({
      totalAssets: 4,
      staleCount: 1,
      lastUpdatedAt: "2026-12-04T12:00:00.000Z",
      staleSinceEarliest: "2026-12-04T11:30:00.000Z",
    });

    const errPayload = await buildHealthPayload(async () => {
      throw new Error("Neon SQL baglanti hatasi: gizli-token-123");
    });
    expect(errPayload.status).toBe("degraded");
    expect(errPayload.db).toBe("error");
    expect(JSON.stringify(errPayload)).not.toContain("gizli-token-123");
    expect(JSON.stringify(errPayload)).not.toContain("Neon SQL");
  });

  it("validateDonationUrl ve SupportFooter yalnizca guvenli https URL kabul eder", () => {
    expect(validateDonationUrl("https://github.com/sponsors/kendi-rotan")).toBe(
      "https://github.com/sponsors/kendi-rotan",
    );

    const invalidCases = [
      undefined,
      null,
      "",
      "   ",
      "#",
      "#destek",
      "http://github.com/sponsors/kendi-rotan",
      "javascript:alert(1)",
      "https://example.com/donate",
      "https://sub.example.org/support",
      "https://placeholder.com/pay",
      "https://user:pass@github.com/sponsors/test",
    ];
    for (const candidate of invalidCases) {
      expect(validateDonationUrl(candidate), `Reddedilmeliydi: ${String(candidate)}`).toBeNull();
    }

    const validMarkup = renderToStaticMarkup(
      createElement(VoluntarySupportCard, {
        isAndroidApp: false,
        donationUrl: "https://github.com/sponsors/kendi-rotan",
      }),
    );
    expect(validMarkup).toContain("Projeyi Yaşat / Destekle");
  });

  it("guvenlik basliklari, market-prices-cron.yml, .env.example ve DEPLOY_CHECKLIST.md hazirdir", () => {
    const nextConfig = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    expect(nextConfig).toContain("X-Content-Type-Options");
    expect(nextConfig).toContain("nosniff");
    expect(nextConfig).toContain("Referrer-Policy");
    expect(nextConfig).toContain("Permissions-Policy");

    const cronWorkflow = fs.readFileSync(
      path.join(ROOT, ".github/workflows/market-prices-cron.yml"),
      "utf8",
    );
    expect(cronWorkflow).toContain("workflow_dispatch");
    expect(cronWorkflow).toContain("python -m pytest cron/tests");
    expect(cronWorkflow).toContain("python -m cron.runner");
    expect(cronWorkflow).toContain("DATABASE_URL");

    const envExample = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
    expect(envExample).toContain("DATABASE_URL=");
    expect(envExample).toContain("NEXT_PUBLIC_DONATION_URL=");
    expect(envExample).toContain("TWA_PACKAGE_NAME=");
    expect(envExample).toContain("TWA_SHA256_FINGERPRINTS=");

    expect(fs.existsSync(path.join(ROOT, "DEPLOY_CHECKLIST.md"))).toBe(true);
  });
});
