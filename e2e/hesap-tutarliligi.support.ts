import { expect, type Locator, type Page } from "@playwright/test";
import { PRIVACY_STORAGE_KEY } from "../src/components/privacy/PrivacyProvider";

export const FIXED_NOW = new Date("2026-12-15T12:00:00+03:00");
export const FIXED_MONTH = "2026-12";

export async function installFixedClockAndRoutes(page: Page) {
  await page.clock.install({ time: FIXED_NOW });
  const nowIso = FIXED_NOW.toISOString();

  await page.route("**/api/market-prices**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === "GET" && u.pathname === "/api/market-prices" && u.search === "") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          fx: { usdTry: "36.00", eurTry: "39.00", asOf: nowIso },
          assets: [],
          updatedAt: nowIso,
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

export async function seedAppState(page: Page, state: Record<string, unknown>, seedTag: string) {
  await page.addInitScript(
    ({ rawState, privacyStorageKey, tag }) => {
      if (window.sessionStorage.getItem(tag)) return;
      window.sessionStorage.setItem(tag, "1");
      window.localStorage.setItem("kendi_rotan_state_v1", rawState);
      window.localStorage.removeItem(privacyStorageKey);
      window.localStorage.removeItem("kendi_rotan_active_tab");
    },
    {
      rawState: JSON.stringify(state),
      privacyStorageKey: PRIVACY_STORAGE_KEY,
      tag: seedTag,
    },
  );
}

export function buildH1SeedState(month = FIXED_MONTH) {
  return {
    version: 1,
    isDemoData: false,
    usdTryRate: "36.00",
    eurTryRate: "39.00",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [],
    dividends: [],
    debts: [],
    termDeposits: [],
    cashflows: [
      {
        id: "cf-qa1-maas",
        flowType: "FIXED_INCOME",
        category: "SALARY",
        amount: "45000.00",
        currency: "TRY",
        flowDate: `${month}-05`,
        isRecurring: false,
        note: "Maaş",
      },
      {
        id: "cf-qa1-kira",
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
        id: "tpl-qa1-kira",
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

export function buildEmptyCleanState() {
  return {
    version: 1,
    isDemoData: false,
    usdTryRate: "36.00",
    eurTryRate: "39.00",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [],
    dividends: [],
    debts: [],
    termDeposits: [],
    cashflows: [],
    recurringTemplates: [],
    fireSettings: {
      annualExpense: "360000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

export async function openTab(page: Page, label: "Özet" | "Varlıklarım" | "Bütçe & Hedef" | "Ayarlar") {
  await page.getByRole("button", { name: label, exact: true }).first().click();
}

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
}

export async function addMarketExpenseViaUi(page: Page) {
  await openTab(page, "Bütçe & Hedef");
  await expect(page.getByTestId("monthly-budget-header")).toBeVisible();
  await page.getByTestId("budget-add-cashflow-btn").click();
  await page.getByTestId("cashflow-quick-expense-btn").click();
  await page.getByTestId("cashflow-amount-input").fill("2500.50");
  await page.getByTestId("cashflow-category-select").selectOption("FOOD");
  await page.getByTestId("cashflow-date-input").fill(`${FIXED_MONTH}-15`);
  await page.getByTestId("cashflow-note-input").fill("Market");
  await page.getByTestId("cashflow-submit-btn").click();
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Finansal değer, yüzde veya maske (****) için alan bazlı tam metin eşleşmesi.
 * Alt dize eşleşmesini (ör. "240,00 TL" ⊂ "-240,00 TL", "9" ⊂ "19") engeller.
 */
export async function expectExactFieldText(locator: Locator, expected: string) {
  await expect(locator).toHaveText(expected);
}

/**
 * Testid'i olmayan kapsayıcılarda önünde ve arkasında rakam, nokta, virgül veya
 * eksi (-, −) bulunmayan sınırlı metin eşleşmesi.
 */
export async function expectBoundedText(locator: Locator, expected: string) {
  const pattern = new RegExp(`(^|[^0-9.,\\-\u2212])${escapeRegExp(expected)}($|[^0-9.,\\-\u2212])`);
  await expect(locator).toHaveText(pattern);
}

export function budgetMetricValue(page: Page, label: string): Locator {
  return page
    .getByTestId("monthly-budget-header")
    .locator("div.rounded-md", {
      has: page.locator("p", { hasText: new RegExp(`^${escapeRegExp(label)}$`) }),
    })
    .locator("p")
    .nth(1);
}

export function xrayStatValue(page: Page, label: string): Locator {
  return page
    .getByTestId("financial-xray-card")
    .locator(".kr-month-stat", {
      has: page.locator(".kr-month-stat-label", { hasText: new RegExp(`^${escapeRegExp(label)}$`) }),
    })
    .locator(".kr-month-stat-value");
}

export function detailSummaryValue(page: Page, label: string): Locator {
  return page
    .getByTestId("holding-detail-summary-grid")
    .locator("div.rounded-md", {
      has: page.locator("p", { hasText: new RegExp(`^${escapeRegExp(label)}$`) }),
    })
    .locator("p")
    .nth(1);
}
