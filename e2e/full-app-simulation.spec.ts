import { expect, test } from "@playwright/test";
import {
  assertCleanPage,
  bootApp,
  installSimulationMocks,
  openTab,
  watchPage,
} from "./full-app-simulation.support";

test.beforeEach(async ({ page }, info) => {
  test.setTimeout(120_000);
  watchPage(page, info);
  await installSimulationMocks(page);
});

test.afterEach(async ({}, info) => {
  assertCleanPage(info);
});

test("nakit akışı, tekrarlayan bütçe, FIRE ve sheet sürükleme", async ({ page }) => {
  await bootApp(page);
  const runwayBefore = await page.getByTestId("financial-xray-card").innerText();
  await openTab(page, "Bütçe & Hedef");
  const budget = page.getByTestId("monthly-budget-header");
  const budgetBefore = await budget.innerText();

  await page.getByTestId("budget-add-cashflow-btn").click();
  const sheet = page.getByTestId("cashflow-add-sheet");
  const note = page.getByTestId("cashflow-note-input");
  await expect(sheet).toBeVisible();
  await page.waitForFunction(() => {
    const dialog = document.querySelector('[data-testid="cashflow-add-sheet"]');
    return dialog?.parentElement?.parentElement === document.body;
  });
  await note.evaluate((el) => el.scrollIntoView({ block: "nearest" }));
  const box = await note.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 16, box!.y + 12);
  await page.mouse.down();
  await page.mouse.move(12, 12, { steps: 8 });
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  await page.locator(".kr-sheet-backdrop").click({ position: { x: 12, y: 12 } });
  await expect(sheet).toBeHidden();

  const flows: Array<[string, string, string, boolean]> = [
    ["FIXED_INCOME", "SALARY", "Sim Sabit Gelir", true],
    ["INCOME", "FREELANCE", "Sim Değişken Gelir", false],
    ["FIXED_EXPENSE", "LOAN_INSTALLMENT", "Sim Kredi Taksit", false],
    ["VARIABLE_EXPENSE", "CREDIT_CARD", "Sim Kredi Kart", false],
  ];
  for (const [flowType, category, label, repeat] of flows) {
    await page.getByTestId("budget-add-cashflow-btn").click();
    await page.getByTestId("cashflow-type-select").selectOption(flowType);
    await page.getByTestId("cashflow-category-select").selectOption(category);
    await page.getByTestId("cashflow-amount-input").fill(flowType.includes("INCOME") ? "5000" : "400");
    await page.getByTestId("cashflow-note-input").fill(label);
    if (repeat) await page.getByTestId("cashflow-repeat-monthly").check();
    await page.getByTestId("cashflow-submit-btn").click();
    const demoConfirm = page.getByTestId("demo-start-confirm-dialog");
    if (await demoConfirm.isVisible().catch(() => false)) {
      await page.getByTestId("demo-confirm-clean-start").click();
      await expect(demoConfirm).toBeHidden();
    }
    await expect(page.getByTestId("cashflow-add-sheet")).toBeHidden();
  }

  const list = page.getByTestId("manual-cashflow-list-section");
  await expect(list).toContainText("Sim Değişken Gelir");
  await expect(list).toContainText("Sim Kredi Taksit");
  await expect(list).toContainText("Sim Kredi Kart");
  await page.getByRole("tab", { name: /Düzenli Şablonlar/ }).click();
  await expect(page.getByTestId("recurring-templates-section")).toContainText("Sim Sabit Gelir");
  await page.getByRole("tab", { name: /Bu Ayın İşlemleri/ }).click();
  await expect(budget).not.toHaveText(budgetBefore);
  await expect(budget).toContainText("Net Nakit Akışı");
  await expect(budget).toContainText("Tasarruf Oranı");
  await expect(page.getByTestId("cashflow-category-breakdown-card")).toBeVisible();

  const cardRow = list.locator("li").filter({ hasText: "Sim Kredi Kart" });
  await cardRow.getByRole("button", { name: /düzenle/i }).click();
  await page.getByTestId("cashflow-edit-sheet").getByLabel("Kısa Not").fill("Sim Kart Düzenlendi");
  await page.getByTestId("cashflow-edit-save").click();
  await expect(list).toContainText("Sim Kart Düzenlendi");
  await list.locator("li").filter({ hasText: "Sim Kart Düzenlendi" }).getByRole("button", { name: /sil/i }).click();
  await expect(list).not.toContainText("Sim Kart Düzenlendi");
  await page.getByTestId("undo-delete-button").click();
  await expect(list).toContainText("Sim Kart Düzenlendi");

  await page.getByRole("tab", { name: "Hedef", exact: true }).click();
  await page.getByRole("region", { name: "Hedef Ayarları" }).getByRole("button", { name: "Düzenle" }).click();
  await expect(page.getByTestId("fire-settings-sheet")).toBeVisible();
  await page.getByTestId("fire-annual-expense-input").fill("900000");
  await page.getByTestId("fire-settings-save-btn").click();
  await expect(page.getByTestId("fire-settings-sheet")).toBeHidden();
  await openTab(page, "Özet");
  await expect(page.getByTestId("financial-xray-card")).not.toHaveText(runwayBefore);
});
