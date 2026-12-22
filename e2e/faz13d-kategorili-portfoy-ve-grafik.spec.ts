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
    const symbol = url.searchParams.get("symbol") ?? "BTCUSDT";
    const market = url.searchParams.get("market") ?? "CRYPTO";
    const isFund = market === "TEFAS" || market === "BEFAS";
    await route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({
        found: true,
        symbol,
        market,
        timeframe: url.searchParams.get("timeframe") ?? "1A",
        defaultChartMode: isFund ? "area" : "candlestick",
        source: isFund ? "tefas" : "binance",
        points: [
          { time: "2026-12-01", open: 100, high: 105, low: 98, close: 104, value: 104 },
          { time: "2026-12-02", open: 104, high: 108, low: 102, close: 107, value: 107 },
          { time: "2026-12-03", open: 107, high: 112, low: 106, close: 110, value: 110 },
        ],
      }),
    });
  });
}

async function selectTheme(page: Page, name: (typeof THEME_RADIOS)[number]["name"]) {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const radio = page.getByRole("radio", { name });
  await radio.click();
  const match = THEME_RADIOS.find((item) => item.name === name);
  await expect(page.locator("html")).toHaveAttribute("data-theme", match?.theme ?? "dark");
}

test.describe("Faz 13D — Kategorili Portföy, Sparkline ve Gerçek Grafik", () => {
  test.beforeEach(async ({ page }) => {
    await seedSamplePortfolio(page);
  });

  test("1) Varlıklarım sekmesinde kategori grupları, filtre çipleri ve sıralama çalışır", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    await mockHistoryApi(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Portföy Varlıkları/ })).toBeVisible();

    const toggles = page.locator('[data-testid^="category-group-toggle-"]');
    const toggleCount = await toggles.count();
    expect(toggleCount).toBeGreaterThanOrEqual(1);

    const firstToggle = toggles.first();
    await expect(firstToggle).toHaveAttribute("aria-expanded", "false");
    await firstToggle.click();
    await expect(firstToggle).toHaveAttribute("aria-expanded", "true");
    await firstToggle.click();
    await expect(firstToggle).toHaveAttribute("aria-expanded", "false");

    const sortSelect = page.getByTestId("portfolio-sort-select");
    await expect(sortSelect).toBeVisible();
    await sortSelect.selectOption("symbol_asc");
    await expect(sortSelect).toHaveValue("symbol_asc");

    const filterBtns = page.locator('[data-testid^="category-filter-"]');
    const filterCount = await filterBtns.count();
    expect(filterCount).toBeGreaterThan(1);
    await filterBtns.nth(1).click();
    await expect(filterBtns.nth(1)).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("category-filter-ALL").click();
    await expect(page.getByTestId("category-filter-ALL")).toHaveAttribute("aria-pressed", "true");
  });

  test("3) Mobil ve masaüstü, koyu ve açık temada a11y, 48x48px ve taşma kapısı", async ({
    page,
  }) => {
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
        await selectTheme(page, theme.name);

        for (const tabLabel of ["Özet", "Varlıklarım"] as const) {
          const tabBtn = page.getByRole("button", { name: tabLabel, exact: true });
          await tabBtn.click();
          await expect(tabBtn).toHaveAttribute("data-active", "true");
          await expect
            .poll(() =>
              page.evaluate(
                () => document.getAnimations().filter((a) => a.playState === "running").length,
              ),
            )
            .toBe(0);

          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          );
          expect(overflow).toBe(false);

          const smallButtons = await page.evaluate(() => {
            const buttons = Array.from(document.querySelectorAll("button"));
            const bad: Array<{ text: string; w: number; h: number }> = [];
            for (const btn of buttons) {
              const st = window.getComputedStyle(btn);
              if (st.display === "none" || st.visibility === "hidden") continue;
              const r = btn.getBoundingClientRect();
              if (r.width === 0 && r.height === 0) continue;
              if (r.width < 47.5 || r.height < 47.5) {
                bad.push({ text: (btn.textContent ?? "").trim(), w: r.width, h: r.height });
              }
            }
            return bad;
          });
          expect(smallButtons).toEqual([]);

          const axeResults = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa"])
            .analyze();
          const critical = axeResults.violations.filter(
            (v) => v.impact === "critical" || v.impact === "serious",
          );
          expect(critical).toEqual([]);
        }
      }
    }
  });
});
