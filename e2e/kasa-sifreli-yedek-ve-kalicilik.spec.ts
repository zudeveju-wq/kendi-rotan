import { expect, test, type Page } from "@playwright/test";

const THEMES = [
  { id: "dark", name: "Koyu tema", attr: "dark" },
  { id: "light", name: "Sıcak açık tema", attr: "light" },
  { id: "system", name: "Sistem teması", attr: "dark" },
] as const;

function makeSyntheticState() {
  return {
    version: 1,
    deviceId: "66666666-6666-4666-8666-666666666666",
    isDemoData: false,
    displayCurrency: "TRY",
    usdTryRate: "39.25",
    portfolios: [{ id: "portfolio-default", name: "Genel Portföy" }],
    holdings: [
      {
        id: "h-p321-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "100",
        marketValueTry: "32000.00",
        costTry: "25000.00",
        updatedAt: "2026-12-13T10:00:00.000Z",
        trades: [
          {
            id: "tr-p321-1",
            side: "buy",
            tradeDate: "2026-12-01",
            quantity: "100",
            unitPrice: "250.00",
            feeAmount: "0",
            currency: "TRY",
            fxAtTradeDate: "39.00",
            costTry: "25000.00",
            costUsdHistorical: "641.03",
          },
        ],
      },
    ],
    cashflows: [
      {
        id: "cf-p321-1",
        flowType: "INCOME",
        category: "SALARY",
        amount: "55000.00",
        currency: "TRY",
        flowDate: "2026-12-10",
        isRecurring: false,
        note: "Sentetik Maas",
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    ],
    netWorthSnapshots: [],
    customCashflowCategories: [],
    fireSettings: {
      annualExpense: "360000.00",
      withdrawalRate: "0.04",
      expectedRealReturn: "0.05",
    },
  };
}

async function openBackupCard(page: Page) {
  await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
  const group = page.getByTestId("tools-group-backup");
  await expect(group).toBeVisible();
  const isOpen = await group.evaluate((el) => (el as HTMLDetailsElement).open);
  if (!isOpen) {
    await group.locator("summary").click();
  }
  await expect(page.getByTestId("drive-file-backup-card")).toBeVisible();
}

async function measureContrast(page: Page, testId: string): Promise<number> {
  return page.getByTestId(testId).evaluate((el) => {
    function readRgba(cssColor: string) {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return { r: 0, g: 0, b: 0, a: 0 };
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return { r: d[0] ?? 0, g: d[1] ?? 0, b: d[2] ?? 0, a: (d[3] ?? 0) / 255 };
    }
    function effectiveBg(node: HTMLElement | null) {
      let cur: HTMLElement | null = node;
      while (cur) {
        const c = readRgba(getComputedStyle(cur).backgroundColor);
        if (c.a > 0.9) return c;
        cur = cur.parentElement;
      }
      return readRgba(getComputedStyle(document.body).backgroundColor);
    }
    function lum(c: { r: number; g: number; b: number }) {
      const ch = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
    }
    const fg = readRgba(getComputedStyle(el).color);
    const bg = effectiveBg(el as HTMLElement);
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

test("Paket 3.2.1-1: zorunlu E2EE kartı, temalar, kontrast, 48px hedefler, klavye, gizlilik, PWA ve F5 kalıcılığı", async ({
  page,
}) => {
  test.setTimeout(30_000);
  await page.addInitScript((raw) => {
    Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
    if (window.sessionStorage.getItem("__p3211_init") === "1") return;
    window.sessionStorage.setItem("__p3211_init", "1");
    window.localStorage.clear();
    window.localStorage.setItem("kendi_rotan_state_v1", raw);
    window.localStorage.setItem("kendi_rotan_theme", "dark");
    window.localStorage.setItem("kr_onboarding_dismissed_v1", "1");
    window.localStorage.setItem("kendi_rotan_privacy", "0");
    window.localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
    window.localStorage.setItem(
      "kendi_rotan_drive_sync_meta_v1",
      JSON.stringify({
        dirtyAt: "2026-12-13T12:00:00.000Z",
        localUpdatedAt: "2026-12-13T12:00:00.000Z",
        lastAutoSyncAt: null,
        lastKnownRemoteModifiedAt: null,
        sessionNeedsRefresh: false,
        e2eeEnabled: true,
        e2eeSyncPaused: true,
      }),
    );
  }, JSON.stringify(makeSyntheticState()));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

  // Kapali ayarlar disinda ana durum rozeti kilitli (yesil degil), en az 48x48px ve eylem cubugu gorunur
  const headerBadge = page.getByTestId("header-backup-status-button");
  await expect(headerBadge).toHaveAttribute("data-sync-state", "locked");
  await expect(headerBadge.locator(".kr-status-dot")).toHaveAttribute("data-tone", "warning");
  await expect(headerBadge).toHaveAttribute("aria-label", /Şifreli yedek kilitli/);
  const badgeBox = await headerBadge.boundingBox();
  expect(badgeBox?.width ?? 0, "header badge min 48px width").toBeGreaterThanOrEqual(48);
  expect(badgeBox?.height ?? 0, "header badge min 48px height").toBeGreaterThanOrEqual(48);

  const attentionBar = page.getByTestId("drive-sync-attention-bar");
  await expect(attentionBar).toBeVisible();
  await expect(attentionBar).toContainText("Şifreli yedekleme parola bekliyor");
  const attentionBtnBox = await page.getByTestId("drive-sync-attention-action-btn").boundingBox();
  expect(attentionBtnBox?.height ?? 0).toBeGreaterThanOrEqual(48);

  // Basarili guncel yedek durumunda hem mobilde hem masaustunde son basari saati gorunur ve 48x48px korunur
  await page.evaluate(() => {
    window.localStorage.setItem(
      "kendi_rotan_drive_sync_meta_v1",
      JSON.stringify({
        dirtyAt: null,
        localUpdatedAt: "2026-12-13T16:25:00.000Z",
        lastAutoSyncAt: "2026-12-13T16:25:00.000Z",
        lastKnownRemoteModifiedAt: "2026-12-13T16:25:00.000Z",
        sessionNeedsRefresh: false,
        e2eeEnabled: false,
        e2eeSyncPaused: false,
      }),
    );
    window.dispatchEvent(new Event("kendi-rotan:drive-sync-meta-changed"));
  });
  await expect(headerBadge).toHaveAttribute("data-sync-state", "synced");
  await expect(headerBadge.locator(".kr-status-dot")).toHaveAttribute("data-tone", "positive");
  await expect(headerBadge).toHaveAttribute("aria-label", /Son başarılı yedek \d{2}:\d{2}/);
  const isDesktopViewport = (page.viewportSize()?.width ?? 0) >= 640;
  if (isDesktopViewport) {
    const visibleBadgeText = await headerBadge.evaluate((el) => (el as HTMLElement).innerText.trim());
    expect(visibleBadgeText).toMatch(/\d{2}:\d{2}/);
  } else {
    await expect(headerBadge.locator('[data-sync-indicator="check"]')).toBeVisible();
  }
  const syncedBox = await headerBadge.boundingBox();
  expect(syncedBox?.width ?? 0, "synced badge min 48px width").toBeGreaterThanOrEqual(48);
  expect(syncedBox?.height ?? 0, "synced badge min 48px height").toBeGreaterThanOrEqual(48);
  const syncedOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(syncedOverflow).toBeLessThanOrEqual(1);

  // Bekleyen ve basarisiz durumlarda asla yesil basari gosterilmez
  await page.evaluate(() => {
    window.localStorage.setItem(
      "kendi_rotan_drive_sync_meta_v1",
      JSON.stringify({
        dirtyAt: "2026-12-13T16:26:00.000Z",
        localUpdatedAt: "2026-12-13T16:26:00.000Z",
        lastAutoSyncAt: "2026-12-13T16:25:00.000Z",
        lastKnownRemoteModifiedAt: "2026-12-13T16:25:00.000Z",
        sessionNeedsRefresh: false,
        e2eeEnabled: false,
        e2eeSyncPaused: false,
      }),
    );
    window.dispatchEvent(new Event("kendi-rotan:drive-sync-meta-changed"));
  });
  await expect(headerBadge).toHaveAttribute("data-sync-state", "pending");
  await expect(headerBadge.locator(".kr-status-dot")).toHaveAttribute("data-tone", "warning");

  await page.evaluate(() => {
    window.localStorage.setItem(
      "kendi_rotan_drive_sync_meta_v1",
      JSON.stringify({
        dirtyAt: "2026-12-13T16:26:00.000Z",
        localUpdatedAt: "2026-12-13T16:26:00.000Z",
        lastAutoSyncAt: "2026-12-13T16:25:00.000Z",
        lastKnownRemoteModifiedAt: "2026-12-13T16:25:00.000Z",
        lastSyncErrorAt: "2026-12-13T16:27:00.000Z",
        sessionNeedsRefresh: false,
        e2eeEnabled: false,
        e2eeSyncPaused: false,
      }),
    );
    window.dispatchEvent(new Event("kendi-rotan:drive-sync-meta-changed"));
  });
  await expect(headerBadge).toHaveAttribute("data-sync-state", "failed");
  await expect(headerBadge.locator(".kr-status-dot")).toHaveAttribute("data-tone", "negative");

  // Kilitli duruma geri alip eylem cubugundan Ayarlar->Yedekleme acilisini dogrula
  await page.evaluate(() => {
    window.localStorage.setItem(
      "kendi_rotan_drive_sync_meta_v1",
      JSON.stringify({
        dirtyAt: "2026-12-13T12:00:00.000Z",
        localUpdatedAt: "2026-12-13T12:00:00.000Z",
        lastAutoSyncAt: null,
        lastKnownRemoteModifiedAt: null,
        sessionNeedsRefresh: false,
        e2eeEnabled: true,
        e2eeSyncPaused: true,
      }),
    );
    window.dispatchEvent(new Event("kendi-rotan:drive-sync-meta-changed"));
  });
  await expect(attentionBar).toBeVisible();

  // PWA manifest ve SW no-cache basliklari korunur (Kabul #24)
  const [swRes, manifestRes] = await Promise.all([
    page.request.get("/sw.js"),
    page.request.get("/manifest.webmanifest"),
  ]);
  expect(swRes.ok()).toBe(true);
  expect(manifestRes.ok()).toBe(true);
  expect(swRes.headers()["cache-control"] ?? "").toContain("no-store");
  expect(manifestRes.headers()["cache-control"] ?? "").toContain("no-store");

  await openBackupCard(page);

  // Acik, koyu ve sistem/OLED temalarinda kontrast ve yatay tasma kontrolu
  for (const theme of THEMES) {
    if (theme.id === "system") {
      await page.emulateMedia({ colorScheme: "dark" });
    }
    await page.getByRole("radio", { name: theme.name }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.attr);

    const statusContrast = await measureContrast(page, "drive-session-status-badge");
    expect(statusContrast, `theme=${theme.id}`).toBeGreaterThanOrEqual(4.5);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `overflow theme=${theme.id}`).toBeLessThanOrEqual(1);
  }

  // Klavye ile parola alanini ac, en az 48px dokunma hedefleri ve kisa parola uyarisi
  const toggleBtn = page.getByTestId("drive-e2ee-passphrase-toggle");
  await toggleBtn.focus();
  await page.keyboard.press("Enter");
  const passInput = page.getByTestId("drive-e2ee-passphrase-input");
  await expect(passInput).toBeVisible();

  for (const id of [
    "drive-e2ee-passphrase-toggle",
    "drive-e2ee-passphrase-input",
    "drive-backup-btn",
    "drive-restore-btn",
    "file-backup-export-btn",
    "file-backup-import-btn",
  ]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box?.height ?? 0, `min 48px height for ${id}`).toBeGreaterThanOrEqual(47.5);
  }

  // Sayisal hizalama (tabular-nums)
  const tabularFontVariant = await page
    .getByTestId("drive-last-backup-status")
    .evaluate((el) => getComputedStyle(el).fontVariantNumeric);
  expect(tabularFontVariant).toContain("tabular-nums");

  // Kisa parola uyarisi ve parolasiz yedekleme (E2EE aktifken) engeli
  await passInput.fill("kisa123");
  await expect(page.getByTestId("drive-e2ee-passphrase-validation")).toBeVisible();
  await expect(page.getByTestId("drive-backup-btn")).toBeDisabled();
  await passInput.fill("");
  await page.getByTestId("drive-backup-btn").click();
  await expect(page.getByTestId("backup-error-banner")).toContainText("kasa parolanızı girin");

  // Gizlilik modu + F5 kalicilik (Kabul #24 ve #25)
  const headerPrivacyBtn = page.locator("header").getByTestId("privacy-toggle-button");
  await headerPrivacyBtn.click();
  await expect(headerPrivacyBtn).toHaveAttribute("aria-pressed", "true");

  // Mobil geri korumasi: standalone PWA modunda Ayarlar'dan geri tusuna basinca Ozet sekmesine doner
  await page.evaluate(() => window.history.back());
  await expect(page.getByRole("button", { name: "Özet", exact: true })).toHaveAttribute("aria-current", "page");

  // F5 kaliciligi + uygulama kapanip acildiginda kaydedilmis islemlerin korunmasi (Kabul #24 ve #25)
  await page.reload();
  await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
  await expect(page.locator("header").getByTestId("privacy-toggle-button")).toHaveAttribute("aria-pressed", "true");

  // Kaydedilmis varlik ve islemler uygulama kapanip acildiginda (F5) korunur (Kabul #25)
  const persisted = await page.evaluate(() => window.localStorage.getItem("kendi_rotan_state_v1"));
  expect(persisted).toContain("THYAO.IS");
  expect(persisted).toContain("tr-p321-1");
  expect(persisted).toContain("55000.00");
});
