import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const KANIT_DIR = path.join(process.cwd(), ".work", "kanit", "kr03-a-02b");

async function installMarketRoutes(page: Page) {
  const now = new Date().toISOString();
  await page.route("**/api/market-prices**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === "GET" && u.pathname === "/api/market-prices" && u.search === "") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          fx: { usdTry: "36.00", eurTry: "39.00", asOf: now },
          assets: [],
          updatedAt: now,
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ found: false, points: [], changes: {} }),
    });
  });
}

async function openTab(page: Page, label: "Özet" | "Varlıklarım" | "Bütçe & Hedef" | "Ayarlar") {
  await page.getByRole("button", { name: label, exact: true }).first().click();
}

const SEED_STATE_FOR_PANELS = {
  version: 1,
  deviceId: "11111111-1111-4111-8111-111111111111",
  vaultVersion: 0,
  displayCurrency: "TRY",
  usdTryRate: "36.00",
  holdings: [
    { id: "h-seed-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1", marketValueTry: "120000", costTry: "120000", portfolioId: "portfolio-default" },
    { id: "h-seed-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY", quantity: "1000", marketValueTry: "320000", costTry: "250000", portfolioId: "portfolio-default" },
    { id: "h-seed-3", symbol: "AFT", name: "Ak Portföy Yeni Teknolojiler", assetClass: "FUND", subType: "MENKUL_KIYMET", currency: "TRY", quantity: "500", marketValueTry: "210000", costTry: "180000", portfolioId: "portfolio-default" },
    { id: "h-seed-4", symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "US_EQUITY", currency: "USD", quantity: "12", marketValueTry: "600000", costTry: "510000", portfolioId: "portfolio-default" },
  ],
  cashflows: [
    { id: "cf-seed-1", flowType: "INCOME", category: "SALARY", amount: "85000", currency: "TRY", flowDate: `${new Date().toISOString().slice(0, 7)}-15`, isRecurring: true },
  ],
  netWorthSnapshots: [],
  fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
};

