import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SHOT_DIR = path.resolve(process.cwd(), ".work", "demo-02");
const STATE_KEY = "kendi_rotan_state_v1";
const THEME_KEY = "kendi_rotan_theme";
const FILE_EXPORT_KEY = "kendi_rotan_last_file_export_at_v1";

function makeState(opts: { hasHoldings: boolean; hasCashflows: boolean }) {
  return {
    version: 1,
    deviceId: "11111111-1111-4111-8111-111111111111",
    vaultVersion: 1,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    holdings: opts.hasHoldings
      ? [
          {
            id: "h-1",
            symbol: "THYAO",
            name: "Türk Hava Yolları",
            assetClass: "BIST",
            currency: "TRY",
            quantity: "10",
            marketValueTry: "3000.00",
            costTry: "2500.00",
          },
        ]
      : [],
    cashflows: opts.hasCashflows
      ? [
          {
            id: "cf-1",
            flowType: "income",
            category: "salary",
            amount: "50000.00",
            currency: "TRY",
            flowDate: "2026-12-01",
            isRecurring: false,
            note: "Maaş",
          },
        ]
      : [],
    recurringTemplates: [],
    customCashflowCategories: [],
    dividends: [],
    besContracts: [],
    besPendingContributions: [],
    termDeposits: [],
    debts: [],
    includeDebtsInNetWorth: true,
    netWorthSnapshots: [],
    quickEntries: [],
    fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
  };
}

async function seed(
  page: Page,
  opts: { hasHoldings: boolean; hasCashflows: boolean; hasBackup?: boolean; theme?: "light" | "dark" },
) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.goto("/");
  await page.evaluate(
    ({ stateKey, themeKey, exportKey, stateData, theme, hasBackup }) => {
      window.localStorage.clear();
      window.localStorage.setItem(themeKey, theme);
      window.localStorage.setItem(stateKey, JSON.stringify(stateData));
      if (hasBackup) {
        window.localStorage.setItem(exportKey, "2026-12-28T10:00:00.000Z");
      }
    },
    {
      stateKey: STATE_KEY,
      themeKey: THEME_KEY,
      exportKey: FILE_EXPORT_KEY,
      stateData: makeState(opts),
      theme: opts.theme ?? "light",
      hasBackup: opts.hasBackup ?? false,
    },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("onboarding-guide-card")).toBeVisible({ timeout: 15_000 });
}

const MOBILE_VIEWPORTS = [
  { name: "360x800", width: 360, height: 800 },
  { name: "390x844", width: 390, height: 844 },
] as const;

const CASES = [
  {
    id: "M1",
    label: "0/3 -> yalnız Varlık Ekle",
    hasHoldings: false,
    hasCashflows: false,
    visible: "onboarding-step-asset-action",
    hidden: ["onboarding-step-cashflow-action", "onboarding-step-guide-action"],
  },
  {
    id: "M2",
    label: "varlık var, gelir/gider yok -> yalnız Nakit Akışı",
    hasHoldings: true,
    hasCashflows: false,
    visible: "onboarding-step-cashflow-action",
    hidden: ["onboarding-step-asset-action", "onboarding-step-guide-action"],
  },
  {
    id: "M3",
    label: "varlık ve gelir/gider var, yedek yok -> yalnız Yedekle",
    hasHoldings: true,
    hasCashflows: true,
    visible: "onboarding-step-guide-action",
    hidden: ["onboarding-step-asset-action", "onboarding-step-cashflow-action"],
  },
  {
    id: "M4",
    label: "yalnız gelir/gider var -> yalnız Varlık Ekle",
    hasHoldings: false,
    hasCashflows: true,
    visible: "onboarding-step-asset-action",
    hidden: ["onboarding-step-cashflow-action", "onboarding-step-guide-action"],
  },
] as const;

for (const vp of MOBILE_VIEWPORTS) {
  for (const c of CASES) {
    test(`${c.id} (${vp.name}): ${c.label}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await seed(page, { hasHoldings: c.hasHoldings, hasCashflows: c.hasCashflows, theme: "light" });

      await expect(page.getByTestId(c.visible)).toBeVisible();
      for (const h of c.hidden) {
        await expect(page.getByTestId(h)).toBeHidden();
      }
      if (c.id === "M2") {
        await expect(page.getByTestId("onboarding-step-asset")).toContainText("Tamamlandı");
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow).toBe(false);

      if (vp.name === "390x844") {
        await page.screenshot({ path: path.join(SHOT_DIR, `${c.id.toLowerCase()}-390x844-light.png`) });
      }
    });
  }
}

test("M5 (1440x900, 0/3): üç düğme de görünür", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, { hasHoldings: false, hasCashflows: false, theme: "light" });
  await expect(page.getByTestId("onboarding-step-asset-action")).toBeVisible();
  await expect(page.getByTestId("onboarding-step-cashflow-action")).toBeVisible();
  await expect(page.getByTestId("onboarding-step-guide-action")).toBeVisible();
});
