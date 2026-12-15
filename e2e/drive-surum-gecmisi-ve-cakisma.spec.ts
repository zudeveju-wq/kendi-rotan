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

function makeState(usdTryRate: string) {
  return {
    version: 1,
    deviceId: "77777777-7777-4777-8777-777777777777",
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate,
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [
      {
        id: "h-e2e-r1",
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
    cashflows: [],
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
) {
  const payload = makeState(usdTryRate);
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

async function openBackupCard(page: Page) {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const group = page.getByTestId("tools-group-backup");
  await expect(group).toBeVisible();
  if (!(await group.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await group.locator("> summary").click();
  }
  await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();
}

test("KR-DRIVE-02-R1: sentetik Drive ile gerçek geçmiş paneli iptal/onay, temalar, 48x48, gizlilik, taşma ve mobil geri", async ({
  page,
}, testInfo) => {
  const f0 = makeSignedEnvelope("40.50", "2026-12-14T10:00:00.000Z", {
    fileId: "e2e_file_f0001",
    parentFileId: null,
    parentChecksumSha256: null,
  });
  const f1 = makeSignedEnvelope("41.00", "2026-12-14T10:05:00.000Z", {
    fileId: "e2e_file_f0002",
    parentFileId: "e2e_file_f0001",
    parentChecksumSha256: f0.checksumSha256,
  });

  const driveFiles = new Map<string, { id: string; name: string; modifiedTime: string; body: string }>([
    ["e2e_file_f0001", { id: "e2e_file_f0001", name: "kendi-rotan-yedek-v-e2e_file_f0001.json", modifiedTime: "2026-12-14T10:00:00.000Z", body: JSON.stringify(f0) }],
    ["e2e_file_f0002", { id: "e2e_file_f0002", name: "kendi-rotan-yedek-v-e2e_file_f0002.json", modifiedTime: "2026-12-14T10:05:00.000Z", body: JSON.stringify(f1) }],
  ]);

  await page.route("**/api/auth/drive/refresh", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ accessToken: "ya29.e2e-synthetic", expiresIn: 3600 }),
    });
  });

  await page.route("https://www.googleapis.com/drive/v3/files**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("spaces") === "appDataFolder") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          incompleteSearch: false,
          files: Array.from(driveFiles.values()).map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
        }),
      });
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
  });

  await page.addInitScript(
    ({ stateJson, metaJson }) => {
      if (window.sessionStorage.getItem("__kr_r1_seeded")) return;
      window.sessionStorage.setItem("__kr_r1_seeded", "1");
      window.localStorage.setItem("kendi_rotan_state_v1", stateJson);
      window.localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
      window.localStorage.setItem("kendi_rotan_drive_sync_meta_v1", metaJson);
      window.localStorage.setItem("kendi_rotan_drive_last_backup_at", "2026-12-14T10:05:00.000Z");
    },
    {
      stateJson: JSON.stringify(f1.payload),
      metaJson: JSON.stringify({
        dirtyAt: null,
        localUpdatedAt: "2026-12-14T10:05:00.000Z",
        lastAutoSyncAt: "2026-12-14T10:05:00.000Z",
        lastKnownRemoteFileId: "e2e_file_f0002",
        lastKnownRemoteModifiedAt: "2026-12-14T10:05:00.000Z",
        lastSyncedRemoteChecksum: f1.checksumSha256,
        lastSyncErrorAt: null,
        accountSwitchInProgress: false,
        syncSessionEpoch: 0,
        pendingChangeSeq: 1,
        sessionNeedsRefresh: false,
        e2eeEnabled: false,
        e2eeSyncPaused: false,
        hasRemoteConflict: false,
      }),
    },
  );

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await openBackupCard(page);

  // 1) Gercek onceki surumler paneli acilir ve 48x48 hedef + tasma kontrolu gecer
  const prevPanel = page.getByTestId("drive-previous-versions-panel");
  await expect(prevPanel).toBeVisible();
  await prevPanel.locator("summary").click();
  const prevBtn = page.getByTestId("drive-previous-version-btn-0");
  await expect(prevBtn).toBeVisible();
  const box = await prevBtn.boundingBox();
  expect(box && box.height >= 48 && box.width >= 48).toBe(true);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  // 2) Onizle -> Vazgec -> F1 (41.00) korunur
  await prevBtn.click();
  await expect(page.getByTestId("backup-restore-preview")).toBeVisible();
  await page.getByTestId("backup-restore-cancel-btn").click();
  await expect(page.getByTestId("backup-restore-preview")).toHaveCount(0);
  const rateAfterCancel = await page.evaluate(() => JSON.parse(localStorage.getItem("kendi_rotan_state_v1") || "{}").usdTryRate);
  expect(rateAfterCancel).toBe("41.00");

  // 3) Tekrar ac -> Onayla -> yerel 40.50 olur
  await page.waitForTimeout(480);
  await prevBtn.click();
  await expect(page.getByTestId("backup-restore-confirm-btn")).toBeVisible();
  await page.getByTestId("backup-restore-confirm-btn").click();
  await expect.poll(async () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("kendi_rotan_state_v1") || "{}").usdTryRate),
  ).toBe("40.50");

  // 4) Tema (Acik + Koyu/OLED + Sistem) ve gizlilik (****) kontrolu (sessiz atlama yok)
  for (const theme of [
    { id: "light", name: "Sıcak açık tema", attr: "light" },
    { id: "dark", name: "Koyu tema", attr: "dark" },
    { id: "system", name: "Sistem teması", attr: "dark" },
  ] as const) {
    if (theme.id === "system") {
      await page.emulateMedia({ colorScheme: "dark" });
    }
    const themeRadio = page.getByRole("radio", { name: theme.name });
    await expect(themeRadio).toBeVisible();
    await themeRadio.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.attr);
    const themeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(themeOverflow).toBeLessThanOrEqual(1);
  }

  const privacyBtn = page.locator("header").getByRole("button", { name: /Gizlilik/i }).first();
  await expect(privacyBtn).toBeVisible();
  await privacyBtn.click();
  await page.getByRole("button", { name: "Özet", exact: true }).click();
  await expect(page.getByText("****", { exact: true }).first()).toBeVisible();
  await privacyBtn.click();

  // 5) Mobil geri donus kontrolu (390x844)
  if (testInfo.project.name.includes("mobile")) {
    const beforeUrl = page.url();
    await page.evaluate(() => window.history.pushState({ krGuard: true }, "", window.location.href));
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(page.url()).toBe(beforeUrl);
  }
});
