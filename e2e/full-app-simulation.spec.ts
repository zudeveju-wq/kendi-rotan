import { expect, test } from "@playwright/test";
import {
  addManualAsset,
  addSearchedAsset,
  assertCleanPage,
  bootApp,
  expectNoHorizontalOverflow,
  holdingRow,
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

test("kabuk, sekmeler, tema, para birimi ve gizlilik", async ({ page }) => {
  await bootApp(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expectNoHorizontalOverflow(page);

  await expect(page.getByTestId("financial-xray-card")).toContainText("Toplam Net Varlık");
  await openTab(page, "Portföy");
  await expect(page.getByRole("heading", { name: /Portföy Varlıkları/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await openTab(page, "FIRE & Bütçe");
  await expect(page.getByTestId("monthly-budget-header")).toBeVisible();
  await expect(page.getByRole("heading", { name: "FIRE Hedef Ayarları" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await openTab(page, "TR & Gizlilik");
  await expect(page.getByTestId("privacy-backup-sheet")).toBeVisible();
  await expect(page.getByRole("region", { name: "Etkileşimli Türkiye Piyasa Araçları" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await openTab(page, "Özet");

  const xray = page.getByTestId("financial-xray-card");
  const tryText = await xray.innerText();
  await page.getByTestId("currency-toggle-button").click();
  await expect(page.getByTestId("currency-toggle-button")).toHaveText("USD");
  await expect(xray).not.toHaveText(tryText);
  await page.getByTestId("currency-toggle-button").click();
  await expect(page.getByTestId("currency-toggle-button")).toHaveText("TL");

  await page.getByRole("radio", { name: "Sıcak açık tema" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("radio", { name: "Koyu tema" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("radio", { name: "Sistem teması" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  const privacy = page.getByTestId("privacy-toggle-button");
  await privacy.click();
  await expect(privacy).toHaveAttribute("aria-pressed", "true");
  await expect(xray).toContainText("****");
  await privacy.click();
  await expect(privacy).toHaveAttribute("aria-pressed", "false");
  await expect(xray).not.toContainText("****");
});

test("portföy yaşam döngüsü, arama, hızlı giriş ve snapshot", async ({ page }) => {
  await bootApp(page);
  await addSearchedAsset(page, "BTC", "2", "100");
  await page.getByTestId("category-group-toggle-CRYPTO").click();
  await expect(holdingRow(page, "BTCUSDT")).toBeVisible();
  await addSearchedAsset(page, "GARAN", "10", "50");
  await page.getByTestId("category-group-toggle-BIST").click();
  await expect(holdingRow(page, "GARAN.IS")).toBeVisible();
  await addManualAsset(page, "FUND", "SIMFON", "Sim BES Fon");
  await page.getByTestId("category-group-toggle-FUND").click();
  await expect(holdingRow(page, "SIMFON")).toBeVisible();

  await holdingRow(page, "BTCUSDT").locator('[data-testid^="holding-detail-trigger-"]').click();
  await expect(page.getByTestId("holding-detail-sheet")).toBeVisible();
  const wacBefore = await page.getByTestId("detail-wac-try").innerText();
  await page.getByTestId("detail-add-buy-button").click();
  await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
  await page.waitForTimeout(50);
  await page.getByTestId("trade-entry-qty").fill("2");
  await page.getByTestId("trade-entry-price").fill("200");
  const preview = page.getByTestId("trade-impact-preview");
  await expect(preview).toContainText("Yeni Ort. Maliyet (WAC)");
  expect(await preview.innerText()).not.toContain(wacBefore.trim());
  await page.getByTestId("trade-entry-submit").click();
  await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();

  await holdingRow(page, "BTCUSDT").locator('[data-testid^="holding-detail-trigger-"]').click();
  await expect(page.getByTestId("detail-wac-try")).not.toHaveText(wacBefore);
  await page.getByTestId("detail-add-sell-button").click();
  await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
  await page.waitForTimeout(50);
  await page.getByTestId("trade-entry-qty").fill("1");
  await page.getByTestId("trade-entry-price").fill("180");
  await expect(page.getByTestId("trade-impact-preview")).toContainText("Gerçekleşen K/Z");
  await page.getByTestId("trade-entry-submit").click();

  await holdingRow(page, "BTCUSDT").locator('[data-testid^="holding-detail-trigger-"]').click();
  await page.getByRole("button", { name: "Varlığı Düzenle" }).click();
  await page.getByTestId("holding-edit-sheet").getByLabel("Ad", { exact: true }).fill("Sim BTC Düzenlendi");
  await page.getByTestId("holding-edit-save").click();
  await expect(page.getByTestId("holding-edit-sheet")).toBeHidden();
  await holdingRow(page, "BTCUSDT").locator('[data-testid^="holding-detail-trigger-"]').click();
  await expect(page.getByRole("dialog", { name: /Sim BTC Düzenlendi/ })).toBeVisible();
  await page.getByRole("button", { name: "Varlığı Sil" }).click();
  await page.getByTestId("holding-delete-confirm-btn").click();
  await expect(page.locator('[data-symbol="BTCUSDT"]')).toHaveCount(0);
  await page.getByTestId("undo-delete-button").click();
  await holdingRow(page, "BTCUSDT").locator('[data-testid^="holding-detail-trigger-"]').click();
  await expect(page.getByRole("dialog", { name: /Sim BTC Düzenlendi/ })).toBeVisible();
  await page.getByTestId("holding-detail-sheet-close").click();

  await page.getByTestId("category-filter-CRYPTO").click();
  await expect(page.getByTestId("category-filter-CRYPTO")).toHaveAttribute("aria-pressed", "true");
  await expect(holdingRow(page, "BTCUSDT")).toBeVisible();
  await expect(page.locator('[data-symbol="THYAO.IS"]')).toHaveCount(0);
  await page.getByTestId("category-filter-ALL").click();
  const cryptoToggle = page.getByTestId("category-group-toggle-CRYPTO");
  await cryptoToggle.click();
  await expect(cryptoToggle).toHaveAttribute("aria-expanded", "false");
  await cryptoToggle.click();
  await page.getByTestId("portfolio-sort-select").selectOption("symbol_asc");
  const bistText = await page.getByTestId("category-group-BIST").innerText();
  expect(bistText.indexOf("GARAN")).toBeLessThan(bistText.indexOf("THYAO"));

  await openTab(page, "Özet");
  await page.getByTestId("overview-quick-entry-toggle").click();
  await page.getByTestId("quick-kind-cash").click();
  await page.getByTestId("quick-preset-0").click();
  await expect(page.getByTestId("quick-entry-row")).toBeVisible();
  await page.getByTestId("quick-kind-snapshot").click();
  await page.getByTestId("snapshot-month").fill("2099-01");
  await page.getByTestId("quick-preset-1").click();
  await expect(page.getByTestId("net-worth-snapshot")).toContainText("2099-01");
  await expect(page.getByTestId("quick-entry-status")).toContainText("kaydedildi");
});

test("röntgen, donut, değer eğrisi ve piyasa grafiği", async ({ page }) => {
  await bootApp(page);
  const xray = page.getByTestId("financial-xray-card");
  await expect(xray).toContainText("Toplam Net Varlık");
  await expect(xray).toContainText("Katkı");
  await expect(xray).toContainText("Büyüme");
  await expect(xray).toContainText(/\d/);

  await page.getByRole("button", { name: "Varlıklarım", exact: true }).first().click();
  const center = page.getByTestId("allocation-donut-center");
  await expect(center).toContainText("Toplam");
  await page.locator('[data-testid^="allocation-donut-segment-"]').first().dispatchEvent("click");
  await expect(center).not.toContainText("Toplam");

  const curve = page.getByTestId("overview-primary-visuals").getByTestId("lightweight-chart-card");
  const canvas = curve.getByTestId("lightweight-chart-canvas");
  await expect(canvas).toBeVisible();
  const beforeBox = await curve.boundingBox();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  await page.mouse.move(canvasBox!.x + 24, canvasBox!.y + 30);
  await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, canvasBox!.y + canvasBox!.height / 2);
  await page.mouse.move(canvasBox!.x + canvasBox!.width - 16, canvasBox!.y + 36);
  const afterBox = await curve.boundingBox();
  expect(Math.abs((beforeBox?.height ?? 0) - (afterBox?.height ?? 0))).toBeLessThanOrEqual(2);

  for (const tf of ["1G", "1H", "1A", "1Y", "TÜMÜ"]) {
    await curve.getByTestId(`timeframe-${tf}`).click();
    await expect(curve.getByTestId(`timeframe-${tf}`)).toHaveAttribute("aria-pressed", "true");
  }
  for (const mode of ["area", "line", "candlestick"]) {
    await curve.getByTestId(`view-mode-${mode}`).click();
    await expect(curve.getByTestId(`view-mode-${mode}`)).toHaveAttribute("aria-pressed", "true");
  }
  for (const id of ["portfolio-curve-filter-ALL", "portfolio-curve-filter-BIST"]) {
    await curve.getByTestId(id).click();
    await expect(curve.getByTestId(id)).toHaveAttribute("aria-pressed", "true");
  }

  await addSearchedAsset(page, "BTC", "1", "100");
  await openTab(page, "Varlıklarım");
  const curveAgain = page
    .getByTestId("portfolio-performance-section")
    .getByTestId("overview-primary-visuals")
    .getByTestId("lightweight-chart-card");
  await curveAgain.getByTestId("portfolio-curve-filter-CRYPTO").click();
  await expect(curveAgain.getByTestId("portfolio-curve-filter-CRYPTO")).toHaveAttribute("aria-pressed", "true");

  const watch = page.getByTestId("portfolio-watchlist-chart");
  await expect(watch.getByTestId("lightweight-chart-canvas")).toBeVisible();
  const thyao = watch.getByTestId("watchlist-symbol-THYAO.IS");
  await thyao.click();
  await expect(thyao).toHaveAttribute("aria-pressed", "true");
  await expect(watch.getByRole("heading")).toContainText("THYAO.IS");
  await watch.getByTestId("timeframe-1H").click();
  await expect(watch.getByTestId("timeframe-1H")).toHaveAttribute("aria-pressed", "true");
  await watch.getByTestId("view-mode-line").click();
  await expect(watch.getByTestId("view-mode-line")).toHaveAttribute("aria-pressed", "true");

  const overflows = await page.getByTestId("watchlist-symbol-group").evaluate((el) => el.scrollWidth > el.clientWidth + 2);
  if (overflows) {
    await page.getByTestId("watchlist-scroll-right").click();
    await expect(page.getByTestId("watchlist-scroll-left")).toBeVisible();
  } else {
    await expect(page.getByTestId("watchlist-scroll-right")).toHaveCount(0);
  }
});

test("nakit akışı, tekrarlayan bütçe, FIRE ve sheet sürükleme", async ({ page }) => {
  await bootApp(page);
  const runwayBefore = await page.getByTestId("financial-xray-card").innerText();
  await openTab(page, "FIRE & Bütçe");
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
    await expect(page.getByTestId("cashflow-add-sheet")).toBeHidden();
  }

  const list = page.getByTestId("manual-cashflow-list-section");
  await expect(list).toContainText("Sim Değişken Gelir");
  await expect(list).toContainText("Sim Kredi Taksit");
  await expect(list).toContainText("Sim Kredi Kart");
  await expect(page.getByTestId("recurring-templates-section")).toContainText("Sim Sabit Gelir");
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

  await page.getByTestId("fire-annual-expense-input").fill("900000");
  await openTab(page, "Özet");
  await expect(page.getByTestId("financial-xray-card")).not.toHaveText(runwayBefore);
});

test("TR araçları, CSV içe aktarma ve E2EE kasa", async ({ page }) => {
  test.setTimeout(240_000);
  await bootApp(page);
  await page.getByTestId("overview-quick-entry-toggle").click();
  await page.getByTestId("quick-kind-snapshot").click();
  await page.getByTestId("snapshot-month").fill("2099-01");
  await page.getByTestId("quick-preset-0").click();
  await expect(page.getByTestId("net-worth-snapshot")).toContainText("2099-01");

  await openTab(page, "TR & Gizlilik");
  const tools = page.getByRole("region", { name: "Etkileşimli Türkiye Piyasa Araçları" });
  await page.getByTestId("bes-tenure-years-input").fill("6");
  await expect(page.getByTestId("bes-tenure-years-input")).toHaveValue("6");
  await page.getByRole("button", { name: "BES %20" }).click();
  await expect(tools).toContainText("Hak Edilen %20 Katkı");
  await page.getByRole("button", { name: "Halka Arz Tavan" }).click();
  await expect(tools).toContainText("TAVAN FİYAT");
  const beforeIpo = await tools.locator("table").innerText();
  await tools.getByLabel("Lot Adedi").fill("25");
  await expect(tools.locator("table")).not.toHaveText(beforeIpo);

  await page.getByRole("button", { name: "CSV / Excel Aktar" }).click();
  await tools.locator("textarea").fill(
    [
      "Tarih;Sembol;Piyasa;Islem Tipi;Adet;Birim Fiyat;Komisyon;Para Birimi;Kur",
      "2026-04-01;SIMCSV;BIST;ALIS;10;100,00;0;TRY;36,00",
      "2026-04-01;SIMCSV;BIST;ALIS;10;100.00;0;TRY;36.00",
      "2026-04-02;SIMCSV;BIST;ALIS;-5;80,00;0;TRY;36,00",
    ].join("\n"),
  );
  await expect(tools).toContainText(/Yeni Aktarılacak:\s*1/);
  await expect(tools).toContainText(/Tekrar \(Atlanan\):\s*1/);
  await expect(tools).toContainText(/Geçersiz Satır:\s*1/);
  await expect(page.getByTestId("import-issue-panel")).toContainText(/Satır \d+, Sütun \d+/);
  await page.getByTestId("csv-commit-button").click();
  await expect(page.getByTestId("csv-vault-status")).toContainText("şifreli kasaya", { timeout: 60_000 });

  const vault = page.getByTestId("privacy-backup-sheet");
  await vault.scrollIntoViewIfNeeded();
  await page.getByTestId("vault-tab-sync").click();
  await expect(page.getByTestId("vault-panel-sync")).toBeVisible();
  await page.getByTestId("vault-tab-restore").click();
  await expect(page.getByTestId("vault-panel-restore")).toBeVisible();
  await page.getByTestId("vault-tab-sync").click();
  await page.getByTestId("vault-generate-code-btn").click();
  const code = await page.getByTestId("vault-recovery-code-input").inputValue();
  expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  const passphrase = "DogruParola1!";
  await page.getByTestId("vault-passphrase-input").fill(passphrase);
  await page.getByTestId("vault-sync-btn").click();
  const confirmSync = page.getByTestId("vault-empty-sync-confirm");
  if (await confirmSync.isVisible().catch(() => false)) await confirmSync.click();
  await expect(page.getByTestId("vault-status-msg")).toContainText(/Zero-Knowledge|şifrel/i, { timeout: 90_000 });

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 90_000 }),
    page.getByTestId("vault-download-backup-btn").click(),
  ]);
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();

  await page.getByTestId("clear-all-btn").click();
  await page.getByTestId("confirm-clear-btn").click();
  await expect(page.getByTestId("privacy-backup-sheet")).toContainText("Aylık Snapshot: 0");
  await openTab(page, "Özet");
  await page.getByTestId("overview-quick-entry-toggle").click();
  await expect(page.getByTestId("net-worth-snapshot").filter({ hasText: "2099-01" })).toHaveCount(0);
  await openTab(page, "TR & Gizlilik");
  await page.getByTestId("vault-tab-restore").click();
  await page.getByTestId("vault-recovery-code-input").fill(code);
  await page.getByTestId("vault-passphrase-input").fill("YanlisParola1!");
  await page.getByTestId("vault-restore-file-input").setInputFiles(backupPath!);
  await expect(page.getByTestId("vault-error-msg")).toContainText(/parola|hatalı|çözülemedi/i, { timeout: 90_000 });

  await page.getByTestId("vault-passphrase-input").fill(passphrase);
  await page.getByTestId("vault-restore-file-input").setInputFiles(backupPath!);
  await expect(page.getByTestId("vault-status-msg")).toContainText("geri yüklendi", { timeout: 90_000 });
  await openTab(page, "Özet");
  await page.getByTestId("overview-quick-entry-toggle").click();
  await expect(page.getByTestId("net-worth-snapshot")).toContainText("2099-01");
});
