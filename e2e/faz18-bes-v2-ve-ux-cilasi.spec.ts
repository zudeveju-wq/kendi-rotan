import { expect, test, type Page } from "@playwright/test";
import { seedSamplePortfolio } from "./seedPortfolio.support";
import {
  assertCleanPage,
  expectNoHorizontalOverflow,
  installSimulationMocks,
  openTab,
  watchPage,
} from "./full-app-simulation.support";

const THEMES = [
  { name: "Koyu tema", attr: "dark" },
  { name: "Sıcak açık tema", attr: "light" },
] as const;

const TABS = ["Özet", "Varlıklarım", "Bütçe & Hedef", "Ayarlar"] as const;

async function ensureAccordionExpanded(page: Page, assetClass: string) {
  const toggle = page.getByTestId(`category-group-toggle-${assetClass}`);
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

async function assertTouchButtonsInViewport(page: Page, selectors: string[]) {
  const result = await page.evaluate((sels) => {
    const vw = document.documentElement.clientWidth;
    const issues: Array<{ selector: string; reason: string }> = [];
    for (const sel of sels) {
      const el = document.querySelector<HTMLElement>(sel);
      if (!el) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > vw + 1 || rect.left < -1) {
        issues.push({ selector: sel, reason: `overflow(${Math.round(rect.left)}..${Math.round(rect.right)} > ${vw})` });
      }
      if (rect.width < 47.5 || rect.height < 47.5) {
        issues.push({ selector: sel, reason: `size(${Math.round(rect.width)}x${Math.round(rect.height)})` });
      }
    }
    return issues;
  }, selectors);
  expect(result, `Dokunma alanı ihlali: ${JSON.stringify(result)}`).toHaveLength(0);
}

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }, info) => {
  test.setTimeout(30_000);
  watchPage(page, info);
  await installSimulationMocks(page);
});

async function bootSeededApp(page: Page) {
  await seedSamplePortfolio(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
  await expect(page.getByTestId("financial-xray-card")).toBeVisible();
}

test.afterEach(async ({}, info) => {
  assertCleanPage(info);
});

test("1) Koyu/açık tema sıfır yatay taşma, sıfır hata ve mobil dokunma alanı kontrolü", async ({ page }) => {
  await bootSeededApp(page);

  for (const theme of THEMES) {
    await openTab(page, "Ayarlar");
    await page.getByRole("radio", { name: theme.name }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.attr);

    for (const tab of TABS) {
      await openTab(page, tab);
      await expectNoHorizontalOverflow(page);
    }
  }

  const viewport = page.viewportSize();
  if (viewport && viewport.width <= 430) {
    await openTab(page, "Özet");
    await assertTouchButtonsInViewport(page, [
      '[data-testid="overview-add-asset-btn"]',
      '[data-testid="privacy-toggle-button"]',
      'nav[aria-label="Ana menü"] button',
    ]);
    await openTab(page, "Varlıklarım");
    await assertTouchButtonsInViewport(page, [
      '[data-testid="portfolio-view-value"]',
      '[data-testid="portfolio-view-pnl"]',
      '[data-testid="bes-add-contract-button"]',
      '[data-testid="open-trade-entry-button"]',
    ]);
  }
});

test("2) Kapalı başlayan akordeonlar, BES V2 tam akış ve Fon sözleşme filtre çipleri", async ({ page }) => {
  await bootSeededApp(page);
  await openTab(page, "Varlıklarım");

  // Tüm kategori akordeonları varsayılan kapalı başlar
  const toggles = page.locator('[data-testid^="category-group-toggle-"]');
  const toggleCount = await toggles.count();
  expect(toggleCount).toBeGreaterThanOrEqual(1);
  for (let i = 0; i < toggleCount; i++) {
    await expect(toggles.nth(i)).toHaveAttribute("aria-expanded", "false");
  }

  // İlk akordeon tıklandığında açılır
  await toggles.first().click();
  await expect(toggles.first()).toHaveAttribute("aria-expanded", "true");

  // BES V2 tam akış: + Sözleşme Ekle -> + Fon Ekle -> 2 fon (%60/%40) -> Mevcut Bakiye
  await page.getByTestId("bes-add-contract-button").click();
  await expect(page.getByTestId("bes-modal-create")).toBeVisible();

  await page.getByTestId("bes-contract-fund-add-row").click();
  await expect(page.getByTestId("bes-contract-fund-symbol-1")).toBeVisible();

  const labelInput = page.getByTestId("bes-contract-label");
  await labelInput.fill("E2E Emeklilik");
  await expect(labelInput).toHaveValue("E2E Emeklilik");

  await page.getByTestId("bes-contract-fund-symbol-0").fill("AEH");
  await page.getByTestId("bes-contract-fund-weight-0").fill("60");
  await page.getByTestId("bes-contract-fund-symbol-1").fill("AEA");
  await page.getByTestId("bes-contract-fund-weight-1").fill("40");
  await page.getByTestId("bes-contract-recurring-amount").fill("3000");
  await page.getByTestId("bes-contract-submit").click();

  await expect(page.getByTestId("bes-modal-create")).toBeHidden();
  await expect(page.getByTestId("bes-section-feedback")).toBeVisible();

  // Mevcut Bakiye (devlet katkısı dahil) kaydet
  await page.locator('[data-testid^="bes-contract-open-"]').first().click();
  const openingBtn = page.locator('[data-testid^="bes-action-opening-"]').first();
  await openingBtn.click();
  await expect(page.getByTestId("bes-modal-opening")).toBeVisible();

  await page.getByTestId("bes-opening-include-state").check();
  await page.getByTestId("bes-opening-state-amount").fill("25000");
  await page.getByTestId("bes-opening-state-symbol").fill("AEDK");
  await page.getByTestId("bes-opening-state-price").fill("1.25");
  const totalInput = page.getByTestId("bes-opening-participant-total");
  await totalInput.fill("100000");
  await expect(totalInput).toHaveValue("100000");
  await page.getByTestId("bes-opening-submit").click();

  await expect(page.getByTestId("bes-opening-success")).toBeVisible();
  await page.getByTestId("bes-modal-opening-close").click();
  await page.keyboard.press("Escape");

  // Fon akordeonunda sözleşme filtre çipleri çalışır
  await ensureAccordionExpanded(page, "FUND");
  const filterBar = page.getByTestId("fund-filter-bar");
  await expect(filterBar).toBeVisible();

  const contractChip = filterBar.locator('[data-testid^="fund-filter-chip-contract:"]').first();
  await expect(contractChip).toBeVisible();
  await contractChip.click();
  await expect(contractChip).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("fund-filter-subtotal")).toBeVisible();

  await page.getByTestId("fund-filter-chip-all").click();
  await expect(page.getByTestId("fund-filter-chip-all")).toHaveAttribute("aria-pressed", "true");
});

