import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seedSamplePortfolio } from "./seedPortfolio.support";

const THEME_RADIOS = [
  { name: "Koyu tema", theme: "dark" },
  { name: "Sıcak açık tema", theme: "light" },
] as const;

async function mockHistoryApi(page: Page) {
  await page.route("**/api/market-prices/history**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({
        found: true,
        symbol: url.searchParams.get("symbol") ?? "BTCUSDT",
        market: url.searchParams.get("market") ?? "CRYPTO",
        timeframe: url.searchParams.get("timeframe") ?? "1A",
        defaultChartMode: "area",
        source: "binance",
        points: [
          { time: "2026-12-01", open: 100, high: 105, low: 98, close: 104, value: 104 },
          { time: "2026-12-02", open: 104, high: 108, low: 102, close: 107, value: 107 },
        ],
      }),
    });
  });
}

test.describe("Faz 16K — Binance liste, üst dağılım, taşma ve kontrast", () => {
  test.beforeEach(async ({ page }) => {
    await seedSamplePortfolio(page);
  });

  test("mobil ve masaüstünde liste taşmaz, dokunma hedefi ve WCAG AA korunur", async ({ page }) => {
    test.setTimeout(30_000);
    await mockHistoryApi(page);

    for (const vp of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

      for (const theme of THEME_RADIOS) {
        await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
        await page.getByRole("radio", { name: theme.name }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme.theme);

        await page.getByRole("button", { name: "Özet", exact: true }).click();
        const xray = await page.getByTestId("financial-xray-card").boundingBox();
        const debtCard = await page.getByTestId("overview-debt-card").boundingBox();
        const allocationStrip = await page.getByTestId("overview-allocation-card").boundingBox();
        expect(xray && debtCard && allocationStrip).toBeTruthy();
        expect(debtCard!.y).toBeGreaterThan(xray!.y);
        expect(allocationStrip!.y).toBeGreaterThan(xray!.y);
        await expect(page.getByTestId("holdings-market-list")).toHaveCount(0);
        await expect(page.getByTestId("overview-holdings")).toHaveCount(0);

        await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
        const perfSection = await page.getByTestId("portfolio-performance-section").boundingBox();
        const portfolioAllocation = await page.getByTestId("asset-allocation-card").boundingBox();
        const primaryVisuals = await page.getByTestId("overview-primary-visuals").boundingBox();
        const portfolioList = await page.getByTestId("holdings-market-list").boundingBox();
        const group = await page.locator('[data-testid^="category-group-"]').first().boundingBox();
        expect(perfSection && portfolioAllocation && primaryVisuals && portfolioList && group).toBeTruthy();
        expect(portfolioList!.y).toBeLessThan(perfSection!.y);
        expect(group!.y).toBeLessThan(primaryVisuals!.y);
        expect(primaryVisuals!.y).toBeLessThan(portfolioAllocation!.y);
        const firstToggle = page.locator('[data-testid^="category-group-toggle-"]').first();
        if ((await firstToggle.getAttribute("aria-expanded")) === "false") {
          await firstToggle.click();
        }
        await expect(page.locator(".kr-holding-row").first()).toBeVisible();
        await expect(page.locator(".kr-pnl-pill").first()).toBeVisible();

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow).toBe(false);

        const smallButtons = await page.evaluate(() => {
          const bad: Array<{ text: string; w: number; h: number }> = [];
          for (const btn of Array.from(document.querySelectorAll("button"))) {
            const style = window.getComputedStyle(btn);
            if (style.display === "none" || style.visibility === "hidden") continue;
            const box = btn.getBoundingClientRect();
            if (box.width === 0 && box.height === 0) continue;
            if (box.width < 47.5 || box.height < 47.5) {
              bad.push({ text: (btn.textContent ?? "").trim().slice(0, 40), w: box.width, h: box.height });
            }
          }
          return bad;
        });
        expect(smallButtons).toEqual([]);

        const axeResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        const critical = axeResults.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
        expect(critical).toEqual([]);
      }
    }
  });
});
