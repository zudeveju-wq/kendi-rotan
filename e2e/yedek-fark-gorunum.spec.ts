import { expect, test, type Page } from "@playwright/test";
import {
  createBackupEnvelope,
  serializeBackupEnvelope,
  type BackupPayload,
} from "../src/lib/backup/backupEnvelope";
import { seedSamplePortfolio } from "./seedPortfolio.support";

async function openBackupSection(page: Page) {
  await page.goto("/ayarlar", { waitUntil: "domcontentloaded" });
  const details = page.locator('[data-testid="tools-group-backup"]');
  await expect(details).toBeVisible();
  const isOpen = await details.evaluate((el) => (el as HTMLDetailsElement).open);
  if (!isOpen) {
    await details.locator("summary").click();
  }
  await expect(page.locator('[data-testid="drive-file-backup-card"]')).toBeVisible();
}

test.describe("KR-DRIVE-FARK-01 · L12 Görünüm, Gizlilik ve 200 Satır", () => {
  for (const vp of [
    { name: "mobil-390x844", width: 390, height: 844 },
    { name: "masaustu-1440x900", width: 1440, height: 900 },
  ]) {
    for (const theme of ["dark", "light"] as const) {
      test(`L12 (${vp.name}, ${theme}): 200 fark satırı, ilk 5 + Tümünü göster, gizlilik ****, taşma yok`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await seedSamplePortfolio(page);
        await page.addInitScript((t) => {
          window.localStorage.setItem("kendi_rotan_theme", t);
          document.documentElement.setAttribute("data-theme", t);
        }, theme);

        await openBackupSection(page);

        // 200 fark satiri iceren gecerli imzali yedek dosyasi hazirla
        const rawState = await page.evaluate(() => window.localStorage.getItem("kendi_rotan_state_v1"));
        expect(rawState, "Örnek veri okunamadı").toBeTruthy();
        const parsedState = JSON.parse(rawState!) as Record<string, unknown>;
        const extraCashflows = Array.from({ length: 200 }, (_, idx) => ({
          id: `cf-l12-${idx + 1}`,
          flowType: "VARIABLE_EXPENSE",
          category: "FOOD",
          amount: `${150 + idx}.00`,
          currency: "TRY",
          flowDate: "2026-12-15",
          isRecurring: false,
          note: `Uzun gider açıklaması kalemi numara ${idx + 1}`,
        }));
        const envelope = await createBackupEnvelope({
          ...parsedState,
          cashflows: [...((parsedState.cashflows as unknown[]) ?? []), ...extraCashflows],
          fireSettings: { annualExpense: "654321", withdrawalRate: "0.04", expectedRealReturn: "0.05" },
        } as unknown as BackupPayload);
        const backupJson = serializeBackupEnvelope(envelope);

        // Sayfa arayuze baglanmadan secilen dosya islenmez; onizleme acilana kadar yeniden secilir
        const preview = page.locator('[data-testid="backup-restore-preview"]');
        await expect(async () => {
          await page.locator('[data-testid="file-backup-input"]').setInputFiles({
            name: "l12-200-fark.json",
            mimeType: "application/json",
            buffer: Buffer.from(backupJson, "utf8"),
          });
          await expect(preview).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 20_000 });
        await expect(page.locator('[data-testid="restore-diff-unreadable"]')).toHaveCount(0);
        await expect(preview.locator('[data-testid="restore-diff-row"]')).toHaveCount(6);
        await expect(preview.locator('[data-testid="restore-diff-toggle-added"]')).toContainText(
          "Tümünü göster (200)",
        );

        const changedGroup = preview.locator('[data-testid="restore-diff-group-changed"]');
        await expect(preview).toContainText("150,00");
        await expect(changedGroup).toContainText("654.321");

        // Gizlilik modunu ac -> tutarlar **** ile gizlenir
        await page.getByRole("button", { name: "Gizlilik modunu aç" }).first().click();
        await expect(changedGroup).toContainText("****");
        await expect(preview).not.toContainText("150,00");
        await expect(preview).not.toContainText("654.321");

        // Tumunu goster tikla -> 200 satir acilir
        await preview.locator('[data-testid="restore-diff-toggle-added"]').click();
        await expect(preview.locator('[data-testid="restore-diff-row"]')).toHaveCount(201);

        // Yatay tasma yok
        const overflowX = await page.evaluate(
          (w) => document.documentElement.scrollWidth - w,
          vp.width,
        );
        expect(overflowX).toBeLessThanOrEqual(1);
      });
    }
  }
});
