import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Faz 13B — CSP/HSTS Güvenlik Başlıkları ve E2EE Otomatik Kasa Kilidi", () => {
  test("a) GET / yanıtı zorunlu CSP, HSTS, X-Frame-Options ve COOP başlıklarını döner", async ({
    request,
  }) => {
    const res = await request.get("/");
    expect(res.status()).toBe(200);

    const headers = res.headers();
    const csp = headers["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("nonce-");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("wss://stream.binance.com:9443");
    expect(csp).not.toContain("upgrade-insecure-requests");

    expect(headers["strict-transport-security"]).toContain("max-age=63072000");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
  });

  test("b) Tüm sekmeler, grafikler ve sheet çekmeceleri 0 CSP ihlali ile çalışır", async ({
    page,
  }) => {
    const cspConsoleErrors: string[] = [];

    await page.addInitScript(() => {
      const violations: Array<{ directive: string; blockedURI: string }> = [];
      (window as Window & { __cspViolations?: typeof violations }).__cspViolations = violations;
      document.addEventListener("securitypolicyviolation", (event) => {
        violations.push({
          directive: event.violatedDirective,
          blockedURI: event.blockedURI,
        });
      });
    });

    page.on("console", (msg) => {
      const text = msg.text();
      if (/content security policy|csp|refused to execute|refused to load/i.test(text)) {
        cspConsoleErrors.push(text);
      }
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    // Özet sekmesinden hızlı işlem çekmecesini aç ve kapat
    const tradeBtn = page.getByRole("button", { name: /İşlem Ekle|Al \/ Sat/i }).first();
    if ((await tradeBtn.count()) > 0 && (await tradeBtn.isVisible())) {
      await tradeBtn.click();
      await page.waitForTimeout(250);
      await page.keyboard.press("Escape");
    }

    // Tüm ana sekmeleri gez
    for (const tabLabel of ["Portföy", "FIRE & Bütçe", "TR & Gizlilik", "Özet"]) {
      await page.getByRole("navigation", { name: "Ana menü" }).getByRole("button", { name: tabLabel }).click();
      await page.waitForTimeout(300);
    }

    const violations = await page.evaluate(() => {
      return (
        (window as Window & { __cspViolations?: Array<{ directive: string; blockedURI: string }> })
          .__cspViolations ?? []
      );
    });

    expect(violations).toEqual([]);
    expect(cspConsoleErrors).toEqual([]);
  });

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
