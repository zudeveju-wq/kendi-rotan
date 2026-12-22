import { expect, test, type Page } from "@playwright/test";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function installMockMarketRoutes(page: Page) {
  await page.route("**/api/market-prices**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === "GET" && u.pathname === "/api/market-prices" && u.search === "") {
      const now = new Date().toISOString();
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

async function verifyToastNoOverlap(page: Page, viewportWidth: number) {
  const toast = page.getByTestId("action-toast-banner");
  await expect(toast).toBeVisible({ timeout: 10_000 });
  const toastBox = await toast.boundingBox();
  expect(toastBox).not.toBeNull();
  if (!toastBox) return;

  if (viewportWidth < 768) {
    const bottomNav = page.locator(".kr-bottom-nav").first();
    if (await bottomNav.isVisible()) {
      const navBox = await bottomNav.boundingBox();
      expect(navBox).not.toBeNull();
      if (navBox) {
        expect(
          boxesOverlap(toastBox, navBox),
          `Tost (${JSON.stringify(toastBox)}) mobil alt gezinme çubuğuyla (${JSON.stringify(navBox)}) kesişiyor`,
        ).toBe(false);
      }
    }
  }

  const interactiveLocators = page.locator(
    'main button, main a[href], main [role="button"], main [role="tab"]',
  );
  const count = await interactiveLocators.count();
  const overlapping: Array<{ label: string; box: Box }> = [];

  for (let i = 0; i < count; i += 1) {
    const el = interactiveLocators.nth(i);
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (!box || box.width === 0 || box.height === 0) continue;
    if (boxesOverlap(toastBox, box)) {
      const text = ((await el.textContent()) || (await el.getAttribute("aria-label")) || "?").trim();
      overlapping.push({ label: text.slice(0, 48), box });
    }
  }

  expect(
    overlapping,
    `Tost (${JSON.stringify(toastBox)}) etkileşimli öğelerin üzerine biniyor: ${JSON.stringify(overlapping)}`,
  ).toEqual([]);
}

test.describe("Özet boş durumda tost yerleşimi", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    await installMockMarketRoutes(page);
  });

  for (const vp of [
    { name: "mobil 390x844", width: 390, height: 844 },
    { name: "masaüstü 1440x900", width: 1440, height: 900 },
  ]) {
    test(`${vp.name}: boş Özet'te tost alt gezinme ve kart düğmeleriyle kesişmez`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.addInitScript(() => {
        window.localStorage.setItem(
          "kendi_rotan_state_v1",
          JSON.stringify({
            version: 1,
            deviceId: "11111111-1111-4111-8111-111111111111",
            vaultVersion: 0,
            isDemoData: true,
            displayCurrency: "TRY",
            usdTryRate: "36.00",
            holdings: [{ id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1", marketValueTry: "120000", costTry: "120000", portfolioId: "portfolio-default" }],
            cashflows: [],
            netWorthSnapshots: [],
            fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
          }),
        );
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("financial-xray-card")).toBeVisible();

      await verifyToastNoOverlap(page, vp.width);

      // Tost kapatma düğmesi hâlâ çalışmalı
      await page.getByTestId("action-toast-dismiss").click();
      await expect(page.getByTestId("action-toast-banner")).toBeHidden();
    });
  }
});
