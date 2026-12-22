import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seedSamplePortfolio } from "./seedPortfolio.support";

const THEME_RADIOS = [
  { name: "Koyu tema", theme: "dark" },
  { name: "Sıcak açık tema", theme: "light" },
] as const;

const VIEWPORTS = [
  { name: "mobil", width: 390, height: 844 },
  { name: "masaustu", width: 1440, height: 900 },
] as const;

async function selectTheme(page: Page, name: (typeof THEME_RADIOS)[number]["name"]) {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const radio = page.getByRole("radio", { name });
  await radio.click();
  const match = THEME_RADIOS.find((item) => item.name === name);
  await expect(page.locator("html")).toHaveAttribute("data-theme", match?.theme ?? "dark");
  await page.getByRole("button", { name: "Özet", exact: true }).click();
  await expect(page.getByTestId("financial-xray-card")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length),
    )
    .toBe(0);
}

test.describe("Faz 13E — Donut Portföy Grafiği, Tam Gizlilik Modu ve A11y", () => {
  test.beforeEach(async ({ page }) => {
    await seedSamplePortfolio(page);
  });

  test("1) Varlıklarım sekmesinde tek dağılım halkası kalır; ikinci pasta kartı yoktur", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Varlıklarım", exact: true }).first().click();

    const allocationCard = page.getByTestId("asset-allocation-card");
    await expect(allocationCard).toBeVisible();
    await expect(page.getByTestId("allocation-donut-chart")).toHaveCount(1);
    await expect(page.getByTestId("stacked-allocation-card")).toHaveCount(0);
    await expect(page.getByTestId("allocation-view-bar")).toHaveCount(0);
  });

  test("2) Gizlilik Modu (****) Özet, Portföy ve FIRE & Bütçe sekmelerinde adet, yıllık harcama ve grafikleri maskeler", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

    const toggleBtn = page.getByTestId("privacy-toggle-button");
    if ((await toggleBtn.getAttribute("aria-pressed")) !== "true") {
      await toggleBtn.click();
    }
    await expect(toggleBtn).toHaveAttribute("aria-pressed", "true");

    // Varlıklarım Performans bölümü: Donut merkezi ve dağılım kartı maskeli
    await page.getByRole("button", { name: "Varlıklarım", exact: true }).first().click();
    const perfSection = page.getByTestId("portfolio-performance-section");
    await expect(perfSection.getByTestId("allocation-donut-center")).toContainText("****");
    await expect(perfSection.getByTestId("asset-allocation-card")).toHaveAttribute(
      "data-privacy-masked",
      "true",
    );

    // Varlıklarım sekmesi: kapalı başlayan akordeonu aç ve varlık adetlerinin **** ile maskelendiğini doğrula
    await expect(page.getByRole("heading", { name: /Portföy Varlıkları/ })).toBeVisible();
    const firstToggle = page.locator('[data-testid^="category-group-toggle-"]').first();
    if ((await firstToggle.getAttribute("aria-expanded")) === "false") {
      await firstToggle.click();
    }
    await expect(page.locator('[data-testid^="holding-row-"]').first()).toContainText("**** adet");

    // Bütçe & Hedef sekmesi: nakit akışı grafiği düzleştirilmiş ve Hedef çekmecesinde yıllık harcama inputu gizli
    await page.getByRole("button", { name: "Bütçe & Hedef", exact: true }).click();
    await expect(page.getByTestId("cashflow-bar-chart-card")).toHaveAttribute(
      "data-privacy-masked",
      "true",
    );
    await page.getByTestId("goal-subtab-btn").click();
    await page.getByTestId("goal-settings-edit-btn").click();
    const expenseInput = page.getByTestId("fire-annual-expense-input");
    await expect(expenseInput).toHaveValue("");
    await expect(expenseInput).toHaveAttribute("placeholder", "****");
  });

  test("3) Mobil & masaüstü, koyu & sıcak açık temada axe-core (wcag2a/aa) 0 ihlal ve 48x48px dokunma hedefi", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

      for (const theme of THEME_RADIOS) {
        await selectTheme(page, theme.name);

        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        const seriousOrCritical = axeResults.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );
        expect(
          seriousOrCritical,
          `${vp.name} / ${theme.theme} axe ihlalleri: ${JSON.stringify(seriousOrCritical)}`,
        ).toHaveLength(0);

        const smallButtons = await page.evaluate(() => {
          const violations: Array<{ text: string; width: number; height: number }> = [];
          for (const btn of Array.from(document.querySelectorAll("button"))) {
            const style = window.getComputedStyle(btn);
            if (style.display === "none" || style.visibility === "hidden") continue;
            const rect = btn.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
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
          `${vp.name} / ${theme.theme} 48x48px altı düğmeler: ${JSON.stringify(smallButtons)}`,
        ).toHaveLength(0);
      }
    }
  });
});
