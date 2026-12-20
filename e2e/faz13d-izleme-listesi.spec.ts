import { expect, test, type Page } from "@playwright/test";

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

test.describe("Faz 13D — Portföy Grafik İzleme Listesi (Karantina)", () => {
  test("2) Özet sekmesinde portföy grafik izleme listesi görünür ve varlık değişince başlık güncellenir", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await mockHistoryApi(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    const watchlistChart = page.getByTestId("portfolio-watchlist-chart");
    await expect(watchlistChart).toBeVisible();

    const symbolButtons = watchlistChart.locator('[data-testid^="watchlist-symbol-"]');
    const count = await symbolButtons.count();
    expect(count).toBeGreaterThanOrEqual(2);

    const secondBtn = symbolButtons.nth(1);
    const secondTestId = await secondBtn.getAttribute("data-testid");
    const expectedSymbol = (secondTestId ?? "").replace("watchlist-symbol-", "");
    await secondBtn.click();
    await expect(secondBtn).toHaveAttribute("aria-pressed", "true");
    await expect(watchlistChart.getByRole("heading")).toContainText(expectedSymbol);
  });
});
