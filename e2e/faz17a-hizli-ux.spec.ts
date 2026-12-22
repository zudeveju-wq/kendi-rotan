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

async function clickInPage(page: Page, selector: string) {
  await page.evaluate((target) => {
    const el = document.querySelector<HTMLElement>(target);
    if (!el) throw new Error(`${target} bulunamadı`);
    el.click();
  }, selector);
}

test.describe("Faz 17A — sekme kaydırma, satır sadeleştirme, taşma ve kontrast", () => {
  test.beforeEach(async ({ page }) => {
    await seedSamplePortfolio(page);
  });

  test("sekme değişince scrollY 0 olur; çekmece ve rehber konumu korur", async ({ page }) => {
    test.setTimeout(30_000);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
    await expect(page.getByTestId("overview-add-asset-btn")).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 640));
    await clickInPage(page, 'nav[aria-label="Ana menü"] button:nth-child(2)');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByRole("heading", { name: /Portföy Varlıkları/ })).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 480));
    await clickInPage(page, 'nav[aria-label="Ana menü"] button:nth-child(1)');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    const preserved = await page.evaluate(() => {
      window.scrollTo(0, 420);
      document.querySelector<HTMLButtonElement>('[data-testid="how-to-use-trigger"]')?.click();
      return window.scrollY;
    });
    expect(preserved).toBe(420);
    await expect(page.getByTestId("how-to-use-modal")).toBeVisible();
    const afterClose = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="how-to-use-close"]')?.click();
      return window.scrollY;
    });
    expect(afterClose).toBe(420);

    const tradeScroll = await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>('[data-testid="overview-add-asset-btn"]');
      btn?.scrollIntoView({ block: "center" });
      const before = window.scrollY;
      btn?.click();
      return { before, after: window.scrollY };
    });
    expect(tradeScroll.after).toBe(tradeScroll.before);
    await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
    await page.keyboard.press("Escape");

    await clickInPage(page, 'nav[aria-label="Ana menü"] button:nth-child(2)');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await clickInPage(page, '[data-testid^="category-group-toggle-"]');
    const detailScroll = await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>('[data-testid^="holding-detail-trigger-"]');
      btn?.scrollIntoView({ block: "center" });
      const before = window.scrollY;
      btn?.click();
      return { before, after: window.scrollY, found: Boolean(btn) };
    });
    expect(detailScroll.found).toBe(true);
    expect(detailScroll.after).toBe(detailScroll.before);
    await expect(page.getByTestId("holding-detail-sheet")).toBeVisible();
  });

  test("390 ve 1440 görünümünde satır taşmaz, 48px ve WCAG AA korunur", async ({ page }) => {
    test.setTimeout(30_000);
    const viewport = page.viewportSize();
    expect([390, 1440]).toContain(viewport?.width);
    await mockHistoryApi(page);
    await page.setViewportSize({ width: viewport!.width, height: viewport!.height });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

    for (const theme of THEME_RADIOS) {
      await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
      await page.getByRole("radio", { name: theme.name }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme.theme);
      await page.getByRole("button", { name: "Özet", exact: true }).click();
      await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
      const firstToggle = page.locator('[data-testid^="category-group-toggle-"]').first();
      if ((await firstToggle.getAttribute("aria-expanded")) === "false") {
        await firstToggle.click();
      }
      await expect(page.locator("button.kr-holding-row").first()).toBeVisible();

      const smallButtons = await page.evaluate(() => {
        const bad: Array<{ text: string; w: number; h: number }> = [];
        for (const btn of Array.from(document.querySelectorAll("button"))) {
          const style = window.getComputedStyle(btn);
          if (style.display === "none" || style.visibility === "hidden") continue;
          const box = btn.getBoundingClientRect();
          if (box.width === 0 && box.height === 0) continue;
          if (box.width < 47.5 || box.height < 47.5) {
            bad.push({ text: (btn.textContent ?? "").trim().slice(0, 48), w: box.width, h: box.height });
          }
        }
        return bad;
      });
      expect(smallButtons).toEqual([]);

      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const severe = axe.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
      expect(severe.map((item) => item.id)).toEqual([]);

      const layout = await page.evaluate(() => {
        const row = document.querySelector("button.kr-holding-row");
        if (!row) return null;
        const main = row.querySelector<HTMLElement>(".kr-holding-value-main");
        const pnlAmt = row.querySelector<HTMLElement>(".kr-holding-pnl-amt");
        const pnl = row.querySelector<HTMLElement>(".kr-holding-pnl");
        if (!main || !pnlAmt || !pnl) return null;
        main.textContent = "-1.274.643,92 TL";
        pnlAmt.textContent = "-1.274.643,92 TL";
        const id = row.querySelector<HTMLElement>(".kr-holding-id");
        const rowBox = row.getBoundingClientRect();
        const mainBox = main.getBoundingClientRect();
        const pnlBox = pnl.getBoundingClientRect();
        const idBox = id?.getBoundingClientRect();
        const tabular = getComputedStyle(main).fontVariantNumeric.includes("tabular-nums");
        return {
          badge: Boolean(row.querySelector(".kr-holding-badge")),
          rowH: rowBox.height,
          rowW: rowBox.width,
          tabular,
          mainClip: main.scrollWidth - main.clientWidth,
          pnlClip: pnlAmt.scrollWidth - pnlAmt.clientWidth,
          overlap: mainBox.right > pnlBox.left + 0.5 || (idBox ? mainBox.left < idBox.right - 0.5 : false),
          outside: mainBox.right > rowBox.right + 1 || pnlBox.right > rowBox.right + 1 || mainBox.left < rowBox.left - 1,
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(layout, "varlık satırı bulunamadı").not.toBeNull();
      expect(layout?.badge).toBe(false);
      expect(layout?.rowH).toBeGreaterThanOrEqual(48);
      expect(layout?.rowW).toBeGreaterThanOrEqual(48);
      expect(layout?.tabular).toBe(true);
      expect(layout?.mainClip).toBeLessThanOrEqual(1);
      expect(layout?.pnlClip).toBeLessThanOrEqual(1);
      expect(layout?.overlap).toBe(false);
      expect(layout?.outside).toBe(false);
      expect(layout?.docOverflow).toBeLessThanOrEqual(1);
    }
  });
});
