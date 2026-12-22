import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TABS = ["Özet", "Varlıklarım", "Bütçe & Hedef", "Ayarlar"] as const;

interface PrivacyObserverReport {
  installed: boolean;
  observedMutations: number;
  scans: number;
  leaks: string[];
}

function makeMarketCatalog(aftPrice: string) {
  const now = new Date().toISOString();
  return {
    configured: true,
    fx: { usdTry: "36.00", eurTry: "39.00", asOf: now },
    assets: [
      {
        symbol: "AFT",
        market: "TEFAS",
        currency: "TRY",
        name: "Ak Portföy Yeni Teknolojiler",
        lastPrice: aftPrice,
        priceSource: "TEFAS",
        isDelayed: false,
        delayMinutes: 0,
        priceAsOf: now,
        staleSince: null,
      },
    ],
    updatedAt: now,
  };
}

function createGate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function setThemeAndReload(page: Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    window.localStorage.setItem("kendi_rotan_theme", t);
  }, theme);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.getByTestId("financial-xray-card")).toBeVisible();
}

const EMPTY_MARKET_EXTRAS_JSON = JSON.stringify({ found: false, points: [], changes: {} });

async function installDefaultMarketRoutes(page: Page) {
  await page.route("**/api/market-prices**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === "GET" && u.pathname === "/api/market-prices" && u.search === "") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeMarketCatalog("420.00")),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: EMPTY_MARKET_EXTRAS_JSON,
    });
  });
}

