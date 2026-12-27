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

interface SyntheticCashflow {
  id: string;
  flowType: "VARIABLE_EXPENSE" | "FIXED_EXPENSE" | "INCOME";
  category: string;
  amount: string;
  currency: "TRY";
  flowDate: string;
  isRecurring: boolean;
  note: string;
  updatedAt: string;
}

function makeState(usdTryRate: string, cashflows: SyntheticCashflow[] = []) {
  return {
    version: 1,
    deviceId: "77777777-7777-4777-8777-777777777777",
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate,
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [
      {
        id: "h-e2e-r3",
        symbol: "ASELS.IS",
        name: "Aselsan",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "10",
        marketValueTry: "12000.00",
        costTry: "9000.00",
        updatedAt: "2026-12-14T09:00:00.000Z",
      },
    ],
    cashflows,
    netWorthSnapshots: [],
    customCashflowCategories: [],
    fireSettings: {
      annualExpense: "360000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

function makeSignedEnvelope(
  usdTryRate: string,
  exportedAt: string,
  chain: { fileId: string; parentFileId: string | null; parentChecksumSha256: string | null },
  cashflows: SyntheticCashflow[] = [],
) {
  const payload = makeState(usdTryRate, cashflows);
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

function parseMultipart(body: string): { id?: string; name?: string; media: string } {
  const parts = body.split("\r\n\r\n");
  const metaJson = (parts[1] ?? "{}").split("\r\n--")[0] ?? "{}";
  const media = (parts[2] ?? "").split("\r\n--")[0] ?? "";
  try {
    const meta = JSON.parse(metaJson) as { id?: string; name?: string };
    return { id: meta.id, name: meta.name, media };
  } catch {
    return { media };
  }
}

async function setupFullSyntheticDrive(
  page: Page,
  initialFiles: Array<{ id: string; name: string; modifiedTime: string; body: string }>,
) {
  const driveFiles = new Map(initialFiles.map((f) => [f.id, f]));
  let idSeq = 0;
  let generateIdsCalls = 0;
  let uploadPostCalls = 0;
  let listCalls = 0;
  let lastListCompletedAt = 0;
  let inFlightDriveRequests = 0;
  let lastUploadedBody = "";

  await page.route("**/api/auth/drive/refresh", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ accessToken: "ya29.e2e-r3", expiresIn: 3600 }),
    });
  });

  await page.route("https://www.googleapis.com/upload/drive/v3/files**", async (route) => {
    uploadPostCalls += 1;
    const raw = route.request().postData() ?? "";
    const parsed = parseMultipart(raw);
    const id = parsed.id ?? `e2e_srv_${uploadPostCalls}`;
    const modifiedTime = "2026-12-14T11:30:00.000Z";
    lastUploadedBody = parsed.media;
    driveFiles.set(id, {
      id,
      name: parsed.name ?? `kendi-rotan-yedek-v-${id}.json`,
      modifiedTime,
      body: parsed.media,
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id, modifiedTime }),
    });
  });

  await page.route("https://www.googleapis.com/drive/v3/files**", async (route) => {
    inFlightDriveRequests += 1;
    try {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
        generateIdsCalls += 1;
        idSeq += 1;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ids: [`e2e_gen_r3_${String(idSeq).padStart(4, "0")}`] }),
        });
        return;
      }
      if (url.searchParams.get("spaces") === "appDataFolder") {
        listCalls += 1;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            incompleteSearch: false,
            files: Array.from(driveFiles.values()).map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
          }),
        });
        lastListCompletedAt = Date.now();
        return;
      }
      const m = url.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
      const found = m ? driveFiles.get(decodeURIComponent(m[1])) : undefined;
      if (!found) {
        await route.fulfill({ status: 404, body: "{}" });
        return;
      }
      if (url.searchParams.get("alt") === "media") {
        await route.fulfill({ status: 200, contentType: "application/json", body: found.body });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: found.id, name: found.name, modifiedTime: found.modifiedTime }),
      });
    } finally {
      inFlightDriveRequests -= 1;
    }
  });

  return {
    driveFiles,
    getGenerateIdsCalls: () => generateIdsCalls,
    getUploadPostCalls: () => uploadPostCalls,
    getListCalls: () => listCalls,
    getLastListCompletedAt: () => lastListCompletedAt,
    getInFlightDriveRequests: () => inFlightDriveRequests,
    getLastUploadedBody: () => lastUploadedBody,
  };
}

