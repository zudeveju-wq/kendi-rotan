import { expect, test, type Page } from "@playwright/test";

const STORAGE_KEY = "kendi_rotan_state_v1";
const LATEST_BUILD_KEY = "kr_latest_build_v1";

test.use({ serviceWorkers: "block" });

function makeSeedState() {
  return {
    version: 1,
    deviceId: "88888888-8888-4888-8888-888888888888",
    vaultVersion: 0,
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy", portfolioType: "genel" }],
    holdings: [],
    cashflows: [
      {
        id: "cf-seed-1",
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "150.00",
        currency: "TRY",
        flowDate: "2026-12-20",
        note: "Başlangıç gideri",
      },
    ],
    recurringTemplates: [],
    netWorthSnapshots: [],
    customCashflowCategories: [],
    fireSettings: {
      annualExpense: "360000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

async function stubMarketRoutes(page: Page) {
  await page.route("**/api/market-prices**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        prices: {},
        usdTryRate: "36.00",
        eurTryRate: "39.00",
        updatedAt: "2026-12-20T09:00:00.000Z",
      }),
    }),
  );
}

async function seedPage(page: Page) {
  await stubMarketRoutes(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(
    ([key, val]) => {
      window.localStorage.setItem(key, val);
    },
    [STORAGE_KEY, JSON.stringify(makeSeedState())],
  );
  await page.reload({ waitUntil: "domcontentloaded" });
}

async function openBudgetAndCashflowSheet(page: Page) {
  const tab = page.getByRole("tab", { name: /Bütçe/i }).first();
  if (await tab.isVisible().catch(() => false)) {
    await tab.click();
  } else {
    await page.getByRole("button", { name: /Bütçe/i }).first().click();
  }
  await expect(page.getByTestId("budget-add-cashflow-btn")).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("budget-add-cashflow-btn").click();
  await expect(page.getByTestId("cashflow-add-sheet")).toBeVisible({ timeout: 10_000 });
}

// Görünüm alanı Playwright projelerinden gelir (mobile-390x844 ve desktop-1440x900).
test.describe("KR-PWA-SURUM-01 · Yeni surum algilama E2E", () => {
  test("(a) Eski sekmede bant gorunur, gider ekleme depoyu degistirmez; F5 sonrasi bant kalkar ve ekleme calisir", async ({
    page,
  }) => {
    await page.route("**/api/version", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({ buildId: "stale999" }),
      });
    });

    await seedPage(page);

    const banner = page.getByTestId("version-update-banner");
    await expect(banner).toBeVisible({ timeout: 10_000 });
    await expect(banner).toHaveAttribute("role", "status");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);

    const rawBefore = await page.evaluate((k) => window.localStorage.getItem(k), STORAGE_KEY);

    await openBudgetAndCashflowSheet(page);
    await page.getByTestId("cashflow-amount-input").fill("425");
    await page.getByTestId("cashflow-submit-btn").click();

    // Form kapanmaz ve depo degismez
    await expect(page.getByTestId("cashflow-add-sheet")).toBeVisible();
    const rawAfterBlocked = await page.evaluate((k) => window.localStorage.getItem(k), STORAGE_KEY);
    expect(rawAfterBlocked).toBe(rawBefore);

    // Rota kaldirilir, F5 sonrasi guncel surumde bant yok ve ekleme calisir
    await page.unroute("**/api/version");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("version-update-banner")).toHaveCount(0);

    await openBudgetAndCashflowSheet(page);
    await page.getByTestId("cashflow-amount-input").fill("425");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect(page.getByTestId("cashflow-add-sheet")).toHaveCount(0);

    const rawAfterFresh = await page.evaluate((k) => window.localStorage.getItem(k), STORAGE_KEY);
    expect(rawAfterFresh).not.toBe(rawBefore);
    expect(rawAfterFresh).toContain("425");
  });

  test("(b) A ve B ayni baglam: B kr_latest_build_v1 yazinca A'da bant gorunur ve gizlilikte **** korunur", async ({
    page,
    context,
  }) => {
    const pageA = page;
    await seedPage(pageA);
    await expect(pageA.getByTestId("version-update-banner")).toHaveCount(0);

    const privacyBtn = pageA.getByTestId("privacy-toggle-button");
    if (await privacyBtn.isVisible().catch(() => false)) {
      await privacyBtn.click();
      await expect(pageA.locator("html")).toHaveAttribute("data-privacy", "1");
    }

    const pageB = await context.newPage();
    await stubMarketRoutes(pageB);
    await pageB.goto("/", { waitUntil: "domcontentloaded" });
    await pageB.evaluate(
      ([k, v]) => {
        window.localStorage.setItem(k, v);
      },
      [LATEST_BUILD_KEY, JSON.stringify({ buildId: "newTab88", requestedAt: Date.now() + 60_000 })],
    );

    const bannerA = pageA.getByTestId("version-update-banner");
    await expect(bannerA).toBeVisible({ timeout: 10_000 });
    await expect(bannerA).not.toContainText(/[₺$€]\s?\d/);
    await pageB.close();
  });

  test("(c) A'da nakit formu acikken eski surum algilaninca form acik kalir ve otomatik yenileme olmaz", async ({
    page,
    context,
  }) => {
    await seedPage(page);
    await openBudgetAndCashflowSheet(page);
    await page.getByTestId("cashflow-amount-input").fill("310");

    const pageB = await context.newPage();
    await stubMarketRoutes(pageB);
    await pageB.goto("/", { waitUntil: "domcontentloaded" });
    await pageB.evaluate(
      ([k, v]) => {
        window.localStorage.setItem(k, v);
      },
      [LATEST_BUILD_KEY, JSON.stringify({ buildId: "staleC99", requestedAt: Date.now() + 60_000 })],
    );
    await pageB.close();

    await expect(page.getByTestId("version-update-banner")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("cashflow-add-sheet")).toBeVisible();
    await expect(page.getByTestId("cashflow-amount-input")).toHaveValue("310");
  });

  test("(d) BM-1: Bozuk kayit + eski surum kaydi ile acilista sunucu=kendi ise bant gorunmez", async ({
    page,
  }) => {
    await stubMarketRoutes(page);
    await page.addInitScript(
      ([stateKey, buildKey, buildVal]) => {
        window.localStorage.setItem(stateKey, "{bozuk-json");
        window.localStorage.setItem(buildKey, buildVal);
      },
      [
        STORAGE_KEY,
        LATEST_BUILD_KEY,
        JSON.stringify({ buildId: "old999", requestedAt: Date.now() - 60_000 }),
      ],
    );
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("storage-protection-banner")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("version-update-banner")).toHaveCount(0);
  });
});
