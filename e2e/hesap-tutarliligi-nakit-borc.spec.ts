import { expect, test } from "@playwright/test";
import {
  addMarketExpenseViaUi,
  budgetMetricValue,
  buildH1SeedState,
  expectExactFieldText,
  expectNoHorizontalOverflow,
  FIXED_MONTH,
  installFixedClockAndRoutes,
  openTab,
  seedAppState,
  xrayStatValue,
} from "./hesap-tutarliligi.support";

test.describe("QA-AJAN-01 · Hesap Tutarlılığı (Nakit Akışı H1-H2 ve Borç H3)", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    await installFixedClockAndRoutes(page);
  });

  test("H1 + H2: Market gideri ekleme, tüm yüzeylerde tutarlılık, gizlilik, F5 ve ay geçişi", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await seedAppState(page, buildH1SeedState(FIXED_MONTH), "__kr_e2e_qa1_h1_h2__");

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("financial-xray-card")).toBeVisible();

    // H1: Arayüzden Gider "Market" 2.500,50 ekle
    await addMarketExpenseViaUi(page);

    // Bütçe başlığı: alan bazlı tam eşleşme (gelir 45.000,00, gider 20.500,50, net 24.499,50, tasarruf %54,44)
    await expectExactFieldText(budgetMetricValue(page, "Gelir"), "45.000,00 TL");
    await expectExactFieldText(budgetMetricValue(page, "Gider"), "20.500,50 TL");
    await expectExactFieldText(budgetMetricValue(page, "Net Nakit Akışı"), "24.499,50 TL");
    await expectExactFieldText(budgetMetricValue(page, "Tasarruf Oranı"), "%54,44");

    // Hedef alt sekmesi açılır (aylık katkı UI'da gösterilmediği için burada tutar önermesi yok)
    await page.getByTestId("goal-subtab-btn").click();
    await expect(page.getByTestId("fire-milestones-card")).toBeVisible();

    // Özet hero ve Son işlemler (Market bir kez)
    await openTab(page, "Özet");
    const hero = page.getByTestId("financial-xray-card");
    await expectExactFieldText(xrayStatValue(page, "Net Nakit Akışı"), "24.499,50 TL");
    await expectExactFieldText(xrayStatValue(page, "Tasarruf Oranı"), "%54,44");

    const recentCard = page.getByTestId("overview-recent-records-card");
    await expect(recentCard.locator("li", { hasText: "Market" })).toHaveCount(1);
    await expectNoHorizontalOverflow(page);

    // Gizlilik modu: tutarlar **** olur ve F5 sonrası korunur
    await page.getByTestId("privacy-toggle-button").first().click();
    await expectExactFieldText(xrayStatValue(page, "Net Nakit Akışı"), "****");
    await expect(hero).not.toContainText("24.499,50");

    await page.reload({ waitUntil: "domcontentloaded" });
    await expectExactFieldText(xrayStatValue(page, "Net Nakit Akışı"), "****");
    await expect(hero).not.toContainText("24.499,50");

    // Gizliliği kapat ve F5 sonrası gerçek değerlerin korunduğunu doğrula
    await page.getByTestId("privacy-toggle-button").first().click();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expectExactFieldText(xrayStatValue(page, "Net Nakit Akışı"), "24.499,50 TL");
    await expectExactFieldText(xrayStatValue(page, "Tasarruf Oranı"), "%54,44");
    await expect(recentCard.locator("li", { hasText: "Market" })).toHaveCount(1);

    // H2: Sonraki aya geç (Ocak 2027) -> gelir 0,00 TL, gider 18.000,00 TL, net -18.000,00 TL
    await openTab(page, "Bütçe & Hedef");
    await page.getByTestId("month-next-btn").click();
    await expectExactFieldText(budgetMetricValue(page, "Gelir"), "0,00 TL");
    await expectExactFieldText(budgetMetricValue(page, "Gider"), "18.000,00 TL");
    await expectExactFieldText(budgetMetricValue(page, "Net Nakit Akışı"), "-18.000,00 TL");

    // Bu aya geri dön -> H1 ile aynı kalır (Kira iki kez sayılmaz)
    await page.getByTestId("month-prev-btn").click();
    await expectExactFieldText(budgetMetricValue(page, "Gelir"), "45.000,00 TL");
    await expectExactFieldText(budgetMetricValue(page, "Gider"), "20.500,50 TL");
    await expectExactFieldText(budgetMetricValue(page, "Net Nakit Akışı"), "24.499,50 TL");
  });

  test("H3: Kredi kartı ekstresi 1.000,00, gidere işle kapalı 250,00 ödeme -> kalan 750,00, gider değişmez, QA1-01 hata kilidi", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await seedAppState(page, buildH1SeedState(FIXED_MONTH), "__kr_e2e_qa1_h3__");

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await addMarketExpenseViaUi(page);

    await expectExactFieldText(budgetMetricValue(page, "Gider"), "20.500,50 TL");

    // Arayüzden 1.000,00 TL kredi kartı ekstresi ekle
    await page.getByTestId("debt-add-btn").click();
    await page.getByTestId("debt-title-input").fill("Sentetik Kart");
    await page.getByTestId("debt-kind-select").selectOption("credit_card");
    await page.getByTestId("debt-remaining-input").fill("1000.00");
    await page.getByTestId("debt-first-due-date-input").fill(`${FIXED_MONTH}-20`);
    await page.getByTestId("debt-save-btn").click();

    const debtRow = page.locator('[data-testid^="debt-row-"]', { hasText: "Sentetik Kart" }).first();
    await expect(debtRow).toBeVisible();
    await expectExactFieldText(debtRow.locator("p strong").first(), "1.000,00 TL");

    // Ödeme aç ve "gidere işle" kutusunun kapalı olduğunu doğrula
    await debtRow.locator('[data-testid^="debt-pay-btn-"]').click();
    const paySheet = page.getByTestId("debt-payment-sheet");
    await expect(paySheet).toBeVisible();
    await page.getByTestId("debt-pay-amount-input").fill("250.00");
    const postCheckbox = paySheet.locator('input[type="checkbox"]');
    await expect(postCheckbox).not.toBeChecked();
    await page.getByTestId("debt-pay-confirm-btn").click();
    await expect(paySheet).toBeHidden();

    // Beklenen: kalan 750,00 TL, bu ayın gideri 20.500,50 TL kalır
    await expectExactFieldText(debtRow.locator("p strong").first(), "750,00 TL");
    await expectExactFieldText(budgetMetricValue(page, "Gider"), "20.500,50 TL");
    // QA1-01 (SORUN_KAYDI): onaylı beklenti %25 çubuk; düzeltme PR'ı bu satırı "%25" tam eşleşmesine çevirir.
    await expect(debtRow.locator('[data-testid^="debt-partial-progress-"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    // F5 sonrası aynı
    await page.reload({ waitUntil: "domcontentloaded" });
    await openTab(page, "Bütçe & Hedef");
    await expectExactFieldText(debtRow.locator("p strong").first(), "750,00 TL");
    await expectExactFieldText(budgetMetricValue(page, "Gider"), "20.500,50 TL");
    await expect(debtRow.locator('[data-testid^="debt-partial-progress-"]')).toHaveCount(0);
  });
});
