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

  await page.route("**/api/market-prices**", async (route) => {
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

  const vaults = new Map<string, Record<string, unknown>>();
  await page.route("**/api/vault**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON() as { deviceId?: string; envelope?: Record<string, unknown> };
      vaults.set(String(body.deviceId ?? ""), body.envelope ?? {});
      await route.fulfill(json({ stored: true, deviceId: body.deviceId, recordType: "full_vault", keyVersion: 1, vaultVersion: 1 }, 201));
      return;
    }
    if (req.method() === "GET") {
      const deviceId = new URL(req.url()).searchParams.get("deviceId") ?? "";
      const envelope = vaults.get(deviceId);
      const records = envelope
        ? [{
            device_id: deviceId,
            record_type: envelope.recordType,
            envelope_version: envelope.v,
            alg: envelope.alg,
            kdf: envelope.kdf,
            pq_kem: envelope.pqKem,
            ciphertext: envelope.ciphertext,
            auth_tag: envelope.authTag,
            iv: envelope.iv,
            salt: envelope.salt,
            key_version: envelope.keyVersion,
            vault_version: 1,
            kdf_params_json: JSON.stringify(envelope.kdfParams),
            pq_kem_meta_json: JSON.stringify(envelope.pqKemMeta),
          }]
        : [];
      await route.fulfill(json({ deviceId, records }));
      return;
    }
    await route.continue();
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
  await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();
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
  await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();
}

export async function addSearchedAsset(page: Page, query: string, qty: string, price: string) {
  await openTab(page, "Portföy");
  await page.getByTestId("open-trade-entry-button").click();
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
  await openTab(page, "Portföy");
  await page.getByTestId("open-trade-entry-button").click();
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
