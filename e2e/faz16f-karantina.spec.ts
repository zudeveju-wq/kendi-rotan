import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  addSearchedAsset,
  assertCleanPage,
  bootApp,
  expectNoHorizontalOverflow,
  installSimulationMocks,
  openTab,
  watchPage,
} from "./full-app-simulation.support";

const THEMES = [
  { name: "Koyu tema", attr: "dark" },
  { name: "Sıcak açık tema", attr: "light" },
] as const;

async function selectTheme(page: Page, name: (typeof THEMES)[number]["name"], attr: string) {
  await openTab(page, "Ayarlar");
  await page.getByRole("radio", { name }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", attr);
}

async function assertTouchTargets(page: Page, selectors: string[], contextLabel: string) {
  const violations = await page.evaluate((sels) => {
    const out: Array<{ selector: string; width: number; height: number }> = [];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.width < 47.5 || rect.height < 47.5) {
        out.push({ selector: sel, width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    }
    return out;
  }, selectors);
  expect(violations, `${contextLabel} 48px dokunma hedefi ihlali: ${JSON.stringify(violations)}`).toHaveLength(0);
}

async function runAxeCheck(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const severe = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  const specific = results.violations.filter((v) =>
    /color-contrast|button-name|label|aria-|focus|nested-interactive|target-size/.test(v.id),
  );
  expect(severe, `${label} WCAG AA kritik/ciddi: ${JSON.stringify(severe.map((s) => s.id))}`).toHaveLength(0);
  expect(specific, `${label} kontrast/etiket: ${JSON.stringify(specific.map((s) => s.id))}`).toHaveLength(0);
}

test.beforeEach(async ({ page }, info) => {
  test.setTimeout(120_000);
  watchPage(page, info);
  await installSimulationMocks(page);
});

test.afterEach(async ({}, info) => {
  assertCleanPage(info);
});

test("1b) Faz 16E Neon kasa otomatik eşitleme ve BES v1 paneli a11y/48px karantinası", async ({
  page,
}) => {
  await bootApp(page);
  await addSearchedAsset(page, "BTC", "2", "100");

  for (const theme of THEMES) {
    await selectTheme(page, theme.name, theme.attr);

    await openTab(page, "TR & Gizlilik");
    await page.waitForTimeout(200);
    await expectNoHorizontalOverflow(page);
    await assertTouchTargets(
      page,
      ['label[for="vault-autosync-checkbox"]'],
      `${theme.attr}/TR-Kasa`,
    );
    await page.getByRole("button", { name: "BES %20", exact: true }).click();
    await page.waitForTimeout(200);
    await expectNoHorizontalOverflow(page);
    await assertTouchTargets(
      page,
      [
        '[data-testid="bes-fund-symbol-0"]',
        '[data-testid="bes-fund-weight-0"]',
        '[data-testid="bes-fund-price-0"]',
        '[data-testid="bes-fund-remove-0"]',
        '[data-testid="bes-add-fund"]',
        '[data-testid="bes-action-contribution"]',
        '[data-testid="bes-action-rebalance"]',
        '[data-testid="bes-contribution-amount"]',
        '[data-testid="bes-apply-contribution"]',
      ],
      `${theme.attr}/BES`,
    );
    await runAxeCheck(page, `${theme.attr}/TR-BES`);
  }
});

test("2b) Faz 16E kategori akordeonu açılınca allocation-donut-center category moduna geçer (DONUT-FOCUS)", async ({
  page,
}) => {
  await bootApp(page);
  await addSearchedAsset(page, "BTC", "2", "100");
  await addSearchedAsset(page, "GARAN", "10", "50");

  await openTab(page, "Varlıklarım");
  await expect(page.getByTestId("allocation-donut-chart")).toBeVisible();

  const cryptoToggle = page.getByTestId("category-group-toggle-CRYPTO");
  await expect(cryptoToggle).toHaveAttribute("aria-expanded", "false");
  await cryptoToggle.click();
  await expect(cryptoToggle).toHaveAttribute("aria-expanded", "true");

  await expect(page.getByTestId("allocation-donut-center")).toHaveAttribute("data-center-mode", "category");
  await expect(page.getByTestId("allocation-donut-center")).toContainText("Kripto");
});
