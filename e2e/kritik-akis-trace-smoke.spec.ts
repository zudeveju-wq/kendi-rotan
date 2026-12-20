import { expect, test } from "@playwright/test";
import {
  assertCleanPage,
  bootApp,
  expectNoHorizontalOverflow,
  installSimulationMocks,
  openTab,
  watchPage,
} from "./full-app-simulation.support";

const TAB_LABELS = ["Özet", "Varlıklarım", "Bütçe & Hedef", "Ayarlar"] as const;

test.describe("Kritik Akış Trace Smoke (Mobil + Masaüstü)", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }, info) => {
    watchPage(page, info);
    await installSimulationMocks(page);
  });

  test.afterEach(async ({}, info) => {
    assertCleanPage(info);
  });

  test("ilk açılış güven vaadi, hızlı ekle varlık akışı, gizlilik maskesi ve ayarlar şeffaflığı", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await bootApp(page);

    // 1. İlk açılış güven vaadi & 4 Türkçe sekme görünürlüğü
    const onboarding = page.getByTestId("onboarding-guide-card");
    await expect(onboarding).toBeVisible();
    const promises = page.getByTestId("onboarding-trust-promises");
    await expect(promises).toBeVisible();
    await expect(promises).toContainText("Verin önce kendi cihazında kalır");
    await expect(promises).toContainText("Tamamen ücretsiz ve reklamsız");
    await expect(promises).toContainText("Google Drive");

    const nav = page.locator('nav[aria-label="Ana menü"]');
    for (const label of TAB_LABELS) {
      await expect(nav.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);

    // 2. Hızlı ekle (+ / + Ekle) ile bir varlık ekle
    const isMobileProject = testInfo.project.name.includes("mobile");
    const quickAddBtn = page.getByTestId(
      isMobileProject ? "mobile-quick-add-button" : "desktop-quick-add-button",
    );
    await expect(quickAddBtn).toBeVisible();
    await quickAddBtn.click();

    await expect(page.getByTestId("quick-add-drawer")).toBeVisible();
    await page.getByTestId("quick-add-option-trade").click();

    const tradeSheet = page.getByTestId("trade-entry-sheet");
    await expect(tradeSheet).toBeVisible();
    await expect(page.getByTestId("trade-entry-fx")).not.toHaveValue("");

    await page.getByTestId("symbol-autocomplete-input").fill("GARAN");
    const listbox = page.getByTestId("symbol-autocomplete-listbox");
    await expect(listbox).toBeVisible();
    await listbox.getByRole("option").first().click();

    await page.getByTestId("trade-entry-qty").fill("10");
    await page.getByTestId("trade-entry-price").fill("128.40");
    await expect(page.getByTestId("trade-impact-preview")).toContainText("WAC");
    await page.getByTestId("trade-entry-submit").click();
    await expect(tradeSheet).toBeHidden();

    const demoConfirm = page.getByTestId("demo-start-confirm-dialog");
    if (await demoConfirm.isVisible().catch(() => false)) {
      await page.getByTestId("demo-confirm-clean-start").click();
      await expect(demoConfirm).toBeHidden();
    }

    // Portföy listesinde görünür ve toplam değerde NaN / undefined oluşmaz
    await openTab(page, "Varlıklarım");
    await expect(page.getByRole("heading", { name: /Portföy Varlıkları \(1\)/ })).toBeVisible();
    await page.locator('[data-testid^="category-group-toggle-"]').first().click();
    const garanRow = page.locator('[data-symbol="GARAN.IS"]').first();
    await expect(garanRow).toBeVisible();

    await openTab(page, "Özet");
    const xrayCard = page.getByTestId("financial-xray-card");
    await expect(xrayCard).toBeVisible();
    const xrayText = (await xrayCard.textContent()) ?? "";
    expect(xrayText).not.toMatch(/NaN|undefined/);

    // 3. Gizlilik maskeleme (****) açıldığında hassas tutarlar gizlenir
    const privacyBtn = page.getByTestId("privacy-toggle-button");
    await privacyBtn.click();
    await expect(privacyBtn).toHaveAttribute("aria-pressed", "true");
    await expect(xrayCard).toContainText("****");

    // 4. Ayarlar sekmesinde Google Drive / Dosya Yedeği kartı ve şeffaflık kutusu görünür
    await openTab(page, "Ayarlar");
    const backupGroup = page.getByTestId("tools-group-backup");
    await expect(backupGroup).toBeVisible();
    if (!(await backupGroup.evaluate((el) => (el as HTMLDetailsElement).open))) {
      await backupGroup.locator("> summary").click();
    }
    await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();
    const guideGroup = page.getByTestId("tools-group-guide");
    await expect(guideGroup).toBeVisible();
    if (!(await guideGroup.evaluate((el) => (el as HTMLDetailsElement).open))) {
      await guideGroup.locator("> summary").click();
    }
    const transparencyBox = page.getByTestId("data-transparency-box");
    await expect(transparencyBox).toBeVisible();
    await expect(transparencyBox).toContainText("Verin nereye gidiyor?");
    await expectNoHorizontalOverflow(page);
  });
});
