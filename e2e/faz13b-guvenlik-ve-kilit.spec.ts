import { expect, test } from "@playwright/test";

test.describe("Faz 13B — CSP/HSTS Güvenlik Başlıkları ve Çalışma Anı 0 CSP İhlali", () => {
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
    // src/middleware.ts:45, commit 2452a94 ("allow Google OAuth popup COOP")
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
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
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

    // Özet sekmesinden hızlı işlem çekmecesini aç ve kapat
    const tradeBtn = page.getByTestId("overview-add-asset-btn");
    await expect(tradeBtn).toBeVisible();
    await tradeBtn.click();
    await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();

    // Tüm güncel ana sekmeleri gez ve Ayarlar içindeki yedekleme akordeonunu aç
    const nav = page.getByRole("navigation", { name: "Ana menü" });
    for (const tabLabel of ["Varlıklarım", "Bütçe & Hedef", "Ayarlar", "Özet"] as const) {
      const btn = nav.getByRole("button", { name: tabLabel, exact: true });
      await btn.click();
      await expect(btn).toHaveAttribute("data-active", "true");
      if (tabLabel === "Ayarlar") {
        const backupGroup = page.getByTestId("tools-group-backup");
        await expect(backupGroup).toBeVisible();
        if (!(await backupGroup.evaluate((el) => (el as HTMLDetailsElement).open))) {
          await backupGroup.locator("> summary").click();
        }
        await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();
      }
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
});
