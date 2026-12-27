import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seedSamplePortfolio } from "./seedPortfolio.support";

const SHOT_PHASE = process.env.KR_GORSEL_SHOT_PHASE ?? "";
const SHOT_DIR = path.resolve(process.cwd(), ".work/gorsel-01");

const DRIVE_BADGE_STATES: Array<{ name: string; enabled: "0" | "1"; meta: Record<string, unknown>; expectedState: string }> = [
  { name: "synced", enabled: "1", meta: { dirtyAt: null, localUpdatedAt: "2026-12-27T09:15:00.000Z", lastAutoSyncAt: "2026-12-27T09:15:00.000Z", lastKnownRemoteModifiedAt: "2026-12-27T09:15:00.000Z", sessionNeedsRefresh: false }, expectedState: "synced" },
  { name: "connected_empty", enabled: "1", meta: { dirtyAt: null, localUpdatedAt: null, lastAutoSyncAt: null, lastKnownRemoteModifiedAt: null, sessionNeedsRefresh: false }, expectedState: "connected_empty" },
  { name: "pending", enabled: "1", meta: { dirtyAt: "2026-12-27T09:20:00.000Z", localUpdatedAt: "2026-12-27T09:20:00.000Z", lastAutoSyncAt: "2026-12-27T09:15:00.000Z", lastKnownRemoteModifiedAt: "2026-12-27T09:15:00.000Z", sessionNeedsRefresh: false }, expectedState: "pending" },
  { name: "failed", enabled: "1", meta: { dirtyAt: null, lastSyncErrorAt: "2026-12-27T09:22:00.000Z", sessionNeedsRefresh: false }, expectedState: "failed" },
  { name: "refresh", enabled: "1", meta: { dirtyAt: null, sessionNeedsRefresh: true }, expectedState: "refresh" },
  { name: "locked", enabled: "1", meta: { dirtyAt: null, e2eeEnabled: true, e2eeSyncPaused: true, sessionNeedsRefresh: false }, expectedState: "locked" },
  { name: "conflict", enabled: "1", meta: { dirtyAt: null, hasRemoteConflict: true, sessionNeedsRefresh: false }, expectedState: "conflict" },
  { name: "off", enabled: "0", meta: { dirtyAt: null, sessionNeedsRefresh: false }, expectedState: "off" },
];