test.describe("KR03-A-02B — Özet Pano, Taşıma ve Çapraz Tutarlılık", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    fs.mkdirSync(KANIT_DIR, { recursive: true });
    await installMarketRoutes(page);
    await page.addInitScript((seed) => {
      if (!window.localStorage.getItem("kendi_rotan_state_v1")) {
        window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(seed));
      }
    }, SEED_STATE_FOR_PANELS);
  });

  test("T3/T4/T4b/T6: Özet pano sırası, Varlıklarım Performans taşıması, Bütçe/Borç çapraz tutarlılığı ve Benchmark açılır bölümü", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("financial-xray-card")).toBeVisible();

    // T3: Özet'te taşınan 4 kart yok, yeni pano kartları var
    await expect(page.getByTestId("overview-primary-visuals")).toHaveCount(0);
    await expect(page.getByTestId("overview-performance-inflation-card")).toHaveCount(0);
    await expect(page.getByTestId("asset-allocation-card")).toHaveCount(0);
    await expect(page.getByTestId("portfolio-benchmark-compare-card")).toHaveCount(0);

    await expect(page.getByTestId("overview-compass-card")).toBeVisible();
    await expect(page.getByTestId("overview-month-card")).toHaveCount(0);
    await expect(page.getByTestId("overview-debt-card")).toBeVisible();
    await expect(page.getByTestId("overview-recent-records-card")).toBeVisible();
    await expect(page.getByTestId("overview-allocation-card")).toBeVisible();

    // Demo veride borç yoksa Bütçe & Hedef'ten 1 borç ekle
    if ((await page.getByTestId("overview-debt-empty").count()) > 0) {
      await page.getByTestId("overview-debt-go-debts").click();
      await page.getByTestId("debt-add-btn").click();
      await page.getByTestId("debt-title-input").fill("Örnek Taksit");
      await page.getByTestId("debt-kind-select").selectOption("installment");
      await page.getByTestId("debt-remaining-input").fill("58950");
      await page.getByTestId("debt-remaining-installments-input").fill("6");
      await page.getByTestId("debt-save-btn").click();
      await openTab(page, "Özet");
    }

    await expect(page.getByTestId("overview-debt-total")).toBeVisible();

    // Görsel kanıt: 1440 koyu & açık
    await page.screenshot({ path: path.join(KANIT_DIR, "ozet-1440-dark.png"), fullPage: true });
    await page.evaluate(() => window.localStorage.setItem("kendi_rotan_theme", "light"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("overview-debt-card")).toBeVisible();
    await page.screenshot({ path: path.join(KANIT_DIR, "ozet-1440-light.png"), fullPage: true });
    await page.evaluate(() => window.localStorage.setItem("kendi_rotan_theme", "dark"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("overview-debt-card")).toBeVisible();

    // T4 & T4b: Özet değerlerini oku
    const ozetDebtTotal = (await page.getByTestId("overview-debt-total").innerText()).trim();
    const firstRecentItem = page.locator('[data-testid^="recent-record-item-"]').first();
    const firstRecentTitle = (await firstRecentItem.locator("p").first().innerText()).trim();

    // Bütçe & Hedef'e git
    await page.getByTestId("recent-records-see-all").click();
    await expect(page.getByTestId("monthly-budget-header")).toBeVisible();

    const debtTotalText = (
      await page.getByTestId("debt-section").locator('p:has-text("Kalan Toplam Borç") + p').first().innerText()
    ).trim();
    expect(debtTotalText).toBe(ozetDebtTotal);

    // T4b: Bütçe listesinde Özet'teki ilk kaydın başlığı görünür
    await expect(page.getByTestId("budget-unified-list-card")).toContainText(firstRecentTitle);

    // T3 & T6: Varlıklarım sekmesinde Performans bölümü, sabit değer eşitliği ve Benchmark açılır bölümü
    await openTab(page, "Varlıklarım");
    await expect(page.getByTestId("portfolio-performance-section")).toBeVisible();
    await expect(page.getByTestId("overview-primary-visuals")).toBeVisible();
    await expect(page.getByTestId("portfolio-benchmark-compare-card")).toBeVisible();
    await expect(page.getByTestId("overview-performance-inflation-card")).toBeVisible();
    await expect(page.getByTestId("asset-allocation-card")).toBeVisible();

    // T3 alan bazlı sabit değer eşitliği (main b59190d Özet kanıtı ile birebir)
    const perfSection = page.getByTestId("portfolio-performance-section");
    const primaryVisuals = perfSection.getByTestId("overview-primary-visuals");
    await expect(primaryVisuals.getByTestId("chart-active-price")).toContainText("1.250.000,00 TL");
    await expect(primaryVisuals.getByTestId("chart-period-min")).toContainText("1.250.000,00 TL");
    await expect(primaryVisuals.getByTestId("chart-period-max")).toContainText("1.250.000,00 TL");
    await expect(
      perfSection.getByTestId("portfolio-benchmark-compare-card").getByTestId("benchmark-empty-state"),
    ).toContainText("Kıyaslama için en az 2 günlük");
    await expect(perfSection.getByTestId("inflation-real-gap-value")).toContainText("+190.000,00 TL");
    const allocationCard = perfSection.getByTestId("asset-allocation-card");
    for (const amount of ["600.000,00 TL", "320.000,00 TL", "210.000,00 TL", "120.000,00 TL"]) {
      await expect(allocationCard).toContainText(amount);
    }

    await page.screenshot({
      path: path.join(KANIT_DIR, "varliklarim-performans-1440-dark.png"),
      fullPage: true,
    });

    const toggleBtn = page.getByTestId("benchmark-toggle-selectors");
    await expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("benchmark-selectors-panel")).toHaveCount(0);
    await expect(page.getByTestId("benchmark-active-meta")).toContainText("Altın");
    await page.getByTestId("benchmark-range-1A").click();
    await expect(page.getByTestId("benchmark-range-1A")).toHaveAttribute("aria-pressed", "true");

    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("benchmark-selectors-panel")).toBeVisible();
    await page.getByTestId("benchmark-chip-BTC").click();
    await expect(page.getByTestId("benchmark-chip-BTC")).toHaveAttribute("aria-pressed", "true");
    await toggleBtn.click();
    await expect(page.getByTestId("benchmark-active-meta")).toContainText("BTC");
  });

  test("T5: Gizlilik maskeleme, gezinme, mobil geri tuşu, F5 kalıcılığı ve boş durum kanıtları", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    await page.addInitScript(() => {
      Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("overview-debt-card")).toBeVisible();

    await page.getByTestId("overview-debt-go-debts").click();
    await page.getByTestId("debt-add-btn").click();
    await page.getByTestId("debt-title-input").fill("Örnek Taksit");
    await page.getByTestId("debt-kind-select").selectOption("installment");
    await page.getByTestId("debt-remaining-input").fill("58950");
    await page.getByTestId("debt-remaining-installments-input").fill("6");
    await page.getByTestId("debt-save-btn").click();
    await openTab(page, "Özet");

    // Gizlilik modu
    await page.getByRole("button", { name: /Gizlilik modunu aç/i }).click();
    await expect(page.getByTestId("overview-debt-total")).toHaveText("****");
    await expect(page.getByTestId("overview-debt-monthly")).toHaveText("****");
    await page.screenshot({ path: path.join(KANIT_DIR, "ozet-1440-gizlilik.png"), fullPage: true });

    await page.getByRole("button", { name: /Gizlilik modunu kapat/i }).click();

    // Mobil 390x844 görünüm + Android geri tuşu + F5 kalıcılığı
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(KANIT_DIR, "ozet-390-dark.png"), fullPage: true });

    await page.getByTestId("overview-allocation-go-portfolio").click();
    await expect(page.getByTestId("portfolio-performance-section")).toBeVisible();
    await page.screenshot({
      path: path.join(KANIT_DIR, "varliklarim-performans-390-dark.png"),
      fullPage: true,
    });
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
    await expect(page.getByTestId("overview-debt-card")).toBeVisible();

    await page.getByTestId("overview-debt-go-debts").click();
    await expect(page.getByTestId("debt-section")).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("debt-section")).toBeVisible();

    // Boş veri durumu kanıtı (yeni boş bağlamda açılış doğrudan boş Özet gösterir)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      window.localStorage.setItem(
        "kendi_rotan_state_v1",
        JSON.stringify({
          version: 1, deviceId: "11111111-1111-4111-8111-111111111111", vaultVersion: 0,
          displayCurrency: "TRY", usdTryRate: "36.00", holdings: [], cashflows: [], netWorthSnapshots: [],
          fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
        }),
      );
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openTab(page, "Özet");
    await expect(page.getByTestId("overview-debt-empty")).toBeVisible();
    await expect(page.getByTestId("overview-allocation-empty")).toBeVisible();
    await page.screenshot({ path: path.join(KANIT_DIR, "ozet-1440-bos.png"), fullPage: true });
    await openTab(page, "Varlıklarım");
    await expect(page.getByTestId("asset-allocation-empty")).toBeVisible();
  });
});
