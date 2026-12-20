import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const STORAGE_KEY = "kendi_rotan_state_v1";

function canonicalStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : canonicalStringify(item))).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const rec = value as Record<string, unknown>;
    const parts = Object.keys(rec)
      .filter((k) => rec[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalStringify(rec[k])}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function makeSeedState(amount = "1250.00", cfId = "cf-e2e-s6", note = "Kira") {
  return {
    version: 1,
    deviceId: "99999999-9999-4999-8999-999999999999",
    vaultVersion: 0,
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [],
    cashflows: [
      {
        id: cfId,
        flowType: "FIXED_EXPENSE",
        category: "HOUSING",
        amount,
        currency: "TRY",
        flowDate: "2026-12-05",
        isRecurring: false,
        note,
      },
    ],
    recurringTemplates: [],
    netWorthSnapshots: [],
    customCashflowCategories: [],
    fireSettings: {
      annualExpense: "360000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

function makeSignedBackupBuffer(amount: string, cfId: string, note: string): Buffer {
  const payload = makeSeedState(amount, cfId, note);
  const checksumSha256 = createHash("sha256").update(canonicalStringify(payload), "utf8").digest("hex");
  const envelope = {
    schemaVersion: 2,
    format: "kendi-rotan/backup/v2",
    exportedAt: "2026-12-19T12:00:00.000Z",
    appVersion: "0.1.0",
    checksumSha256,
    integritySha256: checksumSha256,
    payload,
  };
  return Buffer.from(JSON.stringify(envelope), "utf8");
}

async function stubAppRoutes(page: Page): Promise<void> {
  await page.route("**/api/market-prices**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        usdTryRate: "36.00",
        eurTryRate: "39.00",
        updatedAt: "2026-12-19T10:00:00.000Z",
        prices: {},
      }),
    }),
  );
}

async function openBudgetTab(page: Page): Promise<void> {
  const tab = page.getByRole("tab", { name: /Bütçe/i }).first();
  if (await tab.isVisible().catch(() => false)) {
    await tab.click();
  } else {
    await page.getByRole("button", { name: /Bütçe/i }).first().click();
  }
  await expect(page.getByTestId("budget-add-cashflow-btn")).toBeVisible({ timeout: 10000 });
}

async function openBackupCard(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const group = page.getByTestId("tools-group-backup");
  await expect(group).toBeVisible();
  if (!(await group.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await group.locator("> summary").click();
  }
  await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();
}

async function readPersisted(page: Page) {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, STORAGE_KEY);
}

// Görünüm alanı Playwright projelerinden gelir (mobile-390x844 ve desktop-1440x900).
test.describe("KR-FIN-AY-02 · Sekmeler Arası Benimseme E2E", () => {
  test("S6: A'da nakit formu açıkken B tutarı 1.400,00 yapar → A'da form kapanır, F5 sonrası B tutarı kalır", async ({
    page,
    context,
  }) => {
    const pageA = page;
    await stubAppRoutes(pageA);
    await pageA.goto("/");
    await pageA.evaluate(
      ({ key, state }) => window.localStorage.setItem(key, JSON.stringify(state)),
      { key: STORAGE_KEY, state: makeSeedState("1250.00", "cf-e2e-s6", "Kira") },
    );
    await pageA.reload();
    await openBudgetTab(pageA);
    await pageA.getByTestId("cashflow-edit-cf-e2e-s6").click();
    await expect(pageA.getByTestId("cashflow-edit-sheet")).toBeVisible();

    const pageB = await context.newPage();
    await stubAppRoutes(pageB);
    await pageB.goto("/");
    await openBudgetTab(pageB);
    await pageB.getByTestId("cashflow-edit-cf-e2e-s6").click();
    await expect(pageB.getByTestId("cashflow-edit-sheet")).toBeVisible();
    await pageB.getByTestId("cashflow-edit-amount").fill("1400");
    await pageB.getByTestId("cashflow-edit-save").click();
    await expect(pageB.getByTestId("cashflow-edit-sheet")).toBeHidden();

    await pageA.bringToFront();
    await expect(pageA.getByTestId("cashflow-edit-sheet")).toBeHidden({ timeout: 10000 });
    await expect(pageA.getByTestId("action-toast-message")).toContainText(
      "Veriler başka bir sekmede güncellendi; açık form kapatıldı.",
    );

    await pageA.reload();
    const persisted = await readPersisted(pageA);
    expect(persisted?.cashflows?.[0]?.amount).toBe("1400.00");
    await pageB.close();
  });

  test("S1/S2: A'da dosya önizlemesi açıkken B kayıt ekler → önizleme iptal olur, onay yazamaz, depo B kalır", async ({
    page,
    context,
  }) => {
    const pageA = page;
    await stubAppRoutes(pageA);
    await pageA.goto("/");
    await pageA.evaluate(
      ({ key, state }) => window.localStorage.setItem(key, JSON.stringify(state)),
      { key: STORAGE_KEY, state: makeSeedState("1000.00", "cf-a-orig", "Eski A") },
    );
    await pageA.reload();
    await openBackupCard(pageA);

    await pageA.getByTestId("file-backup-input").setInputFiles({
      name: "eski-yedek.json",
      mimeType: "application/json",
      buffer: makeSignedBackupBuffer("500.00", "cf-old-backup", "Eski yedek"),
    });
    await expect(pageA.getByTestId("backup-restore-preview")).toBeVisible({ timeout: 10000 });

    const pageB = await context.newPage();
    await stubAppRoutes(pageB);
    // B sekmesi kaydı uygulama yüklenmeden yazar; böylece B'nin belleği de yeni kaydı benimser
    await pageB.addInitScript(
      ({ key, state }) => {
        if (window.sessionStorage.getItem("__kr_b_seeded")) return;
        window.sessionStorage.setItem("__kr_b_seeded", "1");
        window.localStorage.setItem(key, JSON.stringify(state));
      },
      { key: STORAGE_KEY, state: makeSeedState("3900.00", "cf-b-new", "Sekme B kayıt") },
    );
    await pageB.goto("/");

    await pageA.bringToFront();
    await expect(pageA.getByTestId("backup-restore-preview")).toBeHidden({ timeout: 10000 });
    await expect(pageA.getByTestId("backup-restore-confirm-btn")).toHaveCount(0);
    await expect(pageA.getByTestId("action-toast-message")).toContainText(
      "Veriler başka bir sekmede güncellendi; önizleme iptal edildi. Yedeği yeniden açın.",
    );

    await pageA.reload();
    const persisted = await readPersisted(pageA);
    expect(persisted?.cashflows?.[0]?.id).toBe("cf-b-new");
    expect(persisted?.cashflows?.[0]?.amount).toBe("3900.00");
    await pageB.close();
  });
});
