import fs from "node:fs";
import { expect, test } from "@playwright/test";

test.describe("Faz 9B — Sıfır Cihazdan Kurtarma Tatbikatı (Recovery Drill)", () => {
  test("kasa oluştur -> varlık/snapshot ekle -> şifreli yedek indir -> sıfırla -> geri yükle -> Gizlilik Modu", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Kendi Rotan" })).toBeVisible();

    // 1. Kompakt şeritten hızlı giriş çekmecesini aç, varlık + aylık net varlık snapshot ekle
    await page.getByTestId("overview-quick-entry-toggle").click();
    await page.getByTestId("quick-kind-asset").click();
    await page.getByTestId("quick-preset-2").click();
    await expect(page.getByTestId("quick-entry-status")).toContainText("Varlık eklendi.");

    await page.getByTestId("quick-kind-snapshot").click();
    await page.getByTestId("snapshot-month").fill("2026-11");
    await page.getByTestId("quick-preset-1").click();
    await expect(page.getByTestId("quick-entry-status")).toContainText("Aylık net varlık kaydedildi.");

    const snapshotRow = page.getByTestId("net-worth-snapshot").first();
    await expect(snapshotRow).toContainText("2026-11");
    await expect(snapshotRow).toContainText("5.000,00 TL");

    // 2. TR & Gizlilik sekmesinde kurtarma anahtarı + parola ile şifreli yedek indir
    await page.getByRole("button", { name: "TR & Gizlilik", exact: true }).click();
    await expect(page.getByTestId("privacy-backup-sheet")).toBeVisible();
    await expect(page.getByTestId("vault-restore-device-input")).toBeHidden();

    await page.getByTestId("vault-generate-code-btn").click();
    const recoveryCode = await page.getByTestId("vault-recovery-code-input").inputValue();
    expect(recoveryCode).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);

    const passphrase = "DrillParola2026!";
    await page.getByTestId("vault-passphrase-input").fill(passphrase);

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("vault-download-backup-btn").click();
    const download = await downloadPromise;

    const backupPath = testInfo.outputPath("recovery-drill-backup.json");
    await download.saveAs(backupPath);
    const backupText = fs.readFileSync(backupPath, "utf8");
    const backupJson = JSON.parse(backupText) as { schema?: string; backupFormatVersion?: number };

    expect(backupJson.schema).toBe("kendi-rotan/recovery/v1");
    expect(backupJson.backupFormatVersion).toBe(2);
    expect(backupText).not.toContain("THYAO.IS");
    expect(backupText).not.toContain(passphrase);
    expect(backupText).not.toContain(recoveryCode);
    expect(backupText).not.toContain("2026-11");

    // 3. Sıfır cihaz simülasyonu: tüm yerel depolamayı temizle ve sayfayı yenile
    await page.evaluate(() => {
      window.localStorage.clear();
      window.sessionStorage.clear();
    });
    await page.reload();
    await page.getByTestId("overview-quick-entry-toggle").click();
    await expect(page.getByTestId("net-worth-snapshot")).toHaveCount(0);

    // 4. Yanlış parola ile geri yükleme denemesi reddedilmeli ve kasa bozulmamalı
    await page.getByRole("button", { name: "TR & Gizlilik", exact: true }).click();
    await page.getByRole("tab", { name: "Kasayı Aç & Geri Yükle" }).click();
    await page.getByTestId("vault-recovery-code-input").fill(recoveryCode);
    await page.getByTestId("vault-passphrase-input").fill("YanlisParola!");
    await page.getByTestId("vault-restore-file-input").setInputFiles(backupPath);

    await expect(page.getByTestId("vault-error-msg")).toContainText("Mevcut kasa veriniz korunmuştur");

    // 5. Doğru parola ile indirilen şifreli yedekten geri yükle
    await page.getByTestId("vault-passphrase-input").fill(passphrase);
    await page.getByTestId("vault-restore-file-input").setInputFiles(backupPath);

    await expect(page.getByTestId("vault-status-msg")).toContainText("geri yüklendi");

    // 6. Özet sekmesinde snapshot ve değerlerin birebir geri geldiğini doğrula
    await page.getByRole("button", { name: "Özet", exact: true }).click();
    await page.getByTestId("overview-quick-entry-toggle").click();
    const restoredSnapshot = page.getByTestId("net-worth-snapshot").first();
    await expect(restoredSnapshot).toContainText("2026-11");
    await expect(restoredSnapshot).toContainText("5.000,00 TL");

    // 7. Gizlilik Modu (****) açıldığında Finansal Röntgen ve snapshot tutarı maskelenmeli
    const privacyBtn = page.getByTestId("privacy-toggle-button");
    await privacyBtn.click();
    await expect(privacyBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("financial-xray-card")).toContainText("****");
    await expect(restoredSnapshot).toContainText("****");
    await expect(restoredSnapshot).not.toContainText("5.000");
  });
});
