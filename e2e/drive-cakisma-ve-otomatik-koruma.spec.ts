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

test("KR-DRIVE-02-R3: iki dal çatışmada seçilen dalın yerel kalıcılığı, elle yedek, 12 TL gider ve tam 3000ms otomatik senkron sıfır kimlik/POST ile iki dalı korur", async ({
  page,
}) => {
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

  await page.addInitScript(({ stateJson, metaJson }) => {
    if (window.sessionStorage.getItem("__kr_r3_conf_seeded")) return;
    window.sessionStorage.setItem("__kr_r3_conf_seeded", "1");
    window.localStorage.setItem("kendi_rotan_state_v1", stateJson);
    window.localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
    window.localStorage.setItem("kendi_rotan_drive_sync_meta_v1", metaJson);
  }, {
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
  await openBackupCard(page);

  await expect(page.getByTestId("drive-conflict-branches-panel")).toBeVisible();
  await page.getByTestId("drive-conflict-branch-btn-0").click();
  await expect(page.getByTestId("backup-restore-confirm-btn")).toBeVisible();
  await page.getByTestId("backup-restore-confirm-btn").click();
  await expect(page.getByTestId("action-toast-message")).toContainText("yalnızca bu cihaza geri yüklendi");

  // 1) Onaydan hemen sonra secilen Dal 1 (cf-dal-1) yerelde kalici, Dal 2 (cf-dal-2) yok
  await expect.poll(async () => {
    const cfs = await readLocalCashflows();
    return cfs.length === 1 && cfs[0]?.id === "cf-dal-1" && cfs[0]?.note === "Sentetik Dal 1 Kaydi";
  }).toBe(true);
  expect((await readLocalCashflows()).some((c) => c.id === "cf-dal-2")).toBe(false);

  // 2) Yenileme sonrasi secilen Dal 1 korunur, Dal 2 yok, elle yedek engelli
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("drive-sync-attention-bar")).toHaveAttribute("data-attention-state", "conflict");
  const afterReloadCfs = await readLocalCashflows();
  expect(afterReloadCfs.map((c) => c.id)).toEqual(["cf-dal-1"]);
  await openBackupCard(page);
  await page.getByTestId("drive-backup-btn").click();
  await expect(page.getByTestId("backup-error-banner")).toContainText("çakışan");
  expect(drive.getGenerateIdsCalls()).toBe(0);
  expect(drive.getUploadPostCalls()).toBe(0);

  // 3) 12 TL gider ekle -> Dal 1 + tekil 12 TL gider yerelde, Dal 2 yok -> kayittan itibaren tam 3000ms + ag bitisi
  await addSynthetic12TlExpense(page, "R3 Cakisma Gider 12");
  const persistedAt = Date.now();
  const afterExpenseCfs = await readLocalCashflows();
  expect(afterExpenseCfs).toHaveLength(2);
  expect(afterExpenseCfs.filter((c) => c.id === "cf-dal-1" && c.note === "Sentetik Dal 1 Kaydi")).toHaveLength(1);
  expect(afterExpenseCfs.some((c) => c.id === "cf-dal-2")).toBe(false);
  expect(afterExpenseCfs.filter((c) => Number(c.amount) === 12 && c.note === "R3 Cakisma Gider 12")).toHaveLength(1);

  await expect.poll(
    () => drive.getLastListCompletedAt() >= persistedAt + 2900 && drive.getInFlightDriveRequests() === 0,
    { timeout: 7000 },
  ).toBe(true);
  expect(Date.now() - persistedAt).toBeGreaterThanOrEqual(3000);

  // Catisma surer, sifir kimlik uretimi, sifir yukleme, iki dalin icerigi birebir korunur
  await expect(page.getByTestId("drive-sync-attention-bar")).toHaveAttribute("data-attention-state", "conflict");
  expect(drive.getGenerateIdsCalls()).toBe(0);
  expect(drive.getUploadPostCalls()).toBe(0);
  expect(drive.driveFiles.size).toBe(3);
  expect(drive.driveFiles.get("e2e_conf_f1111")?.body).toBe(f1Raw);
  expect(drive.driveFiles.get("e2e_conf_f2222")?.body).toBe(f2Raw);
});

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
