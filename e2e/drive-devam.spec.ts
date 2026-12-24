import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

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

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function makeState(symbol: string, costTry: string) {
  return {
    version: 1,
    deviceId: "88888888-8888-4888-8888-888888888888",
    displayCurrency: "TRY",
    usdTryRate: "36.00",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy", portfolioType: "genel" }],
    holdings: [
      {
        id: `h-${symbol.toLowerCase()}`,
        symbol,
        name: symbol,
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10.00000000",
        marketValueTry: costTry,
        costTry,
        priceAsOf: null,
        staleSince: null,
        lastError: null,
        portfolioId: "portfolio-default",
        updatedAt: "2026-12-22T09:00:00.000Z",
        unitPrice: "100.00000000",
        costUsdHistorical: "100.0000",
        tradeDate: "2026-01-15",
        fxAtTradeDate: "36.000000",
      },
    ],
    cashflows: [],
    recurringTemplates: [],
    customCashflowCategories: [],
    dividends: [],
    besSettings: {
      tenureYears: "4",
      isRetired: false,
      annualGrossMinimumWage: "396360.00",
    },
    besBasketTemplate: null,
    besContracts: [],
    besPendingContributions: [],
    termDeposits: [],
    debts: [],
    includeDebtsInNetWorth: true,
    netWorthSnapshots: [],
    quickEntries: [],
    deletedRecords: {},
    fireSettings: {
      annualExpense: "360000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

function makeSignedEnvelope(
  symbol: string,
  costTry: string,
  exportedAt: string,
  chain: { fileId: string; parentFileId: string | null; parentChecksumSha256: string | null },
) {
  const payload = makeState(symbol, costTry);
  const checksumSha256 = sha256Hex(canonicalStringify(payload));
  const chainIntegritySha256 = sha256Hex(
    JSON.stringify({
      baseChecksumSha256: checksumSha256,
      fileId: chain.fileId,
      parentChecksumSha256: chain.parentChecksumSha256,
      parentFileId: chain.parentFileId,
    }),
  );
  return {
    schemaVersion: 2,
    format: "kendi-rotan/backup/v2",
    exportedAt,
    appVersion: "0.1.0",
    checksumSha256,
    integritySha256: checksumSha256,
    driveChain: chain,
    chainIntegritySha256,
    payload,
  };
}

interface FakeDriveFile {
  id: string;
  name: string;
  modifiedTime: string;
  body: string;
}

async function setupDriveRoutes(page: Page, initialFiles: FakeDriveFile[]) {
  const files = [...initialFiles];
  let idSeq = 500;
  const uploadedBodies: string[] = [];

  await page.route("**/api/market-prices**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ prices: {}, usdTryRate: "36.00", eurTryRate: "38.00" }),
    }),
  );

  await page.route("**/api/auth/drive/refresh", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ accessToken: "e2e-drive-token", expiresIn: 3600, hasRefreshCookie: true }),
    }),
  );

  await page.route("https://www.googleapis.com/**", async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes("/generateIds")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ids: [`e2e_gen_${idSeq++}`] }),
      });
    }
    if (url.includes("uploadType=multipart") && req.method() === "POST") {
      const raw = req.postData() ?? "";
      const parts = raw.split("\r\n\r\n");
      const meta = JSON.parse(parts[1].split("\r\n--")[0]) as { id?: string; name: string };
      const body = parts[2].split("\r\n--")[0];
      const id = meta.id ?? `e2e_post_${idSeq++}`;
      const modifiedTime = "2026-12-22T16:00:00.000Z";
      files.push({ id, name: meta.name, modifiedTime, body });
      uploadedBodies.push(body);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id, modifiedTime }),
      });
    }
    if (url.includes("spaces=appDataFolder")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          files: files.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
        }),
      });
    }
    if (url.includes("alt=media")) {
      const matched = files.find((f) => url.includes(encodeURIComponent(f.id)));
      if (!matched) return route.fulfill({ status: 404, body: "Not found" });
      return route.fulfill({ status: 200, contentType: "application/json", body: matched.body });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  return { files, uploadedBodies };
}

