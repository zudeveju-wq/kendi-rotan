import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Faz 10A — Prodüksiyon, iOS PWA, Health, AssetLinks ve Destek Güvenliği", () => {
  test("a) GET /.well-known/assetlinks.json ve GET /api/health güvenli JSON döner", async ({
    request,
  }) => {
    const assetLinksRes = await request.get("/.well-known/assetlinks.json");
    expect(assetLinksRes.status()).toBe(200);
    expect(assetLinksRes.headers()["content-type"]).toContain("application/json");
    const assetLinksJson = await assetLinksRes.json();
    expect(Array.isArray(assetLinksJson)).toBe(true);

    const healthRes = await request.get("/api/health");
    expect([200, 503]).toContain(healthRes.status());
    expect(healthRes.headers()["cache-control"]).toBe("no-store");
    const healthJson = (await healthRes.json()) as {
      status?: string;
      timestamp?: string;
      db?: string;
      marketCache?: unknown;
    };
    expect(["ok", "degraded"]).toContain(healthJson.status);
    expect(["connected", "unconfigured", "error"]).toContain(healthJson.db);
    expect(Number.isNaN(Date.parse(healthJson.timestamp ?? ""))).toBe(false);

    const serialized = JSON.stringify(healthJson);
    expect(serialized).not.toContain("postgres://");
    expect(serialized).not.toContain("DATABASE_URL");
    expect(serialized).not.toContain("ciphertext");
  });

  test("b) HTML head içinde apple-touch-icon ve viewport-fit=cover mevcuttur", async ({ page }) => {
    await page.goto("/");

    const appleIcon = page.locator('head link[rel="apple-touch-icon"]');
    await expect(appleIcon).toHaveCount(1);
    await expect(appleIcon).toHaveAttribute("href", /\/apple-touch-icon\.png/);

    const viewportMeta = page.locator('head meta[name="viewport"]');
    await expect(viewportMeta).toHaveAttribute("content", /viewport-fit=cover/);
  });

  test("c) SupportFooter link güvenliği ve koyu/açık tema axe-core erişilebilirliği geçer", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Ayarlar", exact: true }).click();

    const supportBtn = page.getByTestId("support-project-button");
    await expect(supportBtn).toBeVisible();
    await supportBtn.click();

    const details = page.getByTestId("support-project-details");
    await expect(details).toBeVisible();

    const donationLink = details.getByTestId("support-donation-link");
    if ((await donationLink.count()) > 0) {
      const href = await donationLink.getAttribute("href");
      expect(href).toMatch(/^https:\/\//);
      await expect(donationLink).toHaveAttribute("rel", /noopener/);
      await expect(donationLink).toHaveAttribute("target", "_blank");
      const box = await donationLink.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(47.5);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(47.5);
    } else {
      await expect(details.getByTestId("support-donation-unavailable")).toContainText(
        "Gönüllü destek bağlantısı yakında aktif olacak",
      );
    }

    for (const { name: themeName, attr } of [
      { name: "Koyu tema", attr: "dark" },
      { name: "Sıcak açık tema", attr: "light" },
    ] as const) {
      await page.getByRole("radio", { name: themeName }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", attr);
      await expect
        .poll(() =>
          supportBtn.evaluate((el) => el.getAnimations().filter((a) => a.playState === "running").length),
        )
        .toBe(0);
      const results = await new AxeBuilder({ page })
        .include('[data-testid="support-project-card"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      const severe = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(severe).toHaveLength(0);
    }
  });
});