async function assertTopbarGeometry(page: Page, viewportWidth: number, label: string) {
  const report = await page.evaluate((vw) => {
    const topbar = document.querySelector("header.kr-topbar");
    if (!topbar) {
      return { missingTopbar: true, overflowX: 0, rects: [] as Array<{ id: string; left: number; right: number; top: number; bottom: number; width: number; height: number }>, overlaps: [] as string[], clipped: [] as string[], smallTargets: [] as string[] };
    }
    const buttons = Array.from(topbar.querySelectorAll<HTMLButtonElement>("button")).filter((btn) => {
      const style = window.getComputedStyle(btn);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const r = btn.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const rects = buttons.map((btn) => {
      const r = btn.getBoundingClientRect();
      return {
        id: btn.getAttribute("data-testid") || btn.getAttribute("aria-label") || "btn",
        left: Number(r.left.toFixed(1)),
        right: Number(r.right.toFixed(1)),
        top: Number(r.top.toFixed(1)),
        bottom: Number(r.bottom.toFixed(1)),
        width: Number(r.width.toFixed(1)),
        height: Number(r.height.toFixed(1)),
      };
    });
    const overlaps: string[] = [];
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOverlap > 0.5 && yOverlap > 0.5) {
          overlaps.push(`${a.id} <-> ${b.id} (${xOverlap.toFixed(1)}x${yOverlap.toFixed(1)}px)`);
        }
      }
    }
    const clipped: string[] = [];
    const smallTargets: string[] = [];
    for (const r of rects) {
      if (r.left < -0.5 || r.right > vw + 0.5) {
        clipped.push(`${r.id} [${r.left}..${r.right}] > ${vw}`);
      }
      if (r.width < 47.5 || r.height < 47.5) {
        smallTargets.push(`${r.id} (${r.width}x${r.height})`);
      }
    }
    const brand = topbar.querySelector<HTMLElement>(".kr-topbar-brand");
    if (brand) {
      const brandStyle = window.getComputedStyle(brand);
      if (brandStyle.display !== "none") {
        const br = brand.getBoundingClientRect();
        for (const r of rects) {
          const xOverlap = Math.min(br.right, r.right) - Math.max(br.left, r.left);
          const yOverlap = Math.min(br.bottom, r.bottom) - Math.max(br.top, r.top);
          if (xOverlap > 0.5 && yOverlap > 0.5) {
            overlaps.push(`brand <-> ${r.id} (${xOverlap.toFixed(1)}x${yOverlap.toFixed(1)}px)`);
          }
        }
      }
    }
    return {
      missingTopbar: false,
      overflowX: document.documentElement.scrollWidth - vw,
      rects,
      overlaps,
      clipped,
      smallTargets,
    };
  }, viewportWidth);

  expect(report.missingTopbar, `${label}: header.kr-topbar bulunamadı`).toBe(false);
  expect(report.overlaps, `${label}: üst çubuk çakışması: ${report.overlaps.join("; ")}`).toEqual([]);
  expect(report.clipped, `${label}: üst çubuk taşması/kesilmesi: ${report.clipped.join("; ")}`).toEqual([]);
  expect(report.smallTargets, `${label}: 48px altı dokunma hedefi: ${report.smallTargets.join("; ")}`).toEqual([]);
  expect(report.overflowX, `${label}: yatay taşma (${report.overflowX}px)`).toBeLessThanOrEqual(1);
}

