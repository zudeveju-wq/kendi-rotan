import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const TAB_LABELS = ["Özet", "Portföy", "FIRE & Bütçe", "TR & Gizlilik"] as const;

test.describe("Faz 8 — Mobil & Masaüstü E2E, E2EE Kasa ve a11y Kapısı", () => {
  test("a) Tüm sekmelerde yatay taşma (scrollWidth <= innerWidth) yoktur", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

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
  });

  test("b) Tüm görünür etkileşimli düğmeler minimum 48x48px dokunma hedefini sağlar", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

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
        `${tabLabel} sekmesinde 48x48px altında düğme bulundu: ${JSON.stringify(smallButtons)}`,
      ).toHaveLength(0);
    }
  });

  test("c) Gizlilik Modu (****) açıldığında Finansal Röntgen ve TradingView grafik değerleri maskelenir", async ({
    page,
  }) => {
    await page.goto("/");

    const xrayCard = page.getByTestId("financial-xray-card");
    await expect(xrayCard).toBeVisible();
    await expect(xrayCard).not.toContainText("****");

    const toggleBtn = page.getByTestId("privacy-toggle-button");
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute("aria-pressed", "true");

    await expect(xrayCard).toContainText("****");

    const chartCards = page.getByTestId("lightweight-chart-card");
    const chartCount = await chartCards.count();
    expect(chartCount).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < chartCount; i += 1) {
      await expect(chartCards.nth(i)).toHaveAttribute("data-privacy-masked", "true");
      await expect(chartCards.nth(i).getByTestId("chart-active-price")).toHaveText("****");
    }
  });

  test("d) axe-core ile WCAG AA kontrast ve erişilebilirlik denetiminde sıfır kritik/ciddi ihlal", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    for (const tabLabel of TAB_LABELS) {
      await page.getByRole("button", { name: tabLabel, exact: true }).click();
      await page.waitForTimeout(150);

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();

      const severe = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );

      expect(
        severe,
        `${tabLabel} sekmesinde WCAG AA kritik/ciddi ihlal: ${JSON.stringify(
          severe.map((s) => ({ id: s.id, impact: s.impact, nodes: s.nodes.length })),
        )}`,
      ).toHaveLength(0);
    }
  });

  test("e) Zero-Knowledge Kasa UI sunucuya düz metin göndermeden şifreler, senkronize eder ve geri yükler", async ({
    page,
  }) => {
    let capturedPostBody: Record<string, unknown> | null = null;
    let storedEnvelope: Record<string, unknown> | null = null;

    await page.route("**/api/vault**", async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        capturedPostBody = req.postDataJSON() as Record<string, unknown>;
        storedEnvelope = capturedPostBody.envelope as Record<string, unknown>;
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            stored: true,
            deviceId: capturedPostBody.deviceId,
            recordType: "full_vault",
            keyVersion: 1,
          }),
        });
        return;
      }

      if (req.method() === "GET" && storedEnvelope) {
        const url = new URL(req.url());
        const deviceId = url.searchParams.get("deviceId") ?? "";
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

    await page.getByTestId("vault-generate-code-btn").click();
    const generatedCode = await page.getByTestId("vault-recovery-code-input").inputValue();
    expect(generatedCode).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);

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

    await page.getByTestId("clear-all-btn").click();
    await page.getByTestId("confirm-clear-btn").click();

    await page.getByTestId("vault-restore-btn").click();
    await expect(page.getByTestId("vault-status-msg")).toContainText("geri yüklendi");

    await page.getByRole("button", { name: "Portföy", exact: true }).click();
    await expect(page.getByText("THYAO.IS")).toBeVisible();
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
    const assetLinksJson = (await assetLinksRes.json()) as Array<{
      target?: { package_name?: string };
    }>;
    expect(assetLinksJson[0]?.target?.package_name).toBe("com.kendirotan.app");
  });
});
