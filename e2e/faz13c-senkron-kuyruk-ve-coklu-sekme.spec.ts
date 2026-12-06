import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const THEME_RADIOS = [
  { name: "Koyu tema", theme: "dark" },
  { name: "Sıcak açık tema", theme: "light" },
] as const;

async function selectTheme(page: Page, name: (typeof THEME_RADIOS)[number]["name"]) {
  await page.getByRole("radio", { name }).click();
  const match = THEME_RADIOS.find((item) => item.name === name);
  await expect(page.locator("html")).toHaveAttribute("data-theme", match?.theme ?? "dark");
}

test.describe("Faz 13C — Bulut Senkron Rozeti, Çevrimdışı Kuyruk, 409 ve Çoklu Sekme", () => {
  test("1) Üst çubukta header-vault-sync-badge görünür (48x48px) ve tıklanınca kasa panelini açar", async ({
    page,
  }) => {
    await page.goto("/");
    const badge = page.getByTestId("header-vault-sync-badge");
    await expect(badge).toBeVisible();
    await expect(badge).toContainText("Yalnızca Cihazda");

    const box = await badge.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(47.5);
    expect(box!.height).toBeGreaterThanOrEqual(47.5);

    await badge.click();
    await expect(page.getByTestId("privacy-backup-sheet")).toBeVisible();
  });

  test("2 & 3) Çevrimdışı kuyruk düz metin sızdırmaz; bağlantı gelince otomatik gönderilip Bulut Güncel · v1 olur", async ({
    page,
  }) => {
    let failVaultPost = true;
    let postCount = 0;

    await page.route("**/api/vault**", async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        if (failVaultPost) {
          await route.abort("failed");
          return;
        }
        postCount += 1;
        const body = req.postDataJSON() as { deviceId?: string };
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            stored: true,
            deviceId: body.deviceId,
            vaultVersion: 1,
            zeroKnowledgeVerified: true,
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await page.getByTestId("header-vault-sync-badge").click();
    await expect(page.getByTestId("privacy-backup-sheet")).toBeVisible();

    await page.getByTestId("vault-generate-code-btn").click();
    const generatedCode = await page.getByTestId("vault-recovery-code-input").inputValue();
    await page.getByTestId("vault-sync-btn").click();

    await expect(page.getByTestId("vault-offline-queue-banner")).toBeVisible();
    await expect(page.getByTestId("header-vault-sync-badge")).toContainText("Kuyrukta");

    const rawOutbox = await page.evaluate(() =>
      window.localStorage.getItem("kendi_rotan_vault_outbox_v1"),
    );
    expect(rawOutbox).toBeTruthy();
    expect(rawOutbox!).not.toContain("THYAO.IS");
    expect(rawOutbox!).not.toContain(generatedCode);

    // Bağlantı geri açılınca online olayıyla kuyruk otomatik boşalır
    failVaultPost = false;
    await page.evaluate(() => {
      window.dispatchEvent(new Event("online"));
    });

    await expect(page.getByTestId("header-vault-sync-badge")).toContainText("Bulut Güncel · v1");
    await expect(page.getByTestId("vault-offline-queue-banner")).toBeHidden();
    expect(postCount).toBeGreaterThanOrEqual(1);
  });

  test("4 & 6) Mocked HTTP 409 Conflict tekil banner ve rozet gösterir; iki temada axe-core 0 ihlal", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.route("**/api/vault**", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: "VAULT_VERSION_CONFLICT",
            currentVersion: 4,
            expectedVersion: 0,
            message: "Sunucuda v4 kasa bulundu.",
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await page.getByTestId("header-vault-sync-badge").click();
    await page.getByTestId("vault-generate-code-btn").click();
    await page.getByTestId("vault-sync-btn").click();

    const conflictBanner = page.getByTestId("vault-conflict-banner");
    await expect(conflictBanner).toHaveCount(1);
    await expect(conflictBanner).toBeVisible();
    await expect(conflictBanner).toContainText("Diğer Cihazınızda Daha Güncel Veri Var");
    await expect(page.getByTestId("header-vault-sync-badge")).toContainText("Eşitleme Onayı Gerekli");

    for (const theme of THEME_RADIOS) {
      await selectTheme(page, theme.name);
      await page.waitForTimeout(150);
      const results = await new AxeBuilder({ page })
        .include('[data-testid="header-vault-sync-badge"]')
        .include('[data-testid="vault-conflict-banner"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      const severe = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(
        severe,
        `${theme.theme} rozet/409 banner axe-core ihlali: ${JSON.stringify(severe.map((s) => s.id))}`,
      ).toHaveLength(0);
    }
  });

  test("5) İki sekme arasında sayfa yenilemeden canlı nakit akışı senkronu çalışır", async ({
    context,
  }) => {
    const page1 = await context.newPage();
    const page2 = await context.newPage();

    await page1.goto("/");
    await page2.goto("/");
    await expect(page1.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();
    await expect(page2.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    await page2.getByRole("button", { name: "FIRE & Bütçe", exact: true }).click();
    await expect(page2.getByTestId("manual-cashflow-list-section")).toBeVisible();

    await page1.getByTestId("overview-add-cashflow-btn").click();
    await expect(page1.getByTestId("cashflow-add-sheet")).toBeVisible();
    await page1.getByTestId("cashflow-note-input").fill("Faz13C Çoklu Sekme Testi");
    await page1.getByTestId("cashflow-submit-btn").click();
    await expect(page1.getByTestId("cashflow-add-sheet")).toBeHidden();

    // 2. sekmede sayfa yenilemeden anında yansımalı
    await expect(page2.getByTestId("manual-cashflow-list-section")).toContainText(
      "Faz13C Çoklu Sekme Testi",
    );

    await page1.close();
    await page2.close();
  });
});
