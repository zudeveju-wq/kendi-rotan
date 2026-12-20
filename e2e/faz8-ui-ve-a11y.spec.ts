import { expect, test, type Page } from "@playwright/test";

const TAB_LABELS = ["Özet", "Varlıklarım", "Bütçe & Hedef", "Ayarlar"] as const;
const THEME_RADIOS = [
  { name: "Koyu tema", theme: "dark", canvas: "#0A0D10", meta: "#000000" },
  { name: "Sıcak açık tema", theme: "light", canvas: "#FFFFFF", meta: "#F7F9FB" },
] as const;

async function selectTheme(page: Page, name: (typeof THEME_RADIOS)[number]["name"]) {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const radio = page.getByRole("radio", { name });
  await radio.click();
  const match = THEME_RADIOS.find((item) => item.name === name);
  await expect(page.locator("html")).toHaveAttribute("data-theme", match?.theme ?? "dark");
}

test.describe("Faz 8 — Mobil & Masaüstü E2E, E2EE Kasa ve a11y Kapısı", () => {
  test("a) Tüm sekmelerde yatay taşma (scrollWidth <= innerWidth) yoktur", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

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
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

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
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

    for (const theme of THEME_RADIOS) {
      await selectTheme(page, theme.name);
      await page.getByRole("button", { name: "Özet", exact: true }).click();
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

      await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
      // PortfolioPerformanceSection.tsx:129 tek grafik; PortfolioWatchlistChart 64d8854 ile çıkarıldı
      const chartCards = page.getByTestId("lightweight-chart-card");
      await expect(chartCards).toHaveCount(1);
      await expect(chartCards.first()).toHaveAttribute("data-privacy-masked", "true");
      await expect(chartCards.first().getByTestId("chart-active-price")).toHaveText("****");
    }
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
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
    const canvas = page.getByTestId("lightweight-chart-canvas").first();
    await expect(canvas).toHaveAttribute("data-chart-background", "#0E1217");

    await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
    await page.emulateMedia({ colorScheme: "light" });
    await page.getByRole("radio", { name: "Sistem teması" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
    await expect(canvas).toHaveAttribute("data-chart-background", "#FFFFFF");

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(canvas).toHaveAttribute("data-chart-background", "#0E1217");

    await selectTheme(page, "Sıcak açık tema");
    const themeMeta = page.locator('meta[name="theme-color"]');
    await expect(themeMeta).toHaveCount(1);
    await expect(themeMeta).toHaveAttribute("content", "#F3F6FA");
    await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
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
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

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

    await page.getByRole("button", { name: "Bütçe & Hedef", exact: true }).click();
    await page.getByTestId("budget-add-cashflow-btn").click();
    const cashflowSheet = page.getByTestId("cashflow-add-sheet");
    await expect(cashflowSheet).toBeVisible();
    await page.getByTestId("cashflow-amount-input").fill("150");
    await page.getByTestId("cashflow-note-input").fill("Faz13A E2E Kahve");
    await page.getByTestId("cashflow-submit-btn").click();
    const demoConfirm = page.getByTestId("demo-start-confirm-dialog");
    if (await demoConfirm.isVisible().catch(() => false)) {
      await page.getByTestId("demo-confirm-clean-start").click();
      await expect(demoConfirm).toBeHidden();
    }
    await expect(cashflowSheet).toBeHidden();
    await expect(page.getByTestId("manual-cashflow-list-section")).toContainText("Faz13A E2E Kahve");
  });
});
