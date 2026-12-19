import { expect, test, type Page } from "@playwright/test";
import { PRIVACY_STORAGE_KEY } from "../src/components/privacy/PrivacyProvider";

function buildT1SeedState(month: string) {
  return {
    version: 1,
    isDemoData: false,
    usdTryRate: "36.00",
    eurTryRate: "39.00",
    holdings: [],
    dividends: [],
    debts: [],
    termDeposits: [],
    cashflows: [
      {
        id: "cf-t1-maas",
        flowType: "FIXED_INCOME",
        category: "SALARY",
        amount: "45000.00",
        currency: "TRY",
        flowDate: `${month}-05`,
        isRecurring: false,
        note: "Maaş",
      },
      {
        id: "cf-t1-kira",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount: "18000.00",
        currency: "TRY",
        flowDate: `${month}-01`,
        isRecurring: true,
        note: "Kira",
      },
    ],
    recurringTemplates: [
      {
        id: "tpl-t1-kira",
        title: "Kira",
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        currency: "TRY",
        dayOfMonth: 1,
        startMonth: month,
        endMonth: null,
        note: "Kira",
        revisions: [{ effectiveFromMonth: month, amount: "18000.00" }],
        active: true,
      },
    ],
    fireSettings: {
      annualExpense: "360000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
    besSettings: {
      tenureYears: "4",
      isRetired: false,
      annualGrossMinimumWage: "396360",
    },
  };
}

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

async function openTab(page: Page, label: "Özet" | "Bütçe & Hedef") {
  await page.getByRole("button", { name: label, exact: true }).first().click();
}

async function verifyCrossSurfaceParity(page: Page) {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const seed = buildT1SeedState(month);

  await page.addInitScript(
    ({ rawState, privacyStorageKey }) => {
      if (window.sessionStorage.getItem("__kr_e2e_t8_seeded__")) return;
      window.sessionStorage.setItem("__kr_e2e_t8_seeded__", "1");
      window.localStorage.setItem("kendi_rotan_state_v1", rawState);
      window.localStorage.removeItem(privacyStorageKey);
      window.localStorage.removeItem("kendi_rotan_active_tab");
    },
    { rawState: JSON.stringify(seed), privacyStorageKey: PRIVACY_STORAGE_KEY },
  );

  await page.goto("/", { waitUntil: "domcontentloaded" });
  const hero = page.getByTestId("financial-xray-card");
  await expect(hero).toBeVisible();

  // 1. Özet hero aylık net = 27.000,00 TL
  await expect(hero).toContainText("27.000,00 TL");
  await expect(hero).toContainText("%60,00");

  // 2. Son işlemler'de Aralık/aktif ay kirası tam 1 kez görünür
  const recentCard = page.getByTestId("overview-recent-records-card");
  await expect(recentCard).toBeVisible();
  const kiraRows = recentCard.locator("li", { hasText: "Kira" });
  await expect(kiraRows).toHaveCount(1);

  // Yatay taşma yok
  const overflowOverview = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowOverview).toBe(false);

  // 3. Bütçe net = 27.000,00 TL (Özet hero ile eşit)
  await openTab(page, "Bütçe & Hedef");
  const budgetHeader = page.getByTestId("monthly-budget-header");
  await expect(budgetHeader).toBeVisible();
  await expect(budgetHeader).toContainText("45.000,00 TL");
  await expect(budgetHeader).toContainText("18.000,00 TL");
  await expect(budgetHeader).toContainText("27.000,00 TL");

  // 4. FIRE kartı 27.000,00 TL aylık katkı ile hesaplanır (0 portföy, 9M hedef, %5 reel, 27k/ay -> ~17-18 yıl)
  await page.getByTestId("goal-subtab-btn").click();
  await expect(page.getByTestId("fire-milestones-card")).toBeVisible();
  const horizonText = (await page.getByTestId("fire-whatif-horizon").innerText()).trim();
  // 27.000,00 TL/ay ile 9.000.000 TL hedefe 17 Yıl 7 Ay'da ulaşılır (9.000 TL olsaydı >30 yıl olurdu)
  expect(horizonText).toContain("17 Yıl 7 Ay");

  // 5. Gizlilik modu: **** maskeleme + F5 sonrası **** kalıcılığı
  await page.getByTestId("privacy-toggle-button").first().click();
  await openTab(page, "Özet");
  await expect(hero).toContainText("****");
  await expect(hero).not.toContainText("27.000,00");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(hero).toBeVisible();
  await expect(hero).toContainText("****");
  await expect(hero).not.toContainText("27.000,00");

  // 6. Gizlilik kapat + F5 sonrası Özet = Bütçe = 27.000,00 TL ve Kira 1 kez
  await page.getByTestId("privacy-toggle-button").first().click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(hero).toBeVisible();
  await expect(hero).toContainText("27.000,00 TL");
  await expect(recentCard.locator("li", { hasText: "Kira" })).toHaveCount(1);
  await openTab(page, "Bütçe & Hedef");
  await expect(page.getByTestId("monthly-budget-header")).toContainText("27.000,00 TL");
}

