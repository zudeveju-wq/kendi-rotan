import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Faz 13B — E2EE Otomatik ve Manuel Kasa Kilidi (Karantina)", () => {
  test("c) Manuel kasa kilidi anahtarı temizler, gizlilik modunu açar ve koyu/açık tema erişilebilirliği geçer", async ({
    page,
  }) => {
    await page.goto("/");

    await page
      .getByRole("navigation", { name: "Ana menü" })
      .getByRole("button", { name: "TR & Gizlilik" })
      .click();

    await expect(page.getByTestId("privacy-backup-sheet")).toBeVisible();

    // Kasa anahtarı üret ve sessionStorage'a yazıldığını doğrula
    await page.getByTestId("vault-generate-code-btn").click();
    const keyInput = page.getByTestId("vault-recovery-code-input");
    const generatedValue = await keyInput.inputValue();
    expect(generatedValue.length).toBeGreaterThanOrEqual(19);

    const sessionBefore = await page.evaluate(() =>
      window.sessionStorage.getItem("kendi_rotan_session_vault_key"),
    );
    expect(sessionBefore).toBe(generatedValue);

    // Otomatik kilit tercihini değiştir ve doğrulama yap
    const autoLockSelect = page.getByTestId("vault-autolock-select");
    await autoLockSelect.selectOption("5");
    const savedPref = await page.evaluate(() =>
      window.localStorage.getItem("kendi_rotan_vault_autolock_min"),
    );
    expect(savedPref).toBe("5");

    // Kasayı Şimdi Kilitle
    await page.getByTestId("vault-lock-now-btn").click();

    const sessionAfter = await page.evaluate(() =>
      window.sessionStorage.getItem("kendi_rotan_session_vault_key"),
    );
    expect(sessionAfter).toBeNull();
    await expect(keyInput).toHaveValue("");
    await expect(page.getByTestId("privacy-toggle-button")).toHaveAttribute("aria-pressed", "true");

    const lockBanner = page.getByTestId("vault-autolock-banner");
    await expect(lockBanner).toBeVisible();
    await expect(lockBanner).toContainText(
      "Güvenlik için kasa oturumu kilitlendi ve tutarlar gizlendi.",
    );

    const dismissBtn = page.getByTestId("vault-autolock-banner-dismiss");
    const dismissBox = await dismissBtn.boundingBox();
    expect(dismissBox?.width ?? 0).toBeGreaterThanOrEqual(47.5);
    expect(dismissBox?.height ?? 0).toBeGreaterThanOrEqual(47.5);

    // Koyu ve Sıcak Açık temada WCAG AA axe-core taraması
    for (const themeName of ["Koyu tema", "Sıcak açık tema"] as const) {
      await page.getByRole("radio", { name: themeName }).click();
      await page.waitForTimeout(200);
      const results = await new AxeBuilder({ page })
        .include('[data-testid="vault-autolock-banner"]')
        .include('[data-testid="vault-autolock-section"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      const severe = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(severe).toEqual([]);
    }

    // Banner tek dokunuşla kapatılabilir
    await dismissBtn.click();
    await expect(lockBanner).toHaveCount(0);
  });
});
