import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAB_LABELS = ["Özet", "Varlıklarım", "Bütçe & Hedef", "Ayarlar"] as const;
const THEME_RADIOS = [
  { name: "Koyu tema", theme: "dark" },
  { name: "Sıcak açık tema", theme: "light" },
] as const;

async function selectTheme(page: Page, name: (typeof THEME_RADIOS)[number]["name"]) {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const radio = page.getByRole("radio", { name });
  await radio.click();
  const match = THEME_RADIOS.find((item) => item.name === name);
  await expect(page.locator("html")).toHaveAttribute("data-theme", match?.theme ?? "dark");
}

test.describe("Faz 8 — WCAG AA Kontrast Karantinası (A11Y-KONTRAST)", () => {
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

      await page.getByRole("button", { name: "Özet", exact: true }).click();
      await page.getByTestId("overview-add-asset-btn").click();
      await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
      await assertOpenSheetA11y(`${theme.theme} / TradeEntrySheet`);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Bütçe & Hedef", exact: true }).click();
      await page.getByTestId("budget-add-cashflow-btn").click();
      await expect(page.getByTestId("cashflow-add-sheet")).toBeVisible();
      await assertOpenSheetA11y(`${theme.theme} / CashflowAddSheet`);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
      await page.locator('[data-testid^="category-group-toggle-"]').first().click();
      const firstDetail = page.locator('[data-testid^="holding-detail-trigger-"]').first();
      await expect(firstDetail).toBeVisible();
      await firstDetail.click();
      await expect(page.getByTestId("holding-detail-sheet")).toBeVisible();
      await assertOpenSheetA11y(`${theme.theme} / HoldingDetailSheet`);
      await page.keyboard.press("Escape");
    }
  });
});