test.describe("KR-FIN-AY-01 T8 — Yüzeyler Arası Aylık Net Tutarlılığı", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    await installMarketRoutes(page);
  });

  test("Özet hero, Bütçe, Son işlemler, FIRE, Gizlilik ve F5 tutarlı (390×844 ve 1440×900)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await verifyCrossSurfaceParity(page);
  });

  test("T10: İki YouTube şablonu + arka arkaya iki Telefon 450,00 gideri uyarısız eklenir ve 1.159,98 TL verir", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;

    const seed = {
      ...buildT1SeedState(month),
      cashflows: [],
      recurringTemplates: [
        {
          id: "tpl-t10-yt-1",
          title: "YouTube",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          currency: "TRY",
          dayOfMonth: 1,
          startMonth: prevMonth,
          endMonth: null,
          note: "YouTube",
          revisions: [{ effectiveFromMonth: prevMonth, amount: "129.99" }],
          active: true,
        },
        {
          id: "tpl-t10-yt-2",
          title: "YouTube",
          flowType: "FIXED_EXPENSE",
          category: "HOUSING",
          currency: "TRY",
          dayOfMonth: 1,
          startMonth: prevMonth,
          endMonth: null,
          note: "YouTube",
          revisions: [{ effectiveFromMonth: prevMonth, amount: "129.99" }],
          active: true,
        },
      ],
    };

    await page.addInitScript(
      ({ rawState, privacyStorageKey }) => {
        if (window.sessionStorage.getItem("__kr_e2e_t10_seeded__")) return;
        window.sessionStorage.setItem("__kr_e2e_t10_seeded__", "1");
        window.localStorage.setItem("kendi_rotan_state_v1", rawState);
        window.localStorage.removeItem(privacyStorageKey);
        window.localStorage.removeItem("kendi_rotan_active_tab");
      },
      { rawState: JSON.stringify(seed), privacyStorageKey: PRIVACY_STORAGE_KEY },
    );

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openTab(page, "Bütçe & Hedef");
    const budgetHeader = page.getByTestId("monthly-budget-header");
    await expect(budgetHeader).toBeVisible();
    await expect(budgetHeader).toContainText("259,98 TL");

    for (let i = 0; i < 2; i += 1) {
      await page.getByTestId("budget-add-cashflow-btn").click();
      await page.getByTestId("cashflow-amount-input").fill("450,00");
      await page.getByTestId("cashflow-note-input").fill("Telefon");
      await page.getByTestId("cashflow-submit-btn").click();
      await expect(page.getByTestId("cashflow-submit-btn")).toHaveCount(0);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
    }

    await expect(budgetHeader).toContainText("1.159,98 TL");
    const listCard = page.getByTestId("budget-unified-list-card");
    const telefonRows = listCard.locator("li", { hasText: "Telefon" });
    await expect(telefonRows).toHaveCount(2);
  });

  for (const vp of [
    { name: "390x844", width: 390, height: 844 },
    { name: "1440x900", width: 1440, height: 900 },
  ]) {
    test(`EK4 · okunamayan yerel kayıtta koruma kilidi uyarısı taşmadan görünür ve kayıt korunur (${vp.name})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const now = new Date();
      const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const corruptRaw = JSON.stringify({
        ...buildT1SeedState(month),
        cashflows: [
          {
            id: "cf-corrupt-1",
            flowType: "FIXED_EXPENSE",
            category: "HOUSING",
            amount: "18000.00",
            currency: "TRY",
            flowDate: `${month}-05`,
            isRecurring: "false",
          },
        ],
        recurringTemplates: [],
      });

      await page.addInitScript(
        ({ rawState, privacyStorageKey }) => {
          if (window.sessionStorage.getItem("__kr_e2e_ek4_seeded__")) return;
          window.sessionStorage.setItem("__kr_e2e_ek4_seeded__", "1");
          window.localStorage.setItem("kendi_rotan_state_v1", rawState);
          window.localStorage.removeItem(privacyStorageKey);
          window.localStorage.removeItem("kendi_rotan_active_tab");
        },
        { rawState: corruptRaw, privacyStorageKey: PRIVACY_STORAGE_KEY },
      );

      await page.goto("/", { waitUntil: "domcontentloaded" });
      const banner = page.getByTestId("storage-protection-banner");
      await expect(banner).toBeVisible();
      await expect(banner).toContainText("Kayıtlı verileriniz okunamadı ve korunuyor.");

      const overflowAndRaw = await page.evaluate(() => ({
        docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        storedRaw: window.localStorage.getItem("kendi_rotan_state_v1"),
      }));
      expect(overflowAndRaw.docOverflow).toBe(false);
      expect(overflowAndRaw.storedRaw).toBe(corruptRaw);
    });
  }
});