test("3) Değer · Bugün / Kâr/Zarar geçişi, Gizlilik Modu (****) ve 2 adımlı silme onayı", async ({ page }) => {
  await bootSeededApp(page);
  await openTab(page, "Varlıklarım");

  // Değer · Bugün <-> Kâr/Zarar geçişi
  const firstGroup = page.locator('[data-testid^="category-group-"]').first();
  await page.getByTestId("portfolio-view-pnl").click();
  await expect(firstGroup).toHaveAttribute("data-view-mode", "pnl");
  await page.getByTestId("portfolio-view-value").click();
  await expect(firstGroup).toHaveAttribute("data-view-mode", "value");

  // Gizlilik Modu (****): TL tutarları maskelenir
  const privacyBtn = page.getByTestId("privacy-toggle-button");
  await privacyBtn.click();
  await expect(privacyBtn).toHaveAttribute("aria-pressed", "true");
  await expect(firstGroup).toContainText("****");
  await expect(page.getByTestId("allocation-donut-center")).toContainText("****");
  await openTab(page, "Özet");
  await expect(page.getByTestId("financial-xray-card")).toContainText("****");
  await privacyBtn.click();
  await expect(privacyBtn).toHaveAttribute("aria-pressed", "false");

  // 2 adımlı silme onayı: ilk tıkta silmez, onay adımı açılır; ikinci tıkta siler
  await openTab(page, "Varlıklarım");
  const firstToggle = page.locator('[data-testid^="category-group-toggle-"]').first();
  if ((await firstToggle.getAttribute("aria-expanded")) === "false") {
    await firstToggle.click();
  }
  const firstRow = page.locator('[data-testid^="holding-detail-trigger-"]').first();
  await firstRow.click();
  await expect(page.getByTestId("holding-detail-sheet")).toBeVisible();

  const rowCountBefore = await page.locator('[data-testid^="holding-row-"]').count();
  await page.getByTestId("holding-detail-more-btn").click();
  await page.getByTestId("holding-delete-btn").click();
  await expect(page.getByTestId("holding-delete-confirm-btn")).toBeVisible();
  await expect(page.getByTestId("holding-delete-cancel-btn")).toBeVisible();
  expect(await page.locator('[data-testid^="holding-row-"]').count()).toBe(rowCountBefore);

  await page.getByTestId("holding-delete-confirm-btn").click();
  await expect(page.getByTestId("holding-detail-sheet")).toBeHidden();
  await expect(page.locator('[data-testid^="holding-row-"]')).toHaveCount(rowCountBefore - 1);
});