async function openBackupCard(page: Page) {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const group = page.getByTestId("tools-group-backup");
  await expect(group).toBeVisible();
  if (!(await group.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await group.locator("> summary").click();
  }
  await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();
}

async function addSynthetic12TlExpense(page: Page, note: string) {
  const budgetTab = page.getByRole("button", { name: "Bütçe & Hedef", exact: true });
  await expect(budgetTab).toBeVisible();
  await expect(budgetTab).toBeEnabled();
  await expect(page.getByTestId("drive-file-backup-card").or(page.getByTestId("overview-compass-card"))).toBeVisible();
  await budgetTab.click();
  await expect(budgetTab).toHaveAttribute("data-active", "true");
  await page.getByTestId("budget-add-cashflow-btn").click();
  const sheet = page.getByTestId("cashflow-add-sheet");
  await expect(sheet).toBeVisible();
  await page.getByTestId("cashflow-amount-input").fill("12");
  await page.getByTestId("cashflow-note-input").fill(note);
  await page.getByTestId("cashflow-submit-btn").click();
  await expect(sheet).toBeHidden();
  await expect.poll(async () =>
    page.evaluate((expectedNote) => {
      const st = JSON.parse(localStorage.getItem("kendi_rotan_state_v1") || "{}");
      return Array.isArray(st.cashflows) && st.cashflows.some((c: { amount?: string; note?: string }) => Number(c.amount) === 12 && c.note === expectedNote);
    }, note),
  ).toBe(true);
}

for (const vp of [
  { label: "masaustu", width: 1440, height: 900 },
  { label: "mobil", width: 390, height: 844 },
]) {
  test(`KR-DRIVE-DAL-01 (${vp.label} ${vp.width}x${vp.height}): seçim öncesi 0 POST korunur; seçim sonrası tek uca iner ve sonraki giderle devam eder`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const f0 = makeSignedEnvelope("40.00", "2026-12-14T09:00:00.000Z", {
      fileId: "e2e_conf_f0000", parentFileId: null, parentChecksumSha256: null,
    });
    const branch1Record: SyntheticCashflow = {
      id: "cf-dal-1", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "101.00", currency: "TRY",
      flowDate: "2026-12-10", isRecurring: false, note: "Sentetik Dal 1 Kaydi", updatedAt: "2026-12-14T09:05:00.000Z",
    };
    const branch2Record: SyntheticCashflow = {
      id: "cf-dal-2", flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE", amount: "202.00", currency: "TRY",
      flowDate: "2026-12-11", isRecurring: false, note: "Sentetik Dal 2 Kaydi", updatedAt: "2026-12-14T09:06:00.000Z",
    };
    const f1 = makeSignedEnvelope("41.10", "2026-12-14T09:05:00.000Z", {
      fileId: "e2e_conf_f1111", parentFileId: "e2e_conf_f0000", parentChecksumSha256: f0.checksumSha256,
    }, [branch1Record]);
    const f2 = makeSignedEnvelope("42.20", "2026-12-14T09:06:00.000Z", {
      fileId: "e2e_conf_f2222", parentFileId: "e2e_conf_f0000", parentChecksumSha256: f0.checksumSha256,
    }, [branch2Record]);
    const f1Raw = JSON.stringify(f1);
    const f2Raw = JSON.stringify(f2);

    const drive = await setupFullSyntheticDrive(page, [
      { id: "e2e_conf_f0000", name: "kendi-rotan-yedek-v-e2e_conf_f0000.json", modifiedTime: "2026-12-14T09:00:00.000Z", body: JSON.stringify(f0) },
      { id: "e2e_conf_f1111", name: "kendi-rotan-yedek-v-e2e_conf_f1111.json", modifiedTime: "2026-12-14T09:05:00.000Z", body: f1Raw },
      { id: "e2e_conf_f2222", name: "kendi-rotan-yedek-v-e2e_conf_f2222.json", modifiedTime: "2026-12-14T09:06:00.000Z", body: f2Raw },
    ]);

    const readLocalCashflows = () =>
      page.evaluate(() => {
        const st = JSON.parse(localStorage.getItem("kendi_rotan_state_v1") || "{}");
        return (Array.isArray(st.cashflows) ? st.cashflows : []) as Array<{ id?: string; amount?: string; note?: string }>;
      });

    await page.addInitScript(({ stateJson, metaJson, seedKey }) => {
      if (window.sessionStorage.getItem(seedKey)) return;
      window.sessionStorage.setItem(seedKey, "1");
      window.localStorage.setItem("kendi_rotan_state_v1", stateJson);
      window.localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
      window.localStorage.setItem("kendi_rotan_drive_sync_meta_v1", metaJson);
    }, {
      seedKey: `__kr_dal01_${vp.label}`,
      stateJson: JSON.stringify(f0.payload),
      metaJson: JSON.stringify({
        dirtyAt: null, localUpdatedAt: "2026-12-14T09:00:00.000Z", lastAutoSyncAt: "2026-12-14T09:00:00.000Z",
        lastKnownRemoteFileId: "e2e_conf_f0000", lastKnownRemoteModifiedAt: "2026-12-14T09:00:00.000Z",
        lastSyncedRemoteChecksum: f0.checksumSha256, lastSyncErrorAt: null, accountSwitchInProgress: false,
        syncSessionEpoch: 0, pendingChangeSeq: 1, sessionNeedsRefresh: false,
        e2eeEnabled: false, e2eeSyncPaused: false, hasRemoteConflict: false,
      }),
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("drive-sync-attention-bar")).toHaveAttribute("data-attention-state", "conflict");
    await openBackupCard(page);
    await expect(page.getByTestId("drive-conflict-branches-panel")).toBeVisible();

    // 1) Secim oncesi: elle yedek engelli, 0 generateIds, 0 POST
    await page.getByTestId("drive-backup-btn").click();
    await expect(page.getByTestId("backup-error-banner")).toContainText("çakışan");
    expect(drive.getGenerateIdsCalls()).toBe(0);
    expect(drive.getUploadPostCalls()).toBe(0);

    // 2) Dal 1 secilir -> bildirim + 1 POST ile M yazilir (Dal 2 kapatilir, A/B bayt bayt korunur)
    await page.getByTestId("drive-conflict-branch-btn-0").click();
    await expect(page.getByTestId("backup-restore-confirm-btn")).toBeVisible();
    await page.getByTestId("backup-restore-confirm-btn").click();
    await expect(page.getByTestId("action-toast-message")).toContainText("Seçiminiz kaydedildi; Google Drive'a yedekleniyor.");

    await expect.poll(() => drive.getUploadPostCalls(), { timeout: 7000 }).toBe(1);
    const mergedEnv = JSON.parse(drive.getLastUploadedBody()) as {
      driveChain?: { parentFileId?: string };
      driveClosedBranches?: Array<{ fileId: string }>;
    };
    expect(mergedEnv.driveChain?.parentFileId).toBe("e2e_conf_f1111");
    expect(mergedEnv.driveClosedBranches?.map((b) => b.fileId)).toEqual(["e2e_conf_f2222"]);
    expect(drive.driveFiles.get("e2e_conf_f1111")?.body).toBe(f1Raw);
    expect(drive.driveFiles.get("e2e_conf_f2222")?.body).toBe(f2Raw);
    await expect.poll(async () => (await readLocalCashflows()).map((c) => c.id)).toEqual(["cf-dal-1"]);

    // 3) Sonraki 12 TL gider -> 1 POST daha (toplam 2), yine tek uc, yatay tasma yok
    await addSynthetic12TlExpense(page, `DAL01 Gider 12 ${vp.label}`);
    await expect.poll(() => drive.getUploadPostCalls(), { timeout: 7000 }).toBe(2);
    expect(drive.driveFiles.size).toBe(5);
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
  });
}

test("KR-DRIVE-02-R3 pozitif kontrol: çatışmasız tek tabanda 12 TL gider 3000ms sonra 1 generateIds ve 1 POST üretir", async ({
  page,
}) => {
  const f0 = makeSignedEnvelope("40.00", "2026-12-14T09:00:00.000Z", {
    fileId: "e2e_pos_f0000", parentFileId: null, parentChecksumSha256: null,
  });
  const drive = await setupFullSyntheticDrive(page, [
    { id: "e2e_pos_f0000", name: "kendi-rotan-yedek-v-e2e_pos_f0000.json", modifiedTime: "2026-12-14T09:00:00.000Z", body: JSON.stringify(f0) },
  ]);

  await page.addInitScript(({ stateJson, metaJson }) => {
    if (window.sessionStorage.getItem("__kr_r3_pos_seeded")) return;
    window.sessionStorage.setItem("__kr_r3_pos_seeded", "1");
    window.localStorage.setItem("kendi_rotan_state_v1", stateJson);
    window.localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
    window.localStorage.setItem("kendi_rotan_drive_sync_meta_v1", metaJson);
  }, {
    stateJson: JSON.stringify(f0.payload),
    metaJson: JSON.stringify({
      dirtyAt: null, localUpdatedAt: "2026-12-14T09:00:00.000Z", lastAutoSyncAt: "2026-12-14T09:00:00.000Z",
      lastKnownRemoteFileId: "e2e_pos_f0000", lastKnownRemoteModifiedAt: "2026-12-14T09:00:00.000Z",
      lastSyncedRemoteChecksum: f0.checksumSha256, lastSyncErrorAt: null, accountSwitchInProgress: false,
      syncSessionEpoch: 0, pendingChangeSeq: 1, sessionNeedsRefresh: false,
      e2eeEnabled: false, e2eeSyncPaused: false, hasRemoteConflict: false,
    }),
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await addSynthetic12TlExpense(page, "R3 Pozitif Kontrol 12");
  await expect.poll(() => drive.getUploadPostCalls(), { timeout: 6000 }).toBe(1);
  expect(drive.getGenerateIdsCalls()).toBe(1);
  const uploadedEnv = JSON.parse(drive.getLastUploadedBody()) as {
    payload?: { cashflows?: Array<{ amount?: string; note?: string }> };
  };
  const matching = (uploadedEnv.payload?.cashflows ?? []).filter(
    (c) => Number(c.amount) === 12 && c.note === "R3 Pozitif Kontrol 12",
  );
  expect(matching).toHaveLength(1);
});

test("J8: Tüm Verileri Temizle yazısı ve /veri-silme kapsamı taşmadan görünür", async ({ page }) => {
  await page.goto("/?tab=araclar", { waitUntil: "domcontentloaded" });
  const dataGroup = page.getByTestId("tools-group-data");
  await dataGroup.locator("summary").click();
  await expect(dataGroup).toContainText("borç, mevduat, portföyler, kategoriler ve finansal özgürlük ayarları");
  await expect(dataGroup).toContainText("Google Drive'a Yedekle");
  const hasOverflowSettings = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasOverflowSettings).toBe(false);

  await page.goto("/veri-silme", { waitUntil: "domcontentloaded" });
  await expect(page.locator("main")).toContainText("Ayarlar → Tüm Verileri Temizle");
  await expect(page.locator("main")).toContainText("borç, mevduat, portföyler, kategoriler ve finansal özgürlük ayarları");
  await expect(page.locator("main")).toContainText("Google Drive'a Yedekle");
  const hasOverflowDeletion = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasOverflowDeletion).toBe(false);
});