test.describe("KR-GORSEL-01 · K1, K5, K6 Görsel ve Kontrast Kapısı", () => {
  test("K1: 360/390/412 px genişlikte Drive rozetinin tüm durumlarında ve Telefona Kur görünürken üst çubuk çakışmaz ve taşmaz", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-390x844", "Yalnız mobil genişliklerde çalışır.");
    test.setTimeout(120_000);

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
    await page.waitForTimeout(300);

    // E3: Sahte beforeinstallprompt ile "Telefona Kur" düğmesini görünür yap
    await page.evaluate(() => {
      const ev = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt?: () => Promise<void>;
        userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
      };
      ev.prompt = async () => {};
      ev.userChoice = Promise.resolve({ outcome: "dismissed" });
      window.dispatchEvent(ev);
    });
    const installBtn = page.getByTestId("pwa-install-button");
    await expect(installBtn).toBeVisible();

    for (const width of [360, 390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      const installBox = await installBtn.boundingBox();
      expect(installBox?.width ?? 0, `K1 ${width}px pwa-install-button min 48px width`).toBeGreaterThanOrEqual(47.5);
      expect(installBox?.height ?? 0, `K1 ${width}px pwa-install-button min 48px height`).toBeGreaterThanOrEqual(47.5);
      expect((installBox?.x ?? 0) + (installBox?.width ?? 0), `K1 ${width}px pwa-install-button taşma`).toBeLessThanOrEqual(width + 0.5);

      for (const stateCase of DRIVE_BADGE_STATES) {
        await page.evaluate(
          ({ enabled, meta }) => {
            window.localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", enabled);
            window.localStorage.setItem("kendi_rotan_drive_sync_meta_v1", JSON.stringify(meta));
            window.dispatchEvent(new Event("kendi-rotan:drive-sync-meta-changed"));
          },
          { enabled: stateCase.enabled, meta: stateCase.meta },
        );
        await expect(page.getByTestId("header-backup-status-button")).toHaveAttribute(
          "data-sync-state",
          stateCase.expectedState,
        );
        await assertTopbarGeometry(page, width, `K1 ${width}px / ${stateCase.name}`);
      }
    }
  });

  test("K5: Açık tema açılmış akordeon başlığı ve koyu tema .kr-tone-accent kontrastı geçiş sonrası >= 4,5:1 (3 koşu)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-1440x900", "Masaüstü projede 3 ardışık koşu yeterli.");
    test.setTimeout(120_000);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

    // Gerçek arayüzle aylık tekrarlayan bir gider ekle (.kr-tone-accent "Tekrarlayan" rozeti)
    await page.getByRole("button", { name: "Bütçe & Hedef", exact: true }).click();
    await page.getByTestId("budget-add-cashflow-btn").click();
    await page.getByTestId("cashflow-repeat-monthly").check();
    await page.getByTestId("cashflow-amount-input").fill("1250");
    await page.getByTestId("cashflow-note-input").fill("Kontrast Kira");
    await page.getByTestId("cashflow-submit-btn").click();
    await expect(page.locator(".kr-tone-accent").first()).toBeVisible();

    // Pozitif getirili bir varlık ekleyerek açılmış akordeon başlığında yeşil metin oluştur
    await page.evaluate(() => {
      const raw = window.localStorage.getItem("kendi_rotan_state_v1");
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const portfolios = Array.isArray(parsed.customPortfolios) ? parsed.customPortfolios : [];
      const defaultId = (portfolios[0] as { id?: string } | undefined)?.id ?? "default";
      parsed.holdings = [
        {
          id: "k5-holding-1",
          portfolioId: defaultId,
          symbol: "THYAO",
          name: "Türk Hava Yolları",
          assetClass: "BIST",
          currency: "TRY",
          quantity: "100",
          marketValueTry: "35000.00",
          costTry: "25000.00",
          updatedAt: "2026-12-27T09:00:00.000Z",
        },
      ];
      window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(parsed));
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();

    for (let run = 1; run <= 3; run += 1) {
      // 1) Koyu temada Bütçe & Hedef içindeki .kr-tone-accent
      await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
      await page.getByRole("radio", { name: "Koyu tema" }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.getByRole("button", { name: "Bütçe & Hedef", exact: true }).click();
      await page.waitForTimeout(220);

      const darkAccentCount = await page.locator(".kr-tone-accent").count();
      expect(darkAccentCount, `Koşu ${run}: .kr-tone-accent bulunamadı`).toBeGreaterThan(0);
      const darkResult = await new AxeBuilder({ page }).include(".kr-tone-accent").withRules(["color-contrast"]).analyze();
      expect(
        darkResult.violations,
        `Koşu ${run} koyu tema .kr-tone-accent kontrast ihlali: ${JSON.stringify(darkResult.violations)}`,
      ).toHaveLength(0);

      // 2) Açık temada Varlıklarım içindeki açılmış akordeon başlığı
      await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
      await page.getByRole("radio", { name: "Sıcak açık tema" }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await page.getByRole("button", { name: "Varlıklarım", exact: true }).click();
      const firstToggle = page.locator(".kr-accordion-trigger").first();
      await expect(firstToggle).toBeVisible();
      if ((await firstToggle.getAttribute("aria-expanded")) !== "true") {
        await firstToggle.click();
      }
      await expect(firstToggle).toHaveAttribute("aria-expanded", "true");
      await page.waitForTimeout(220);

      const lightResult = await new AxeBuilder({ page })
        .include('.kr-accordion-trigger[aria-expanded="true"]')
        .withRules(["color-contrast"])
        .analyze();
      expect(
        lightResult.violations,
        `Koşu ${run} açık tema açılmış akordeon kontrast ihlali: ${JSON.stringify(lightResult.violations)}`,
      ).toHaveLength(0);
    }
  });

  test("K6: Ayarlar, Bütçe ve Varlıklarım dolu verilerle koyu/açık temada taşma ve üst çubuk çakışması içermez", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const vw = testInfo.project.name === "mobile-390x844" ? 390 : 1440;
    if (SHOT_PHASE) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
    }
    await seedSamplePortfolio(page);
    await page.addInitScript(() => {
      const raw = window.localStorage.getItem("kendi_rotan_state_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const ym = new Date().toISOString().slice(0, 7);
        parsed.debts = [
          {
            id: "debt-seed-1",
            title: "Örnek Kredi Kartı",
            kind: "credit_card",
            currency: "TRY",
            remainingAmount: "18500.00",
            includeInNetWorth: true,
            autoPayEnabled: false,
            autoPostToCashflow: false,
            processedMonths: [],
            status: "active",
            dueDay: 15,
            firstDueDate: `${ym}-15`,
            updatedAt: "2026-12-27T09:00:00.000Z",
          },
        ];
        parsed.besContracts = [
          {
            id: "bes-seed-1",
            provider: "Garanti BBVA Emeklilik",
            label: "Örnek BES Sözleşmesi",
            startDate: "2023-01-01",
            funds: [{ symbol: "GEH", weightPercent: "100" }],
            stateContributionMode: "FUND_UNIT",
            stateSymbol: "GHI",
            stateContributionCurrentTry: "18000",
            stateContributionPrincipalTry: "15000",
            recurringPlan: {
              enabled: true,
              paused: false,
              amountTry: "5000",
              dayOfMonth: 10,
              paymentMethod: "BANK_ACCOUNT",
            },
            createdAt: "2023-01-01T00:00:00.000Z",
            updatedAt: "2026-12-27T09:00:00.000Z",
          },
        ];
        window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(parsed));
      }
      window.localStorage.setItem("kendi_rotan_drive_auto_sync_enabled", "1");
      window.localStorage.setItem(
        "kendi_rotan_drive_sync_meta_v1",
        JSON.stringify({
          dirtyAt: null,
          localUpdatedAt: "2026-12-27T09:15:00.000Z",
          lastAutoSyncAt: "2026-12-27T09:15:00.000Z",
          lastKnownRemoteModifiedAt: "2026-12-27T09:15:00.000Z",
          sessionNeedsRefresh: false,
        }),
      );
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan", exact: true })).toBeVisible();
    await expect(page.getByText("Kayıtlı verileriniz okunamadı")).toHaveCount(0);
    await expect(page.getByTestId("storage-protection-banner")).toHaveCount(0);

    // E2: Masaüstünde mobil durum simgesi gizli olmalı (sm:hidden)
    if (vw >= 640) {
      const indicator = page.locator('[data-testid="header-backup-status-button"] [data-sync-indicator]');
      if ((await indicator.count()) > 0) {
        await expect(indicator).toBeHidden();
      }
    }

    const themes = [
      { radio: "Koyu tema", key: "dark" },
      { radio: "Sıcak açık tema", key: "light" },
    ] as const;
    const tabs = [
      { label: "Ayarlar", key: "ayarlar" },
      { label: "Bütçe & Hedef", key: "butce" },
      { label: "Varlıklarım", key: "varliklarim" },
    ] as const;

    const failures: string[] = [];
    for (const theme of themes) {
      await page.getByRole("button", { name: "Ayarlar", exact: true }).click();
      await page.getByRole("radio", { name: theme.radio }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme.key);

      for (const tab of tabs) {
        await page.getByRole("button", { name: tab.label, exact: true }).click();
        await page.waitForTimeout(180);
        if (tab.key === "butce") {
          await expect(page.getByText("Örnek Kredi Kartı")).toBeVisible();
        }
        if (tab.key === "varliklarim") {
          await expect(page.getByText("Örnek BES Sözleşmesi")).toBeVisible();
        }
        if (SHOT_PHASE) {
          const shotPath = path.join(SHOT_DIR, `${SHOT_PHASE}-${vw}-${theme.key}-${tab.key}.png`);
          await page.screenshot({ path: shotPath, fullPage: true });
        }
        try {
          await assertTopbarGeometry(page, vw, `K6 ${vw}px ${theme.key} ${tab.key}`);
        } catch (err) {
          failures.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
