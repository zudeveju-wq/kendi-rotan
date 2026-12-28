import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SHOT_DIR = path.resolve(process.cwd(), ".work", "demo-02");
const STATE_KEY = "kendi_rotan_state_v1";
const THEME_KEY = "kendi_rotan_theme";
const ONBOARDING_DISMISSED_KEY = "kr_onboarding_dismissed_v1";

const VIEWPORTS = [
  { name: "mobil-360x800", width: 360, height: 800 },
  { name: "mobil-390x844", width: 390, height: 844 },
  { name: "masaustu-1440x900", width: 1440, height: 900 },
] as const;

const THEMES = ["light", "dark"] as const;

function buildThreeRecordState() {
  return {
    version: 1,
    deviceId: "11111111-1111-4111-8111-111111111111",
    vaultVersion: 1,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    holdings: [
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
      {
        id: "h-2",
        symbol: "ASELS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "5",
        marketValueTry: "1000.00",
        costTry: "900.00",
      },
    ],
    cashflows: [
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
    ],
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

async function seedAndOpen(page: Page, theme: "light" | "dark", mode: "clean" | "three-records") {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.goto("/");
  await page.evaluate(
    ({ t, m, stateData, stateKey, themeKey, dismissedKey }) => {
      window.localStorage.clear();
      window.localStorage.setItem(themeKey, t);
      if (m === "three-records") {
        window.localStorage.setItem(stateKey, JSON.stringify(stateData));
        window.localStorage.setItem(dismissedKey, "1");
      }
    },
    {
      t: theme,
      m: mode,
      stateData: buildThreeRecordState(),
      stateKey: STATE_KEY,
      themeKey: THEME_KEY,
      dismissedKey: ONBOARDING_DISMISSED_KEY,
    },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe(theme);
}

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`K1 + K5 + K6 · ${vp.name} · ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // K1: temiz profil -> kart Net Varlık'tan önce, 0/3
      await seedAndOpen(page, theme, "clean");
      const card = page.getByTestId("onboarding-guide-card");
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("onboarding-progress")).toContainText("0/3");

      const beforeHero = await page.evaluate(() => {
        const c = document.querySelector('[data-testid="onboarding-guide-card"]');
        const h = document.querySelector(".kr-hero-grid");
        return Boolean(c && h && (c.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      expect(beforeHero).toBe(true);

      const overflowK1 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflowK1).toBe(false);
      await page.screenshot({ path: path.join(SHOT_DIR, `k1-${vp.name}-${theme}.png`), fullPage: false });

      // K5: 3 kayıt + gizlenmiş ilk açılış -> yedek hatırlatma bandı görünür
      await seedAndOpen(page, theme, "three-records");
      const bar = page.getByTestId("local-backup-reminder-bar");
      await expect(bar).toBeVisible({ timeout: 15_000 });

      const snoozeBtn = page.getByTestId("local-backup-reminder-snooze-btn");
      const box = await snoozeBtn.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);

      const overflowK5 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflowK5).toBe(false);
      await page.screenshot({ path: path.join(SHOT_DIR, `k5-${vp.name}-${theme}.png`), fullPage: false });

      // K6: "Daha sonra" -> bant kapanır ve yenileme sonrası gelmez
      await snoozeBtn.click();
      await expect(bar).toHaveCount(0);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("overview-tab-root")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("local-backup-reminder-bar")).toHaveCount(0);
    });
  }
}