const SEED_OVERVIEW_STATE = {
  version: 1,
  deviceId: "11111111-1111-4111-8111-111111111111",
  vaultVersion: 0,
  displayCurrency: "TRY",
  usdTryRate: "36.00",
  holdings: [
    { id: "h-1", symbol: "TRY-VADESIZ", name: "Vadesiz TL", assetClass: "TL_CASH", subType: "VADESIZ_MEVDUAT", currency: "TRY", quantity: "1", marketValueTry: "120000", costTry: "120000", portfolioId: "portfolio-default" },
    { id: "h-2", symbol: "THYAO.IS", name: "Türk Hava Yolları", assetClass: "BIST", currency: "TRY", quantity: "1000", marketValueTry: "320000", costTry: "250000", portfolioId: "portfolio-default" },
    { id: "h-3", symbol: "AFT", name: "Ak Portföy Yeni Teknolojiler", assetClass: "FUND", subType: "MENKUL_KIYMET", currency: "TRY", quantity: "500", marketValueTry: "210000", costTry: "180000", portfolioId: "portfolio-default" },
    { id: "h-4", symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "US_EQUITY", currency: "USD", quantity: "12", marketValueTry: "600000", costTry: "510000", portfolioId: "portfolio-default" },
  ],
  cashflows: [
    { id: "cf-1", flowType: "INCOME", category: "SALARY", amount: "85000", currency: "TRY", flowDate: `${new Date().toISOString().slice(0, 7)}-15`, isRecurring: true },
    { id: "cf-2", flowType: "FIXED_EXPENSE", category: "HOUSING", amount: "22000", currency: "TRY", flowDate: `${new Date().toISOString().slice(0, 7)}-05`, isRecurring: true },
    { id: "cf-3", flowType: "VARIABLE_EXPENSE", category: "FOOD", amount: "13000", currency: "TRY", flowDate: `${new Date().toISOString().slice(0, 7)}-20` },
  ],
  netWorthSnapshots: [],
  fireSettings: { annualExpense: "420000", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
};

test.describe("KR03-A-01-R2-EK — Ortak Gezinme ve Özet Tasarımı", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }, testInfo) => {
    await installDefaultMarketRoutes(page);
    if (!testInfo.title.includes("Boş Özet")) {
      await page.addInitScript((seed) => {
        if (!window.localStorage.getItem("kendi_rotan_state_v1")) {
          window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(seed));
        }
      }, SEED_OVERVIEW_STATE);
    }
  });
  test("1) Açık/koyu tema, 48x48 hedef, tabular-nums, WCAG AA kontrast ve 320px/768px taşmasızlık geçer", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("financial-xray-card")).toBeVisible();

    for (const theme of ["light", "dark"] as const) {
      await setThemeAndReload(page, theme);

      const dims = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(dims.scrollWidth, `${theme} yatay taşma`).toBeLessThanOrEqual(dims.innerWidth);

      const heroHasTabular = await page.evaluate(() => {
        const el = document.querySelector(".kr-hero-balance");
        return el ? window.getComputedStyle(el).fontVariantNumeric.includes("tabular-nums") : false;
      });
      expect(heroHasTabular).toBe(true);

      const smallButtons = await page.evaluate(() => {
        const out: Array<{ label: string; w: number; h: number }> = [];
        for (const btn of Array.from(document.querySelectorAll("button"))) {
          const st = window.getComputedStyle(btn);
          if (st.display === "none" || st.visibility === "hidden") continue;
          const r = btn.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.width < 47.5 || r.height < 47.5) {
            out.push({
              label: (btn.textContent || btn.getAttribute("aria-label") || "?").trim(),
              w: Math.round(r.width),
              h: Math.round(r.height),
            });
          }
        }
        return out;
      });
      expect(smallButtons, `${theme} 48x48 altı düğmeler`).toEqual([]);

      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const severe = axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
      expect(
        severe,
        `${theme} WCAG AA ciddi ihlaller: ${JSON.stringify(severe.map((v) => ({ id: v.id, nodes: v.nodes.length })))}`,
      ).toEqual([]);
    }

    for (const vp of [
      { width: 320, height: 568, label: "320px" },
      { width: 768, height: 1024, label: "768px" },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const ov = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(ov.scrollWidth, `${vp.label} yatay taşma`).toBeLessThanOrEqual(ov.innerWidth);
    }
  });

  test.describe("2) Fiyat yenileme gerçek kullanıcı sonucu, yedekleme yolları, klavye ve mobil geri", () => {
    test("MarketPricesPayload ile 1.250.000 -> 1.290.000 -> gecikmeli bozuk/0 koruma, yan+üst yedekleme ve gezinme", async ({
      page,
    }) => {
      const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
      if (viewport.width < 768) {
        await page.addInitScript(() => {
          Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
        });
      }

      let fulfilledCatalogCalls = 0;
      let pricePhase: "initial" | "updated" | "broken_zero" = "initial";
      let pendingGate: ReturnType<typeof createGate> | null = null;
      let arrivedGate: ReturnType<typeof createGate> | null = null;

      await page.route("**/api/market-prices**", async (route) => {
        const req = route.request();
        const u = new URL(req.url());
        if (req.method() === "GET" && u.pathname === "/api/market-prices" && u.search === "") {
          if (arrivedGate) arrivedGate.release();
          if (pendingGate) await pendingGate.promise;
          const aftPrice = pricePhase === "initial" ? "420.00" : pricePhase === "updated" ? "500.00" : "0";
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(makeMarketCatalog(aftPrice)),
          });
          fulfilledCatalogCalls += 1;
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: EMPTY_MARKET_EXTRAS_JSON,
        });
      });

      await page.goto("/", { waitUntil: "domcontentloaded" });
      const heroBalance = page.locator('[data-testid="financial-xray-card"] .kr-hero-balance');
      const refreshBtn = page.getByTestId("refresh-market-prices-button");
      const syncStatus = page.getByTestId("market-sync-status");

      await expect(heroBalance).toBeVisible();
      await expect.poll(() => fulfilledCatalogCalls).toBeGreaterThan(0);
      await expect(refreshBtn).toHaveAttribute("aria-busy", "false");
      await expect(syncStatus).not.toHaveText("");
      await expect(heroBalance).toHaveText("1.250.000,00 TL");

      // 1) Gecikmeli geçerli 500,00 yanıtı: yükleniyor gör -> serbest bırak -> bittiğini doğrula -> 1.290.000,00 TL
      const callsBeforeUpdate = fulfilledCatalogCalls;
      pricePhase = "updated";
      arrivedGate = createGate();
      pendingGate = createGate();
      await refreshBtn.click();
      await arrivedGate.promise;
      await expect(refreshBtn).toHaveAttribute("aria-busy", "true");
      pendingGate.release();
      pendingGate = null;
      arrivedGate = null;
      await expect.poll(() => fulfilledCatalogCalls).toBeGreaterThan(callsBeforeUpdate);
      await expect(refreshBtn).toHaveAttribute("aria-busy", "false");
      await expect(heroBalance).toHaveText("1.290.000,00 TL");

      // 2) Gecikmeli bozuk/0 yanıtı: yükleniyor gör -> serbest bırak -> bittiğini doğrula -> 1.290.000,00 TL korunur
      const callsBeforeZero = fulfilledCatalogCalls;
      pricePhase = "broken_zero";
      arrivedGate = createGate();
      pendingGate = createGate();
      await refreshBtn.click();
      await arrivedGate.promise;
      await expect(refreshBtn).toHaveAttribute("aria-busy", "true");
      pendingGate.release();
      pendingGate = null;
      arrivedGate = null;
      await expect.poll(() => fulfilledCatalogCalls).toBeGreaterThan(callsBeforeZero);
      await expect(refreshBtn).toHaveAttribute("aria-busy", "false");
      await expect(heroBalance).toHaveText("1.290.000,00 TL");

      const nav = page.getByRole("navigation", { name: "Ana menü" });
      for (const label of TABS) {
        const btn = nav.getByRole("button", { name: label, exact: true });
        await btn.click();
        await expect(btn).toHaveAttribute("aria-current", "page");
      }

      const ozetBtn = nav.getByRole("button", { name: "Özet", exact: true });
      await ozetBtn.focus();
      await page.keyboard.press("Enter");
      await expect(ozetBtn).toHaveAttribute("aria-current", "page");

      await page.getByTestId("overview-add-asset-btn").click();
      await expect(page.getByTestId("trade-entry-sheet")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("trade-entry-sheet")).toBeHidden();

      await page.getByTestId("overview-go-portfolio-btn").click();
      await expect(nav.getByRole("button", { name: "Varlıklarım", exact: true })).toHaveAttribute("aria-current", "page");
      await ozetBtn.click();

      await page.getByTestId("overview-open-fire-link").click();
      await expect(nav.getByRole("button", { name: "Bütçe & Hedef", exact: true })).toHaveAttribute("aria-current", "page");
      await ozetBtn.click();

      await page.getByTestId("header-backup-status-button").click();
      await expect(nav.getByRole("button", { name: "Ayarlar", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();

      if (viewport.width >= 1024) {
        await ozetBtn.click();
        await page.getByTestId("sidebar-backup-settings-button").click();
        await expect(nav.getByRole("button", { name: "Ayarlar", exact: true })).toHaveAttribute("aria-current", "page");
        await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();
        await ozetBtn.click();
      } else {
        await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
        await expect(ozetBtn).toHaveAttribute("aria-current", "page");
      }

      const addTrigger =
        viewport.width >= 768
          ? page.getByTestId("desktop-quick-add-button")
          : page.getByTestId("mobile-quick-add-button");
      await addTrigger.click();
      await expect(page.getByTestId("quick-add-drawer")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("quick-add-drawer")).toBeHidden();
    });
  });

  test("3) Gizlilik F5 döngüsü ve document üstünde zorunlu kanıtlı salt gözlem", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const hero = page.getByTestId("financial-xray-card");
    await expect(hero).toBeVisible();
    await expect(hero).toContainText("1.250.000,00 TL");

    const toggle = page.getByTestId("privacy-toggle-button");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("html")).toHaveAttribute("data-privacy", "1");
    await expect(hero).toContainText("****");
    await expect(hero).not.toContainText("1.250.000");

    // Salt gözlemciyi en baştan document üstünde kur (storage ve görünürlüğe dokunmaz)
    await page.addInitScript(() => {
      const report: PrivacyObserverReport = {
        installed: true,
        observedMutations: 0,
        scans: 0,
        leaks: [],
      };
      (window as unknown as { __krPrivacyObserver: PrivacyObserverReport }).__krPrivacyObserver = report;

      const check = (src: string, txt: string | null | undefined) => {
        if (txt && (txt.includes("1.250.000") || txt.includes("1250000"))) {
          report.leaks.push(src);
        }
      };
      const scan = (node: Node | null) => {
        if (!node) return;
        report.scans += 1;
        check("dom-text", node.textContent);
        if (node.nodeType === 1) {
          const el = node as Element;
          check("aria", el.getAttribute("aria-label"));
          for (const child of Array.from(el.querySelectorAll("[aria-label]"))) {
            check("aria", child.getAttribute("aria-label"));
          }
        }
      };

      new MutationObserver((muts) => {
        report.observedMutations += muts.length;
        for (const m of muts) {
          if (m.type === "characterData" || m.type === "attributes") scan(m.target);
          for (const added of Array.from(m.addedNodes)) scan(added);
        }
        scan(document.body);
      }).observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["aria-label", "data-privacy"],
      });

      document.addEventListener("DOMContentLoaded", () => scan(document.body));
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-privacy", "1");
    await expect(hero).toBeVisible();
    await expect(hero).toContainText("****");
    await expect(hero).not.toContainText("1.250.000");

    const report = await page.evaluate(
      () => (window as unknown as { __krPrivacyObserver?: PrivacyObserverReport }).__krPrivacyObserver ?? null,
    );
    expect(report, "Gözlemci raporu eksik veya kurulmadı").not.toBeNull();
    expect(report!.installed).toBe(true);
    expect(report!.observedMutations).toBeGreaterThan(0);
    expect(report!.scans).toBeGreaterThan(0);
    expect(report!.leaks, "İlk yükleme-hidratasyon arası geçici sızıntı tespit edildi").toEqual([]);

    const compassAriaAfterF5 = await page
      .getByTestId("overview-compass-card")
      .getByRole("img")
      .getAttribute("aria-label");
    expect(compassAriaAfterF5).toContain("gizli");
    expect(compassAriaAfterF5).not.toMatch(/\d/);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(hero).toContainText("1.250.000,00 TL");

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).not.toHaveAttribute("data-privacy", "1");
    await expect(hero).toContainText("1.250.000,00 TL");
  });

  test("4) Boş Özet durumu hatasız ve eyleme hazır açılır", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("financial-xray-card")).toBeVisible();
    await expect(page.getByTestId("demo-data-banner")).toHaveCount(0);
    await expect(page.getByTestId("financial-xray-card")).toContainText("0,00 TL");
    await expect(page.getByTestId("overview-compass-card")).toContainText("%0,00");
    await expect(page.getByTestId("overview-allocation-empty")).toBeVisible();
  });
});