test.describe("KR-DRIVE-DEVAM-01 · Drive'daki güncel yedekten devam E2E", () => {
  test("A + K: temiz cihazda güncel yedek sormadan yüklenir ve Geri al önceki veriyi getirir", async ({ page }) => {
    const env1 = makeSignedEnvelope("THYAO", "3000.00", "2026-12-22T10:00:00.000Z", {
      fileId: "e2e_v1_ak", parentFileId: null, parentChecksumSha256: null,
    });
    const env2 = makeSignedEnvelope("ASELS", "5000.00", "2026-12-22T12:00:00.000Z", {
      fileId: "e2e_v2_ak", parentFileId: "e2e_v1_ak", parentChecksumSha256: env1.checksumSha256,
    });

    const drive = await setupDriveRoutes(page, [
      { id: "e2e_v1_ak", name: "kendi-rotan-yedek-v-e2e_v1_ak.json", modifiedTime: "2026-12-22T10:00:00.000Z", body: JSON.stringify(env1) },
    ]);

    // 1) İlk açılışta v1 yüklenir ve gerçek taban + içerik parmak izi yazılır
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
    });
    await page.reload();
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("kendi_rotan_state_v1")), { timeout: 10000 }).toContain("THYAO");

    // 2) Diğer cihaz v2 (ASELS) yazar; bu cihaz yenilenince A ile sormadan yükler ve Geri al sunar
    drive.files.push({
      id: "e2e_v2_ak",
      name: "kendi-rotan-yedek-v-e2e_v2_ak.json",
      modifiedTime: "2026-12-22T12:00:00.000Z",
      body: JSON.stringify(env2),
    });
    await page.reload();
    const undoBanner = page.getByTestId("drive-auto-loaded-banner");
    await expect(undoBanner).toBeVisible({ timeout: 10000 });
    await expect(undoBanner).toContainText("Diğer cihazdaki son kayıtlarınız yüklendi");
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("kendi_rotan_state_v1"))).toContain("ASELS");

    // 3) K: Geri al önceki veriyi (THYAO) getirir
    await page.getByTestId("drive-auto-loaded-undo-btn").click();
    await expect(undoBanner).toBeHidden();
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("kendi_rotan_state_v1"))).toContain("THYAO");
  });

  test("B -> C (1440x900): bekleyen kayıtta soru çıkar; Drive'dakini yükle cihaz kopyasını saklar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const env1 = makeSignedEnvelope("THYAO", "3000.00", "2026-12-22T10:00:00.000Z", {
      fileId: "e2e_v1_bc", parentFileId: null, parentChecksumSha256: null,
    });
    const env2 = makeSignedEnvelope("ASELS", "5000.00", "2026-12-22T12:00:00.000Z", {
      fileId: "e2e_v2_bc", parentFileId: "e2e_v1_bc", parentChecksumSha256: env1.checksumSha256,
    });
    const localDirty = makeState("GARAN", "4000.00");

    await setupDriveRoutes(page, [
      { id: "e2e_v1_bc", name: "kendi-rotan-yedek-v-e2e_v1_bc.json", modifiedTime: "2026-12-22T10:00:00.000Z", body: JSON.stringify(env1) },
      { id: "e2e_v2_bc", name: "kendi-rotan-yedek-v-e2e_v2_bc.json", modifiedTime: "2026-12-22T12:00:00.000Z", body: JSON.stringify(env2) },
    ]);

    await page.goto("/");
    await page.evaluate(({ st, meta }) => {
      localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(st));
      localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
      localStorage.setItem("kendi_rotan_drive_sync_meta_v1", JSON.stringify(meta));
    }, {
      st: localDirty,
      meta: {
        dirtyAt: "2026-12-22T11:30:00.000Z", localUpdatedAt: "2026-12-22T11:30:00.000Z",
        lastAutoSyncAt: "2026-12-22T10:00:00.000Z", lastKnownRemoteFileId: "e2e_v1_bc",
        lastKnownRemoteModifiedAt: "2026-12-22T10:00:00.000Z", lastSyncedRemoteChecksum: env1.checksumSha256,
        sessionNeedsRefresh: false,
      },
    });

    await page.reload();
    await expect(page.getByTestId("drive-continue-conflict-prompt")).toBeVisible({ timeout: 10000 });
    await page.getByTestId("drive-conflict-load-remote-btn").click();
    await expect(page.getByTestId("drive-continue-conflict-prompt")).toBeHidden({ timeout: 10000 });
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("kendi_rotan_state_v1"))).toContain("ASELS");
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("kendi_rotan_conflict_copy_v1"))).toContain("GARAN");
  });

  test("B -> D ve H (390x844 mobil): Bu cihazdakini kullan yeni sürüm yazar; yeni boş cihaz sormadan yükler", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const env1 = makeSignedEnvelope("THYAO", "3000.00", "2026-12-22T10:00:00.000Z", {
      fileId: "e2e_v1_bd", parentFileId: null, parentChecksumSha256: null,
    });
    const env2 = makeSignedEnvelope("ASELS", "5000.00", "2026-12-22T12:00:00.000Z", {
      fileId: "e2e_v2_bd", parentFileId: "e2e_v1_bd", parentChecksumSha256: env1.checksumSha256,
    });
    const localDirty = makeState("GARAN", "4000.00");

    const drive = await setupDriveRoutes(page, [
      { id: "e2e_v1_bd", name: "kendi-rotan-yedek-v-e2e_v1_bd.json", modifiedTime: "2026-12-22T10:00:00.000Z", body: JSON.stringify(env1) },
      { id: "e2e_v2_bd", name: "kendi-rotan-yedek-v-e2e_v2_bd.json", modifiedTime: "2026-12-22T12:00:00.000Z", body: JSON.stringify(env2) },
    ]);

    await page.goto("/");
    await page.evaluate(({ st, meta }) => {
      localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(st));
      localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
      localStorage.setItem("kendi_rotan_drive_sync_meta_v1", JSON.stringify(meta));
    }, {
      st: localDirty,
      meta: {
        dirtyAt: "2026-12-22T11:30:00.000Z", localUpdatedAt: "2026-12-22T11:30:00.000Z",
        lastAutoSyncAt: "2026-12-22T10:00:00.000Z", lastKnownRemoteFileId: "e2e_v1_bd",
        lastKnownRemoteModifiedAt: "2026-12-22T10:00:00.000Z", lastSyncedRemoteChecksum: env1.checksumSha256,
        sessionNeedsRefresh: false,
      },
    });

    await page.reload();
    await expect(page.getByTestId("drive-continue-conflict-prompt")).toBeVisible({ timeout: 10000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    await page.getByTestId("drive-conflict-use-device-btn").click();
    await expect(page.getByTestId("drive-continue-conflict-prompt")).toBeHidden({ timeout: 10000 });
    await expect.poll(() => drive.uploadedBodies.length).toBeGreaterThanOrEqual(1);
    expect(drive.uploadedBodies[0]).toContain("GARAN");

    // H: yeni boş cihaz (taban yok, temizleme işareti yok) -> sormadan yükler
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
    });
    await page.reload();
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("kendi_rotan_state_v1")), { timeout: 10000 }).toContain("GARAN");
  });
});
