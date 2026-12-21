import { expect, test } from "@playwright/test";
import {
  budgetMetricValue,
  buildEmptyCleanState,
  buildH1SeedState,
  detailSummaryValue,
  expectExactFieldText,
  expectNoHorizontalOverflow,
  FIXED_MONTH,
  installFixedClockAndRoutes,
  openTab,
  seedAppState,
} from "./hesap-tutarliligi.support";

test.describe("QA-AJAN-01 · Hesap Tutarlılığı (Portföy WAC H4 ve Özet Bağlantıları H5)", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    await installFixedClockAndRoutes(page);
  });

  test("H4: TL hisse 10×100 + 5×130 alış, 6×150 satış (komisyon 0) -> kalan 9, WAC 110,00, gerçekleşen kâr 240,00", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await seedAppState(page, buildEmptyCleanState(), "__kr_e2e_qa1_h4__");

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const isMobile = testInfo.project.name.includes("mobile");

    const openTradeForm = async () => {
      const quickAdd = page.getByTestId(
        isMobile ? "mobile-quick-add-button" : "desktop-quick-add-button",
      );
      await quickAdd.click();
      await page.getByTestId("quick-add-option-trade").click();
      await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
    };

    // 1. Alış: 10 × 100,00, komisyon 0
    await openTradeForm();
    await page.getByTestId("symbol-autocomplete-input").fill("KRSYN.IS");
    await page.getByTestId("trade-entry-qty").fill("10");
    await page.getByTestId("trade-entry-price").fill("100.00");
    await page.getByTestId("trade-entry-fee").fill("0");
    await expect(page.getByTestId("trade-impact-preview")).toContainText("WAC");
    await page.getByTestId("trade-entry-submit").click();
    await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();

    // 2. Alış: 5 × 130,00, komisyon 0
    await openTradeForm();
    await page.getByTestId("symbol-autocomplete-input").fill("KRSYN.IS");
    await page.getByTestId("trade-entry-qty").fill("5");
    await page.getByTestId("trade-entry-price").fill("130.00");
    await page.getByTestId("trade-entry-fee").fill("0");
    await page.getByTestId("trade-entry-submit").click();
    await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();

    // 3. Satış: 6 × 150,00, komisyon 0
    await openTradeForm();
    await page.getByTestId("trade-side-sell").click();
    const sellSelect = page.getByTestId("trade-sell-holding-select");
    const optionValue = await sellSelect.locator("option", { hasText: "KRSYN.IS" }).getAttribute("value");
    expect(optionValue).toBeTruthy();
    await sellSelect.selectOption(optionValue!);
    await page.getByTestId("trade-entry-qty").fill("6");
    await page.getByTestId("trade-entry-price").fill("150.00");
    await page.getByTestId("trade-entry-fee").fill("0");
    await page.getByTestId("trade-entry-submit").click();
    await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();

    // Varlıklarım -> KRSYN.IS detayını aç
    await openTab(page, "Varlıklarım");
    await page.locator('[data-testid^="category-group-toggle-"]').first().click();
    const row = page.locator('[data-symbol="KRSYN.IS"]').first();
    await expect(row).toBeVisible();
    await row.click();

    const detailGrid = page.getByTestId("holding-detail-summary-grid");
    await expect(detailGrid).toBeVisible();
    await expectExactFieldText(page.getByTestId("detail-quantity"), "9");
    await expectExactFieldText(page.getByTestId("detail-wac-try"), "110,00 TL");
    await expect(detailGrid).toContainText("Ortalama Maliyet");
    await expectExactFieldText(page.getByTestId("detail-realized-pnl"), "240,00 TL");
    // 990,00 = Güncel Değer (900,00) - Toplam K/Z (-90,00); ilk alıştaki 100,00 TL birim fiyatla 9 × 100,00 = 900,00 TL
    await expectExactFieldText(detailSummaryValue(page, "Güncel Değer"), "900,00 TL");
    await expectExactFieldText(detailSummaryValue(page, "Toplam K/Z"), "-90,00 TL");

    // Gizlilik modu açılınca tüm tutarlar **** olur ve açık değerler görünmez
    await page.keyboard.press("Escape");
    await page.getByTestId("privacy-toggle-button").first().click();
    await row.click();
    await expectExactFieldText(page.getByTestId("detail-wac-try"), "****");
    await expectExactFieldText(page.getByTestId("detail-realized-pnl"), "****");
    await expectExactFieldText(detailSummaryValue(page, "Güncel Değer"), "****");
    await expectExactFieldText(detailSummaryValue(page, "Toplam K/Z"), "****");
    await expect(detailGrid).not.toContainText("900,00");
    await expect(detailGrid).not.toContainText("-90,00");
    await expect(detailGrid).not.toContainText("110,00");
    await expectNoHorizontalOverflow(page);
  });

  test("H5: Özet kartları ve bağlantıları doğru sekme/modalı açar ve aynı rakamı gösterir", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const seed = {
      ...buildH1SeedState(FIXED_MONTH),
      holdings: [
        {
          id: "h-qa1-krsyn",
          symbol: "KRSYN.IS",
          name: "Sentetik Hisse",
          assetClass: "BIST",
          currency: "TRY",
          quantity: "10",
          costTry: "1000.00",
          marketValueTry: "1000.00",
          averageCostTry: "100.00",
          tradeDate: `${FIXED_MONTH}-01`,
          fxAtTradeDate: "36.00",
          costUsdHistorical: "27.78",
        },
      ],
      debts: [
        {
          id: "d-qa1-kart",
          title: "Sentetik Kart",
          kind: "credit_card",
          currency: "TRY",
          remainingAmount: "1000.00",
          includeInNetWorth: true,
          autoPayEnabled: false,
          autoPostToCashflow: false,
          processedMonths: [],
          status: "active",
          dueDay: 20,
          firstDueDate: `${FIXED_MONTH}-20`,
        },
      ],
    };
    await seedAppState(page, seed, "__kr_e2e_qa1_h5__");

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("financial-xray-card")).toBeVisible();

    // 1. Varlık ekle butonu -> Trade sheet
    await page.getByTestId("overview-add-asset-btn").click();
    await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
    await page.keyboard.press("Escape");

    // 2. Varlıklarımı gör -> Varlıklarım sekmesi, pozisyon sayısı 1 ve KRSYN.IS görünür
    await page.getByTestId("overview-go-portfolio-btn").click();
    await expect(page.getByTestId("portfolio-position-count")).toHaveAttribute("data-count", "1");
    await page.locator('[data-testid^="category-group-toggle-"]').first().click();
    await expect(page.locator('[data-symbol="KRSYN.IS"]').first()).toBeVisible();
    await openTab(page, "Özet");

    // 3. Pusula FIRE bağlantısı -> Bütçe & Hedef sekmesini açar (varsayılan Bütçe alt sekmesinde kalır; Hedef alt sekmesi ayrıca seçilir)
    await page.getByTestId("overview-open-fire-link").click();
    await expect(page.getByTestId("budget-goal-tabs")).toBeVisible();
    await expect(page.getByTestId("monthly-budget-header")).toBeVisible();
    await expect(page.getByTestId("fire-milestones-card")).toHaveCount(0);
    await page.getByTestId("goal-subtab-btn").click();
    await expect(page.getByTestId("fire-milestones-card")).toBeVisible();
    await openTab(page, "Özet");

    // 4. Borç kartı bağlantısı -> Bütçe & Hedef sekmesi ve aynı borç (1.000,00 TL)
    await expectExactFieldText(page.getByTestId("overview-debt-total"), "1.000,00 TL");
    await page.getByTestId("overview-debt-go-debts").click();
    const debtRow = page.locator('[data-testid^="debt-row-"]', { hasText: "Sentetik Kart" }).first();
    await expectExactFieldText(debtRow.locator("p strong").first(), "1.000,00 TL");
    await openTab(page, "Özet");

    // 5. Dağılım kartı bağlantısı -> Varlıklarım sekmesi, pozisyon sayısı 1 ve KRSYN.IS görünür
    await page.getByTestId("overview-allocation-go-portfolio").click();
    await expect(page.getByTestId("portfolio-position-count")).toHaveAttribute("data-count", "1");
    await page.locator('[data-testid^="category-group-toggle-"]').first().click();
    await expect(page.locator('[data-symbol="KRSYN.IS"]').first()).toBeVisible();
    await openTab(page, "Özet");

    // 6. Son işlemler tümünü gör -> Bütçe & Hedef sekmesi, Aralık 2026 ve gelir 45.000,00 TL
    await page.getByTestId("recent-records-see-all").click();
    await expect(page.getByTestId("budget-month-picker")).toHaveValue(FIXED_MONTH);
    await expectExactFieldText(budgetMetricValue(page, "Gelir"), "45.000,00 TL");
    await expectNoHorizontalOverflow(page);
  });
});
