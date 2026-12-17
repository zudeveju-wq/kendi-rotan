import { expect, test, type Page } from "@playwright/test";

const STORAGE_KEY = "kendi_rotan_state_v1";
const PRICE_AS_OF = "2026-12-16T15:00:00.000Z";
// 16.12.2026 Çarşamba 20:00 İstanbul (17:00Z): testteki 16.12 TEFAS fiyatlarıyla aynı İstanbul günü ve yayın penceresi dışı
const FIXED_CLOCK_ISO = "2026-12-16T17:00:00.000Z";

test.use({ serviceWorkers: "block" });

function buildSyntheticState() {
  return {
    version: 1,
    deviceId: "11111111-1111-4111-8111-111111111111",
    vaultVersion: 0,
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    portfolios: [{ id: "pf-ana", name: "Ana Portföy", createdAt: "2026-12-16T10:00:00.000Z" }],
    holdings: [
      {
        id: "h-aft-e2e",
        symbol: "AFT",
        name: "Ak Portföy Yeni Teknolojiler",
        assetClass: "FUND",
        subType: "MENKUL_KIYMET",
        currency: "TRY",
        quantity: "500.00000000",
        marketValueTry: "395.00",
        costTry: "395.00",
        portfolioId: "pf-ana",
        priceAsOf: null,
        trades: [
          {
            id: "tr-aft-1",
            side: "buy",
            tradeDate: "2026-12-16",
            quantity: "1.00000000",
            unitPrice: "0.79000000",
            feeAmount: "0",
            currency: "TRY",
            fxAtTradeDate: "36.000000",
          },
          {
            id: "tr-aft-2",
            side: "buy",
            tradeDate: "2026-12-16",
            quantity: "499.00000000",
            unitPrice: "0.79000000",
            feeAmount: "0",
            currency: "TRY",
            fxAtTradeDate: "36.000000",
          },
        ],
      },
    ],
    cashflows: [],
    netWorthSnapshots: [],
    debts: [],
    besContracts: [],
    termDeposits: [],
    fireSettings: {
      annualExpense: "480000",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

async function readAftFromStorage(page: Page) {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { holdings?: Array<Record<string, unknown>> };
    return parsed.holdings?.find((h) => h.id === "h-aft-e2e") ?? null;
  }, STORAGE_KEY);
}

test.describe("QA-16-AFT-R1 · Sentetik yenileme, F5 kalıcılık ve gizlilik modu", () => {
  test("AFT 500 pay 0,79442 TL ile 397,21 TL değerlenir, F5 sonrası korunur ve gizlilik modunda maskelenir", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(FIXED_CLOCK_ISO));
    let allowMarketResponse = true;

    await page.route("**/api/market-prices**", async (route) => {
      if (!allowMarketResponse) {
        await route.abort();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          fx: { usdTry: "36.00", eurTry: "39.00", asOf: PRICE_AS_OF },
          assets: [
            {
              symbol: "AFT",
              market: "TEFAS",
              currency: "TRY",
              lastPrice: "0.79442",
              priceSource: "tefas",
              priceAsOf: PRICE_AS_OF,
              staleSince: null,
            },
          ],
          updatedAt: PRICE_AS_OF,
        }),
      });
    });

    await page.addInitScript(
      ({ key, state }) => {
        if (!window.localStorage.getItem(key)) {
          window.localStorage.setItem(key, JSON.stringify(state));
        }
      },
      { key: STORAGE_KEY, state: buildSyntheticState() },
    );

    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Otomatik piyasa yenilemesi sonrası 397,21 TL değerinin kalıcı yazıldığını doğrula
    await expect
      .poll(async () => (await readAftFromStorage(page))?.marketValueTry, { timeout: 15000 })
      .toBe("397.21");

    const savedBeforeReload = await readAftFromStorage(page);
    expect(savedBeforeReload?.costTry).toBe("395.00");
    expect(savedBeforeReload?.priceAsOf).toBe(PRICE_AS_OF);
    await expect(page.locator("body")).toContainText("397,21");

    // F5 sonrası yeni ağ yanıtı gelmese bile 397,21 TL korunmalı
    allowMarketResponse = false;
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).toContainText("397,21", { timeout: 15000 });

    const savedAfterReload = await readAftFromStorage(page);
    expect(savedAfterReload?.marketValueTry).toBe("397.21");
    expect(savedAfterReload?.priceAsOf).toBe(PRICE_AS_OF);

    // Gizlilik modu açıldığında tutarlar DOM'da maskelenmeli
    const privacyBtn = page.getByRole("button", { name: /Gizlilik|Tutarları/i }).first();
    await expect(privacyBtn).toBeVisible({ timeout: 10000 });
    await privacyBtn.click();
    await expect(page.locator("body")).not.toContainText("397,21");
    await expect(page.locator("body")).toContainText("****");
  });

  test("gerçek 1→500 uçuş yarışı: geciktirilmiş tek dahili API yanıtı (0,79442 TL) 397,21 TL üretir ve F5 sonrası korunur", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(FIXED_CLOCK_ISO));
    const initialState = buildSyntheticState();
    initialState.holdings[0] = {
      ...initialState.holdings[0],
      id: "h-aft-race",
      quantity: "1.00000000",
      marketValueTry: "0.79",
      costTry: "0.79",
      priceAsOf: "2026-12-16T14:00:00.000Z" as unknown as null,
      trades: [initialState.holdings[0].trades[0]],
    };

    let raceArmed = false;
    let firstRequestArrived!: () => void;
    const firstRequestReady = new Promise<void>((res) => {
      firstRequestArrived = res;
    });
    let releaseFirstResponse!: () => void;
    const holdFirstResponse = new Promise<void>((res) => {
      releaseFirstResponse = res;
    });
    let raceRequestCount = 0;
    let fulfilledRaceResponses = 0;

    await page.route("**/api/market-prices**", async (route) => {
      const url = route.request().url();
      const parsed = new URL(url);
      if (parsed.pathname !== "/api/market-prices" || parsed.search !== "") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ found: false }) });
        return;
      }
      if (!raceArmed) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            configured: true,
            fx: { usdTry: "36.00", eurTry: "39.00", asOf: "2026-12-16T14:00:00.000Z" },
            assets: [
              {
                symbol: "AFT",
                market: "TEFAS",
                currency: "TRY",
                lastPrice: "0.79000",
                priceSource: "tefas",
                priceAsOf: "2026-12-16T14:00:00.000Z",
                staleSince: null,
              },
            ],
            updatedAt: "2026-12-16T14:00:00.000Z",
          }),
        });
        return;
      }
      raceRequestCount += 1;
      if (raceRequestCount === 1) {
        firstRequestArrived();
        await holdFirstResponse;
        fulfilledRaceResponses += 1;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            configured: true,
            fx: { usdTry: "36.00", eurTry: "39.00", asOf: PRICE_AS_OF },
            assets: [
              {
                symbol: "AFT",
                market: "TEFAS",
                currency: "TRY",
                lastPrice: "0.79442",
                priceSource: "tefas",
                priceAsOf: PRICE_AS_OF,
                staleSince: null,
              },
            ],
            updatedAt: PRICE_AS_OF,
          }),
        });
        return;
      }
      await route.abort();
    });

    await page.addInitScript(
      ({ key, state }) => {
        if (!window.localStorage.getItem(key)) {
          window.localStorage.setItem(key, JSON.stringify(state));
        }
      },
      { key: STORAGE_KEY, state: initialState },
    );

    const readRaceAft = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { holdings?: Array<Record<string, unknown>> };
        return parsed.holdings?.find((h) => h.id === "h-aft-race") ?? null;
      }, STORAGE_KEY);

    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Varlıklarım ekranını açıp ilk yüklemenin tamamlanmasını bekle
    const portfolioNav = page.getByRole("tab", { name: /Varlıklarım|Portföy/i }).first();
    if (await portfolioNav.isVisible().catch(() => false)) {
      await portfolioNav.click();
    } else {
      await page.getByRole("button", { name: /Varlıklarım|Portföy/i }).first().click();
    }
    const detailTrigger = page.getByTestId("holding-detail-trigger-h-aft-race");
    if (!(await detailTrigger.isVisible().catch(() => false))) {
      await page.getByTestId("category-group-toggle-FUND").click();
    }
    await expect(detailTrigger).toBeVisible({ timeout: 10000 });

    // Yarışı kur: ilk açılış yenilemesi bittikten sonra "Fiyatları Yenile" ile tek dahili API isteğini havada beklet
    await expect(page.getByTestId("market-sync-status")).toHaveAttribute(
      "aria-label",
      /Önbellek ·|Canlı ·/,
      { timeout: 10000 },
    );
    const refreshBtn = page.getByTestId("refresh-market-prices-button");
    await expect(refreshBtn).toBeEnabled({ timeout: 10000 });
    await page.waitForTimeout(200);
    raceArmed = true;
    await refreshBtn.click();
    await firstRequestReady;

    // Geciktirilmiş API yanıtı havadayken gerçek UI'dan aynı kayda +499 pay alış ekle
    await detailTrigger.click();
    await expect(page.getByTestId("holding-detail-sheet")).toBeVisible();
    await page.getByTestId("detail-add-buy-button").click();
    await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
    await page.getByTestId("trade-entry-qty").fill("499");
    await page.getByTestId("trade-entry-price").fill("0.79");
    await page.getByTestId("trade-entry-submit").click();
    await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();

    // Yanıt henüz serbest bırakılmadan önce geçici tahminin (500 pay, priceAsOf: null) yazıldığını doğrula
    await expect
      .poll(async () => (await readRaceAft())?.quantity, { timeout: 10000 })
      .toBe("500.00000000");
    const beforeRelease = await readRaceAft();
    expect(beforeRelease?.costTry).toBe("395.00");
    expect(beforeRelease?.priceAsOf).toBeNull();
    expect((beforeRelease?.trades as unknown[])?.length).toBe(2);

    // Geciktirilmiş tek yanıtı (0,79442 TL) serbest bırak — 2. yanıt abort edilir
    releaseFirstResponse();

    await expect
      .poll(async () => (await readRaceAft())?.marketValueTry, { timeout: 15000 })
      .toBe("397.21");
    const afterRelease = await readRaceAft();
    expect(afterRelease?.costTry).toBe("395.00");
    expect(afterRelease?.priceAsOf).toBe(PRICE_AS_OF);
    expect((afterRelease?.trades as unknown[])?.length).toBe(2);
    expect(fulfilledRaceResponses).toBe(1);
    await expect(page.locator("body")).toContainText("397,21");

    // F5 sonrası ağ kapalıyken 397,21 TL korunmalı
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).toContainText("397,21", { timeout: 15000 });
    const afterReload = await readRaceAft();
    expect(afterReload?.marketValueTry).toBe("397.21");
    expect(afterReload?.priceAsOf).toBe(PRICE_AS_OF);
  });
});
