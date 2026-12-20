import { expect, type Page, type TestInfo } from "@playwright/test";

const IGNORABLE_CONSOLE = /binance|market-prices|fx-rate|websocket|net::ERR|Failed to fetch|favicon|ERR_CONNECTION|ERR_NAME/i;
const problems = new Map<string, string[]>();

const HISTORY = {
  found: true,
  timeframe: "1A",
  defaultChartMode: "area",
  source: "mock",
  points: [
    { time: "2026-12-01", open: 100, high: 110, low: 95, close: 104, value: 104 },
    { time: "2026-12-02", open: 104, high: 112, low: 101, close: 108, value: 108 },
    { time: "2026-12-03", open: 108, high: 116, low: 106, close: 112, value: 112 },
  ],
};

const SEARCH = [
  { symbol: "BTCUSDT", name: "Bitcoin", assetClass: "CRYPTO", market: "CRYPTO", currency: "USD", lastPrice: "96420" },
  { symbol: "GARAN.IS", name: "Garanti BBVA", assetClass: "BIST", market: "BIST", currency: "TRY", lastPrice: "128.40" },
  { symbol: "SIMFON", name: "Sim BES Fon", assetClass: "FUND", subType: "EMEKLILIK", market: "TEFAS", currency: "TRY", lastPrice: "3.25" },
];

function json(body: unknown, status = 200) {
  return { status, contentType: "application/json", body: JSON.stringify(body) };
}

export async function installSimulationMocks(page: Page) {
  await page.routeWebSocket(/stream\.binance\.com/, (socket) => {
    socket.send(JSON.stringify({ c: "96420.00", P: "1.84", s: "BTCUSDT" }));
  });

  await page.context().route(/\/api\/market-prices/, async (route) => {
    const url = route.request().url();
    if (url.includes("/history")) {
      const symbol = new URL(url).searchParams.get("symbol") ?? "BTCUSDT";
      await route.fulfill(json({ ...HISTORY, symbol }));
      return;
    }
    if (url.includes("/search")) {
      const q = (new URL(url).searchParams.get("q") ?? "").toUpperCase();
      const results = SEARCH.filter((item) => item.symbol.includes(q) || item.name.toUpperCase().includes(q));
      await route.fulfill(json({ query: q, results }));
      return;
    }
    if (url.includes("/lookup")) {
      const symbol = new URL(url).searchParams.get("symbol") ?? "BTCUSDT";
      const known = SEARCH.find((item) => item.symbol === symbol);
      await route.fulfill(json({
        found: true,
        source: "cache",
        asset: { symbol, market: known?.market ?? "BIST", currency: known?.currency ?? "TRY", lastPrice: known?.lastPrice ?? "100", isDelayed: true },
      }));
      return;
    }
    if (url.includes("/fx-rate")) {
      await route.fulfill(json({ found: true, usdTry: "36.00", rate: "36.00", source: "db", rateDate: "2026-12-05" }));
      return;
    }
    if (url.includes("/cpi")) {
      await route.fulfill(json({ configured: true, entries: [], source: "mock" }));
      return;
    }
    if (url.includes("/daily-changes")) {
      await route.fulfill(json({ configured: true, changes: {}, source: "mock" }));
      return;
    }
    await route.fulfill(json({
      configured: true,
      fx: { usdTry: "36.00", eurTry: "39.00", asOf: "2026-12-05" },
      assets: [],
      updatedAt: "2026-12-05T00:00:00.000Z",
    }));
  });

  await page.route("**/api/fx-rate**", async (route) => {
    await route.fulfill(json({ found: true, usdTry: "36.00", rate: "36.00", source: "db" }));
  });
}

export function watchPage(page: Page, info: TestInfo) {
  const bag: string[] = [];
  problems.set(info.testId, bag);
  page.on("pageerror", (error) => bag.push(`pageerror: ${error.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error" || IGNORABLE_CONSOLE.test(msg.text())) return;
    bag.push(`console: ${msg.text()}`);
  });
}

export function assertCleanPage(info: TestInfo) {
  const bag = problems.get(info.testId) ?? [];
  expect(bag, bag.join("\n")).toEqual([]);
}

export async function bootApp(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
  await expect(page.getByTestId("financial-xray-card")).toBeVisible();
}

export async function openTab(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
}

export async function expectNoHorizontalOverflow(page: Page) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dims.scrollWidth).toBeLessThanOrEqual(dims.clientWidth + 2);
}

async function submitTrade(page: Page, qty: string, price: string, preview: string | RegExp) {
  await page.getByTestId("trade-entry-qty").fill(qty);
  await page.getByTestId("trade-entry-price").fill(price);
  await expect(page.getByTestId("trade-impact-preview")).toContainText(preview);
  await page.getByTestId("trade-entry-submit").click();
  const demoConfirm = page.getByTestId("demo-start-confirm-dialog");
  if (await demoConfirm.isVisible().catch(() => false)) {
    await page.getByTestId("demo-confirm-clean-start").click();
    await expect(demoConfirm).toBeHidden();
  }
  await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();
}

export async function addSearchedAsset(page: Page, query: string, qty: string, price: string) {
  await openTab(page, "Özet");
  await page.getByTestId("overview-add-asset-btn").click();
  const sheet = page.getByTestId("trade-entry-sheet");
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId("trade-entry-fx")).not.toHaveValue("");
  await page.waitForTimeout(50);
  await page.getByTestId("symbol-autocomplete-input").fill(query);
  const list = page.getByTestId("symbol-autocomplete-listbox");
  await expect(list).toBeVisible();
  await list.getByRole("option").first().click();
  await submitTrade(page, qty, price, "WAC");
}

export async function addManualAsset(page: Page, assetClass: string, symbol: string, name: string) {
  await openTab(page, "Özet");
  await page.getByTestId("overview-add-asset-btn").click();
  const sheet = page.getByTestId("trade-entry-sheet");
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("Varlık Sınıfı").selectOption(assetClass);
  await page.getByTestId("symbol-autocomplete-input").fill(symbol);
  await sheet.getByLabel("Açıklama (İsteğe bağlı)").fill(name);
  await submitTrade(page, "10", "25", /WAC|Maliyet/);
}

export function holdingRow(page: Page, symbol: string) {
  return page.locator(`[data-symbol="${symbol}"]`).first();
}
