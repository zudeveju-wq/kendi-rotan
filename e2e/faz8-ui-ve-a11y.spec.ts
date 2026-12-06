import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAB_LABELS = ["Özet", "Portföy", "FIRE & Bütçe", "TR & Gizlilik"] as const;
const THEME_RADIOS = [
  { name: "Koyu tema", theme: "dark", canvas: "#0A0D10", meta: "#000000" },
  { name: "Sıcak açık tema", theme: "light", canvas: "#FFFFFF", meta: "#F7F9FB" },
] as const;

async function selectTheme(page: Page, name: (typeof THEME_RADIOS)[number]["name"]) {
  const radio = page.getByRole("radio", { name });
  await radio.click();
  const match = THEME_RADIOS.find((item) => item.name === name);
  await expect(page.locator("html")).toHaveAttribute("data-theme", match?.theme ?? "dark");
}

test.describe("Faz 8 — Mobil & Masaüstü E2E, E2EE Kasa ve a11y Kapısı", () => {
  test("a) Tüm sekmelerde yatay taşma (scrollWidth <= innerWidth) yoktur", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    for (const theme of THEME_RADIOS) {
      await selectTheme(page, theme.name);
    for (const tabLabel of TAB_LABELS) {
      await page.getByRole("button", { name: tabLabel, exact: true }).click();
      await page.waitForTimeout(150);

      const dims = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        dims.scrollWidth,
        `${tabLabel} sekmesinde yatay taşma tespit edildi (${dims.scrollWidth} > ${dims.innerWidth})`,
      ).toBeLessThanOrEqual(dims.innerWidth);
    }
    }
  });

  test("b) Tüm görünür etkileşimli düğmeler minimum 48x48px dokunma hedefini sağlar", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    for (const theme of THEME_RADIOS) {
      await selectTheme(page, theme.name);
    for (const tabLabel of TAB_LABELS) {
      await page.getByRole("button", { name: tabLabel, exact: true }).click();
      await page.waitForTimeout(100);

      const smallButtons = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("button"));
        const violations: Array<{ text: string; width: number; height: number }> = [];
        for (const btn of buttons) {
          const style = window.getComputedStyle(btn);
          if (style.display === "none" || style.visibility === "hidden") {
            continue;
          }
          const rect = btn.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) {
            continue;
          }
          if (rect.width < 47.5 || rect.height < 47.5) {
            violations.push({
              text: (btn.textContent || btn.getAttribute("aria-label") || "unnamed").trim(),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            });
          }
        }
        return violations;
      });

      expect(
        smallButtons,
        `${theme.theme} / ${tabLabel} sekmesinde 48x48px altında düğme bulundu: ${JSON.stringify(smallButtons)}`,
      ).toHaveLength(0);
    }
    }
  });

  test("c) Gizlilik Modu (****) açıldığında Finansal Röntgen ve TradingView grafik değerleri maskelenir", async ({
    page,
  }) => {
    await page.goto("/");

    for (const theme of THEME_RADIOS) {
      await selectTheme(page, theme.name);
      const xrayCard = page.getByTestId("financial-xray-card");
      await expect(xrayCard).toBeVisible();
      const toggleBtn = page.getByTestId("privacy-toggle-button");
      if ((await toggleBtn.getAttribute("aria-pressed")) === "true") {
        await toggleBtn.click();
      }
      await expect(xrayCard).not.toContainText("****");
      await toggleBtn.click();
      await expect(toggleBtn).toHaveAttribute("aria-pressed", "true");
      await expect(xrayCard).toContainText("****");

      const cryptoToggle = page.getByTestId("crypto-watch-toggle");
      if ((await cryptoToggle.count()) > 0 && (await cryptoToggle.getAttribute("aria-expanded")) === "false") {
        await cryptoToggle.click();
      }

      const chartCards = page.getByTestId("lightweight-chart-card");
      const chartCount = await chartCards.count();
      expect(chartCount).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < chartCount; i += 1) {
        await expect(chartCards.nth(i)).toHaveAttribute("data-privacy-masked", "true");
        await expect(chartCards.nth(i).getByTestId("chart-active-price")).toHaveText("****");
      }
    }
  });

  test("d) axe-core ile WCAG AA kontrast ve erişilebilirlik denetiminde sıfır kritik/ciddi ihlal", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    for (const theme of THEME_RADIOS) {
      await selectTheme(page, theme.name);
    for (const tabLabel of TAB_LABELS) {
      await page.getByRole("button", { name: tabLabel, exact: true }).click();
      await page.waitForTimeout(150);

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();

      const severe = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      const contrastOrLabel = results.violations.filter((v) =>
        /color-contrast|button-name|label|aria-|focus|nested-interactive|target-size/.test(v.id),
      );

      expect(
        severe,
        `${theme.theme} / ${tabLabel} WCAG AA kritik/ciddi ihlal: ${JSON.stringify(
          severe.map((s) => ({ id: s.id, impact: s.impact, nodes: s.nodes.length })),
        )}`,
      ).toHaveLength(0);
      expect(
        contrastOrLabel,
        `${theme.theme} / ${tabLabel} kontrast, odak veya etiket ihlali: ${JSON.stringify(
          contrastOrLabel.map((s) => s.id),
        )}`,
      ).toHaveLength(0);
    }
    }
  });

  test("e) Zero-Knowledge Kasa UI sunucuya düz metin göndermeden şifreler, senkronize eder ve tek anahtarla geri yükler", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    let capturedPostBody: Record<string, unknown> | null = null;
    const storedByDevice = new Map<string, Record<string, unknown>>();

    await page.route("**/api/vault**", async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        capturedPostBody = req.postDataJSON() as Record<string, unknown>;
        const deviceId = String(capturedPostBody.deviceId ?? "");
        const envelope = capturedPostBody.envelope as Record<string, unknown>;
        storedByDevice.set(deviceId, envelope);
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            stored: true,
            deviceId,
            recordType: "full_vault",
            keyVersion: 1,
            vaultVersion: 1,
          }),
        });
        return;
      }

      if (req.method() === "GET") {
        const url = new URL(req.url());
        const deviceId = url.searchParams.get("deviceId") ?? "";
        const storedEnvelope = storedByDevice.get(deviceId);
        if (!storedEnvelope) {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ deviceId, records: [] }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            deviceId,
            records: [
              {
                device_id: deviceId,
                record_type: storedEnvelope.recordType,
                envelope_version: storedEnvelope.v,
                alg: storedEnvelope.alg,
                kdf: storedEnvelope.kdf,
                pq_kem: storedEnvelope.pqKem,
                ciphertext: storedEnvelope.ciphertext,
                auth_tag: storedEnvelope.authTag,
                iv: storedEnvelope.iv,
                salt: storedEnvelope.salt,
                key_version: storedEnvelope.keyVersion,
                vault_version: 1,
                kdf_params_json: JSON.stringify(storedEnvelope.kdfParams),
                pq_kem_meta_json: JSON.stringify(storedEnvelope.pqKemMeta),
              },
            ],
          }),
        });
        return;
      }

      await route.continue();
    });

    await page.goto("/");
    await page.getByRole("button", { name: "TR & Gizlilik", exact: true }).click();
    await expect(page.getByTestId("privacy-backup-sheet")).toBeVisible();
    await page.getByRole("tab", { name: "Kasayı Aç & Geri Yükle" }).click();
    await expect(page.getByTestId("vault-advanced-details")).not.toHaveAttribute("open", "");
    await expect(page.getByTestId("vault-device-id")).toBeHidden();
    await page.getByRole("tab", { name: "Yedekle & Senkronize Et" }).click();

    await page.getByTestId("vault-generate-code-btn").click();
    const generatedCode = await page.getByTestId("vault-recovery-code-input").inputValue();
    expect(generatedCode).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);

    await page.getByTestId("vault-copy-code-btn").click();
    await expect(page.getByTestId("vault-copy-code-btn")).toHaveText("Kopyalandı");

    await page.getByTestId("vault-passphrase-input").fill("KendiRotanTest2026!");
    await page.getByTestId("vault-sync-btn").click();

    await expect(page.getByTestId("vault-status-msg")).toContainText("Zero-Knowledge");
    expect(capturedPostBody).not.toBeNull();

    const serialized = JSON.stringify(capturedPostBody);
    expect(serialized).not.toContain("THYAO.IS");
    expect(serialized).not.toContain("costTry");
    expect(serialized).not.toContain("marketValueTry");
    expect(serialized).not.toContain("KendiRotanTest2026!");
    expect(serialized).not.toContain(generatedCode);

    // Sıfır cihaz simülasyonu: localStorage temizle ve yenile, ardından yalnızca kasa anahtarı + parola ile geri yükle
    await page.evaluate(() => {
      window.localStorage.clear();
      window.sessionStorage.clear();
    });
    await page.reload();
    await page.getByRole("button", { name: "TR & Gizlilik", exact: true }).click();
    await page.getByRole("tab", { name: "Kasayı Aç & Geri Yükle" }).click();

    await page.getByTestId("vault-recovery-code-input").fill(generatedCode.toLowerCase());
    await page.getByTestId("vault-passphrase-input").fill("KendiRotanTest2026!");
    await page.getByTestId("vault-restore-btn").click();
    await expect(page.getByTestId("vault-status-msg")).toContainText("geri yüklendi");

    await page.getByRole("button", { name: "Portföy", exact: true }).click();
    const bistToggle = page.getByTestId("category-group-toggle-BIST");
    if ((await bistToggle.getAttribute("aria-expanded")) === "false") {
      await bistToggle.click();
    }
    await expect(page.locator('[data-symbol="THYAO.IS"]')).toBeVisible();
  });

  test("f) PWA manifest ve Android TWA assetlinks.json uçları geçerli döner", async ({
    request,
  }) => {
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as {
      display?: string;
      start_url?: string;
      lang?: string;
      icons?: Array<{ purpose?: string }>;
    };
    expect(manifestJson.display).toBe("standalone");
    expect(manifestJson.start_url).toBe("/");
    expect(manifestJson.lang).toBe("tr");
    expect(manifestJson.icons?.some((i) => i.purpose === "maskable")).toBe(true);

    const assetLinksRes = await request.get("/.well-known/assetlinks.json");
    expect(assetLinksRes.status()).toBe(200);
    expect(assetLinksRes.headers()["content-type"]).toContain("application/json");
    const assetLinksJson = (await assetLinksRes.json()) as Array<{
      target?: { package_name?: string };
    }>;
    expect(Array.isArray(assetLinksJson)).toBe(true);
    if (assetLinksJson.length > 0) {
      expect(assetLinksJson[0]?.target?.package_name).toBeTruthy();
    }
  });

  test("g) Koyu, sıcak açık ve sistem teması grafiği yenilemeden boyar ve kalır", async ({ page }) => {
    await page.goto("/");
    const canvas = page.getByTestId("lightweight-chart-canvas").first();
    await expect(canvas).toHaveAttribute("data-chart-background", "#0E1217");

    await page.emulateMedia({ colorScheme: "light" });
    await page.getByRole("radio", { name: "Sistem teması" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(canvas).toHaveAttribute("data-chart-background", "#FFFFFF");

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(canvas).toHaveAttribute("data-chart-background", "#0E1217");

    await selectTheme(page, "Sıcak açık tema");
    const themeMeta = page.locator('meta[name="theme-color"]');
    await expect(themeMeta).toHaveCount(1);
    await expect(themeMeta).toHaveAttribute("content", "#F3F6FA");
    await expect(canvas).toHaveAttribute("data-chart-background", "#FFFFFF");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(themeMeta).toHaveCount(1);
    await expect(themeMeta).toHaveAttribute("content", "#F3F6FA");
  });

  test("h) Faz 13A — Responsive navigasyon, Özet'ten tek tıkla Drawer ve Escape kapatma", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
    const navBox = await page.getByRole("navigation", { name: "Ana menü" }).boundingBox();
    expect(navBox).not.toBeNull();
    if (viewport.width >= 768) {
      expect(navBox!.y).toBeLessThan(260);
    } else {
      expect(navBox!.y + navBox!.height).toBeGreaterThanOrEqual(viewport.height - 8);
    }

    const addAssetBtn = page.getByTestId("overview-add-asset-btn");
    await addAssetBtn.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await addAssetBtn.click();
    const tradeSheet = page.getByTestId("trade-entry-sheet");
    await expect(tradeSheet).toBeVisible();
    await expect(tradeSheet).toBeInViewport();
    const scrollAfter = await page.evaluate(() => window.scrollY);
    expect(scrollAfter).toBe(scrollBefore);

    await page.keyboard.press("Escape");
    await expect(tradeSheet).toBeHidden();

    await page.getByTestId("overview-add-cashflow-btn").click();
    const cashflowSheet = page.getByTestId("cashflow-add-sheet");
    await expect(cashflowSheet).toBeVisible();
    await page.getByTestId("cashflow-note-input").fill("Faz13A E2E Kahve");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect(cashflowSheet).toBeHidden();

    await page.getByRole("button", { name: "FIRE & Bütçe", exact: true }).click();
    await expect(page.getByTestId("manual-cashflow-list-section")).toContainText("Faz13A E2E Kahve");
  });

  test("i) Faz 13A — Açık TradeEntrySheet, HoldingDetailSheet ve CashflowAddSheet üzerinde axe-core ve 48x48px kapısı", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    const assertOpenSheetA11y = async (label: string) => {
      await page.waitForTimeout(220);
      const smallButtons = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("button"));
        const violations: Array<{ text: string; width: number; height: number }> = [];
        for (const btn of buttons) {
          const style = window.getComputedStyle(btn);
          if (style.display === "none" || style.visibility === "hidden") {
            continue;
          }
          const rect = btn.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) {
            continue;
          }
          if (rect.width < 47.5 || rect.height < 47.5) {
            violations.push({
              text: (btn.textContent || btn.getAttribute("aria-label") || "unnamed").trim(),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            });
          }
        }
        return violations;
      });
      expect(smallButtons, `${label} 48x48px ihlali: ${JSON.stringify(smallButtons)}`).toHaveLength(0);

      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const severe = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(
        severe,
        `${label} axe-core ihlali: ${JSON.stringify(severe.map((s) => s.id))}`,
      ).toHaveLength(0);
    };

    for (const theme of THEME_RADIOS) {
      await selectTheme(page, theme.name);

      await page.getByTestId("overview-add-asset-btn").click();
      await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
      await assertOpenSheetA11y(`${theme.theme} / TradeEntrySheet`);
      await page.keyboard.press("Escape");

      await page.getByTestId("overview-add-cashflow-btn").click();
      await expect(page.getByTestId("cashflow-add-sheet")).toBeVisible();
      await assertOpenSheetA11y(`${theme.theme} / CashflowAddSheet`);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Portföy", exact: true }).click();
      const firstDetail = page.locator('[data-testid^="holding-detail-trigger-"]').first();
      if ((await firstDetail.count()) > 0) {
        await firstDetail.click();
        await expect(page.getByTestId("holding-detail-sheet")).toBeVisible();
        await assertOpenSheetA11y(`${theme.theme} / HoldingDetailSheet`);
        await page.keyboard.press("Escape");
      }
      await page.getByRole("button", { name: "Özet", exact: true }).click();
    }
  });
});
