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

async function assertKeyboardFocusVisible(page: Page, testId: string) {
  const locator = page.getByTestId(testId);
  await locator.scrollIntoViewIfNeeded();
  await page.keyboard.press("Tab");
  await locator.focus();
  const focusStyle = await locator.evaluate((el) => {
    const cs = window.getComputedStyle(el);
    return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
  });
  expect(focusStyle.outlineStyle, `${testId} focus-visible outline yok`).not.toBe("none");
  expect(focusStyle.outlineWidth, `${testId} focus-visible outline 0px`).not.toBe("0px");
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

test("1) Faz 16B-16E a11y, 48px dokunma hedefi, focus-visible, kontrast ve yatay taşma denetimi", async ({ page }) => {
  await bootApp(page);
  await addSearchedAsset(page, "BTC", "2", "100");

  for (const theme of THEMES) {
    await selectTheme(page, theme.name, theme.attr);

    await openTab(page, "Portföy");
    await page.waitForTimeout(200);
    await expectNoHorizontalOverflow(page);
    await assertTouchTargets(
      page,
      [
        '[data-testid="portfolio-view-value"]',
        '[data-testid="portfolio-view-pnl"]',
        '[data-testid="category-group-toggle-CRYPTO"]',
        '[data-testid^="holding-detail-trigger-"]',
      ],
      `${theme.attr}/Portföy`,
    );
    await assertKeyboardFocusVisible(page, "portfolio-view-pnl");
    await runAxeCheck(page, `${theme.attr}/Portföy`);

    await openTab(page, "FIRE & Bütçe");
    await page.waitForTimeout(200);
    await expectNoHorizontalOverflow(page);
    await assertTouchTargets(
      page,
      [
        '[data-testid="fire-whatif-reset"]',
        '[data-testid="fire-extra-savings-slider"]',
        '[data-testid="fire-return-slider"]',
      ],
      `${theme.attr}/FIRE`,
    );
    await assertKeyboardFocusVisible(page, "fire-whatif-reset");
    await runAxeCheck(page, `${theme.attr}/FIRE`);

    await openTab(page, "TR & Gizlilik");
    await page.waitForTimeout(200);
    await expectNoHorizontalOverflow(page);
    await assertTouchTargets(
      page,
      ['label[for="vault-autosync-checkbox"]'],
      `${theme.attr}/TR-Kasa`,
    );
    await page.getByRole("button", { name: "BES %30", exact: true }).click();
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

test("2) Faz 16A-16E uçtan uca akışlar ve Gizlilik Modu (****) doğrulaması", async ({ page }) => {
  await bootApp(page);
  await addSearchedAsset(page, "BTC", "2", "100");
  await addSearchedAsset(page, "GARAN", "10", "50");

  // Portföy Değer <-> Kâr/Zarar geçişi + akordeon açılınca Donut güncellenmesi
  await openTab(page, "Portföy");
  await expect(page.getByTestId("allocation-donut-chart")).toBeVisible();

  await page.getByTestId("portfolio-view-pnl").click();
  await expect(page.getByTestId("category-group-CRYPTO")).toHaveAttribute("data-view-mode", "pnl");
  await expect(page.getByTestId("category-group-CRYPTO")).toContainText("Maliyet");
  await page.getByTestId("portfolio-view-value").click();
  await expect(page.getByTestId("category-group-CRYPTO")).toHaveAttribute("data-view-mode", "value");

  const cryptoToggle = page.getByTestId("category-group-toggle-CRYPTO");
  await cryptoToggle.click();
  await expect(cryptoToggle).toHaveAttribute("aria-expanded", "false");
  await cryptoToggle.click();
  await expect(cryptoToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("allocation-donut-center")).toHaveAttribute("data-center-mode", "category");
  await expect(page.getByTestId("allocation-donut-center")).toContainText("Kripto");

  // FIRE kilometre taşları + kaydırıcı simülasyonu + Sıfırla
  await openTab(page, "FIRE & Bütçe");
  await expect(page.getByTestId("fire-milestones-card")).toBeVisible();
  for (const pct of [25, 50, 75, 100]) {
    await expect(page.getByTestId(`fire-milestone-${pct}`)).toBeVisible();
  }
  const extraBefore = await page.getByTestId("fire-extra-savings-value").innerText();
  await page.getByTestId("fire-extra-savings-slider").fill("5");
  await page.getByTestId("fire-return-slider").fill("10");
  await expect(page.getByTestId("fire-extra-savings-value")).not.toHaveText(extraBefore);
  await page.getByTestId("fire-whatif-reset").click();
  await expect(page.getByTestId("fire-extra-savings-value")).toHaveText(extraBefore);

  // BES %100 sepet dağıtımı ve Portföye İşle akışı
  await openTab(page, "TR & Gizlilik");
  await page.getByRole("button", { name: "BES %30", exact: true }).click();
  await page.getByTestId("bes-fund-symbol-0").fill("AH5");
  await page.getByTestId("bes-fund-weight-0").fill("60");
  await page.getByTestId("bes-fund-price-0").fill("2.5");
  await page.getByTestId("bes-add-fund").click();
  await page.getByTestId("bes-fund-symbol-1").fill("AEY");
  await page.getByTestId("bes-fund-weight-1").fill("40");
  await page.getByTestId("bes-fund-price-1").fill("4.0");

  await expect(page.getByTestId("bes-weight-total")).toHaveAttribute("data-balanced", "true");
  await expect(page.getByTestId("bes-weight-total")).toContainText("%100");
  await page.getByTestId("bes-contribution-amount").fill("10000");
  await page.getByTestId("bes-state-price").fill("1.5");
  await expect(page.getByTestId("bes-preview")).toBeVisible();
  await expect(page.getByTestId("bes-apply-contribution")).toBeEnabled();
  await page.getByTestId("bes-apply-contribution").click();
  await expect(page.getByTestId("bes-apply-status")).toContainText("Aylık katkı portföye işlendi.");

  // Gizlilik Modu (****) tüm yeni kartlarda TL tutarlarını maskeler
  await page.getByTestId("privacy-toggle-button").click();
  await expect(page.getByTestId("privacy-toggle-button")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("bes-preview")).toContainText("****");

  await openTab(page, "FIRE & Bütçe");
  await expect(page.getByTestId("fire-milestone-25")).toContainText("****");
  await expect(page.getByTestId("fire-extra-savings-value")).toContainText("****");

  await openTab(page, "Portföy");
  await expect(page.getByTestId("category-group-CRYPTO")).toContainText("****");
  await page.getByTestId("portfolio-view-pnl").click();
  await expect(page.getByTestId("category-group-CRYPTO")).toContainText("****");
});
