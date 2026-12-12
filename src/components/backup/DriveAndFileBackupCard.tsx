"use client";

import React, { useEffect, useRef } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";
import {
  buildSystemBrowserSettingsUrl,
  formatBackupDateTimeTr,
} from "./backupUiHelpers";
import { DriveNewerBackupBanner } from "./DriveNewerBackupBanner";
import { RestorePreviewConfirmCard } from "./RestorePreviewConfirmCard";
import type { DriveAutoSyncController } from "./useDriveAutoSync";
import { useDriveAndFileBackup } from "./useDriveAndFileBackup";

export interface DriveAndFileBackupCardProps {
  state: StoredAppState;
  onRestoreState: (nextState: Partial<StoredAppState>) => boolean | void;
  driveAutoSync?: DriveAutoSyncController;
}

/**
 * Tek tıkla Google Drive (gizli appDataFolder) ve Cihaza / iCloud'a Dosya (.json) Yedekleme kartı.
 */
export function DriveAndFileBackupCard({
  state,
  onRestoreState,
  driveAutoSync,
}: DriveAndFileBackupCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const restorePreviewRef = useRef<HTMLDivElement | null>(null);
  const backup = useDriveAndFileBackup(state, onRestoreState, driveAutoSync);
  const { autoSync } = backup;
  const trimmedPassphraseLen = backup.drivePassphrase.trim().length;
  const isPassphraseTooShort =
    trimmedPassphraseLen > 0 && trimmedPassphraseLen < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH;

  useEffect(() => {
    if (backup.pendingRestore && restorePreviewRef.current?.scrollIntoView) {
      restorePreviewRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [backup.pendingRestore]);

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.currentTarget.value = "";
    if (file) {
      backup.handleFileSelected(file);
    }
  };

  return (
    <section
      aria-label="Yedekleme ve Geri Yükleme"
      data-testid="drive-file-backup-card"
      className="kr-card p-4 space-y-4"
    >
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-slate-900">Yedekleme ve Geri Yükleme</h2>
        <p className="text-xs text-slate-600">
          Verilerinizi şifre veya kod ezberlemeden kendi Google Drive hesabınıza ya da cihazınıza
          (.json) tek dokunuşla yedekleyin.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Google Drive Yedeği (Tek Tık, Sıfır Kod)
            </h3>
            <span
              data-testid="drive-last-backup-status"
              className="text-xs text-slate-600 kr-tabular"
            >
              {backup.lastDriveBackupAt
                ? `Son yedek: ${formatBackupDateTimeTr(backup.lastDriveBackupAt)}`
                : "Henüz Google Drive yedeği alınmadı"}
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Yedeğiniz yalnızca kendi Google hesabındaki gizli uygulama klasörüne (
            <code className="font-mono text-[11px]">drive.appdata</code>) kaydedilir. Diğer Drive
            dosyalarınıza asla erişilmez ve verileriniz Kendi Rotan sunucularından geçmez.
          </p>
        </div>

        {backup.driveConfigured && !backup.isWebView ? (
          <div className="rounded-md border border-slate-200 bg-white p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-slate-900">
                  Otomatik Google Drive Yedekleme
                </p>
                <p
                  data-testid="drive-last-auto-sync-status"
                  className="text-[11px] text-slate-600 kr-tabular"
                >
                  {autoSync.isAutoSyncing
                    ? "Otomatik yedekleniyor..."
                    : autoSync.syncMeta.lastAutoSyncAt
                      ? `Son otomatik senkron: ${formatBackupDateTimeTr(autoSync.syncMeta.lastAutoSyncAt)}`
                      : autoSync.autoSyncEnabled
                        ? "Değişiklik yaptığınızda 3 sn içinde otomatik yedeklenir."
                        : "Google Drive ile bağlandığınızda otomatik yedekleme açılır."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoSync.autoSyncEnabled}
                aria-label="Otomatik Google Drive Yedekleme"
                data-testid="drive-auto-sync-toggle"
                onClick={() => autoSync.toggleAutoSync(!autoSync.autoSyncEnabled)}
                className={`kr-touch-btn min-h-[48px] rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
                  autoSync.autoSyncEnabled
                    ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                    : "border-slate-300 bg-slate-100 text-slate-700"
                }`}
              >
                {autoSync.autoSyncEnabled ? "Açık" : "Kapalı"}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {autoSync.syncMeta.dirtyAt ? (
                <span
                  role="status"
                  data-testid="drive-pending-changes-badge"
                  className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900 kr-tabular"
                >
                  Senkron bekleyen değişiklik var (
                  {formatBackupDateTimeTr(autoSync.syncMeta.dirtyAt)})
                </span>
              ) : null}

              {autoSync.syncMeta.e2eeSyncPaused ? (
                <span
                  role="status"
                  data-testid="drive-e2ee-sync-paused-badge"
                  className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900"
                >
                  E2EE yedek koruması aktif: parolanızı girmeden otomatik senkron duraklatıldı.
                </span>
              ) : null}

              {autoSync.autoSyncEnabled && autoSync.syncMeta.sessionNeedsRefresh ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    role="status"
                    data-testid="drive-session-refresh-badge"
                    className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700"
                  >
                    Google Drive oturumu yenileme bekliyor
                  </span>
                  <button
                    type="button"
                    disabled={backup.driveDisabled}
                    onClick={backup.handleDriveRefreshSession}
                    data-testid="drive-session-refresh-btn"
                    className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-1.5 text-xs font-semibold"
                  >
                    Oturumu Yenile
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {!backup.hasExternalAutoSync ? <DriveNewerBackupBanner driveAutoSync={autoSync} /> : null}

        {!backup.driveConfigured ? (
          <p
            role="status"
            data-testid="drive-not-configured-notice"
            className="kr-alert-info text-xs"
          >
            Google Drive yedeği bu kurulumda henüz aktif değil. Aşağıdaki Cihaza / iCloud&apos;a
            Dosya Yedeği (.json) seçeneğini tam güvenceyle kullanabilirsiniz.
          </p>
        ) : null}

        {backup.isWebView ? (
          <div
            role="status"
            data-testid="drive-webview-warning"
            className="kr-alert-info space-y-2 text-xs"
          >
            <p>
              Google güvenlik kuralları gereği uygulama içi tarayıcıda Google girişine izin vermez.
              Tek tıkla Drive yedeği için bu sayfayı Chrome veya Safari gibi sistem tarayıcısında
              açabilir ya da aşağıdaki Dosya Yedeği (.json) alternatifini hemen kullanabilirsiniz.
            </p>
            <a
              href={buildSystemBrowserSettingsUrl()}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="drive-open-system-browser"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-3 py-2 text-xs font-semibold"
            >
              Sistem Tarayıcısında Aç
            </a>
          </div>
        ) : null}

        <div className="rounded-md border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="text-xs font-medium leading-relaxed text-slate-800">
              İsteğe Bağlı E2EE Yedek Parolası (AES-256-GCM + Argon2id)
            </span>
            <button
              type="button"
              onClick={() => backup.setPassphraseOpen((prev) => !prev)}
              aria-expanded={backup.passphraseOpen}
              data-testid="drive-e2ee-passphrase-toggle"
              className="shrink-0 py-1 text-xs font-semibold text-slate-700 underline underline-offset-2"
            >
              {backup.passphraseOpen ? "Gizle" : "Parola Ekle / Çöz"}
            </button>
          </div>
          {backup.passphraseOpen ? (
            <div className="space-y-2 pt-0.5">
              <input
                type="password"
                autoComplete="new-password"
                minLength={MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH}
                value={backup.drivePassphrase}
                onChange={(e) => backup.setDrivePassphrase(e.target.value)}
                placeholder={`Boş bırakırsanız tek tıkla şifresiz Drive yedeği alınır (en az ${MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter)`}
                data-testid="drive-e2ee-passphrase-input"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900"
              />
              {isPassphraseTooShort ? (
                <p
                  role="status"
                  data-testid="drive-e2ee-passphrase-validation"
                  className="text-[11px] font-medium text-amber-800"
                >
                  Yedek parolası en az {MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakter olmalıdır.
                </p>
              ) : null}
              <p className="text-[11px] text-slate-600">
                En az {MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH} karakterlik parola girerseniz yedeğiniz
                cihazınızdan çıkmadan AES-256-GCM + Argon2id ile şifrelenir. Parola sunucuya
                gönderilmez; geri yüklerken aynı parolayı girmeniz gerekir.
              </p>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={backup.driveDisabled || isPassphraseTooShort}
            onClick={backup.handleDriveBackup}
            data-testid="drive-backup-btn"
            className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
          >
            {backup.busyAction === "drive_backup"
              ? "Google Drive'a Yedekleniyor..."
              : "Google Drive'a Yedekle"}
          </button>
          <button
            type="button"
            disabled={backup.driveDisabled}
            onClick={backup.handleDriveRestore}
            data-testid="drive-restore-btn"
            className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
          >
            {backup.busyAction === "drive_restore"
              ? "Drive kontrol ediliyor..."
              : "Google Drive'dan Geri Yükle"}
          </button>
          {autoSync.autoSyncEnabled || Boolean(backup.lastDriveBackupAt) ? (
            <>
              <button
                type="button"
                disabled={backup.driveDisabled}
                onClick={backup.handleDriveSwitchAccount}
                data-testid="drive-switch-account-btn"
                className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-medium"
              >
                Hesap Değiştir
              </button>
              <button
                type="button"
                disabled={backup.driveDisabled}
                onClick={backup.handleDriveDisconnect}
                data-testid="drive-disconnect-btn"
                className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-medium"
              >
                Bağlantıyı Kes
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-slate-900">
            Cihaza / iCloud&apos;a Dosya Yedeği (.json)
          </h3>
          <p className="text-xs text-slate-600">
            Tüm portföy, işlem, gelir-gider ve hedef verilerinizi bütünlük doğrulamalı tek bir
            <code className="font-mono text-[11px]"> .json </code>
            dosyası olarak kaydedin veya cihazınızdan geri yükleyin.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileInputChange}
          data-testid="file-backup-input"
          aria-label="Yedek dosyası seç"
          style={{ display: "none" }}
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={backup.isBusy}
            onClick={backup.handleFileExport}
            data-testid="file-backup-export-btn"
            className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
          >
            {backup.busyAction === "file_export"
              ? "Yedek Dosyası Hazırlanıyor..."
              : "Yedek Dosyası İndir (.json)"}
          </button>
          <button
            type="button"
            disabled={backup.isBusy}
            onClick={() => fileInputRef.current?.click()}
            data-testid="file-backup-import-btn"
            className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
          >
            {backup.busyAction === "file_import"
              ? "Dosya Doğrulanıyor..."
              : "Yedek Dosyasından Geri Yükle"}
          </button>
        </div>
      </div>

      {backup.pendingRestore ? (
        <div ref={restorePreviewRef}>
          <RestorePreviewConfirmCard
            preview={backup.pendingRestore}
            busy={backup.busyAction !== null}
            onConfirm={backup.handleConfirmRestore}
            onCancel={backup.handleCancelRestore}
          />
        </div>
      ) : null}

      {backup.errorMsg ? (
        <div className="space-y-2">
          <p role="alert" data-testid="backup-error-banner" className="kr-alert-error">
            {backup.errorMsg}
          </p>
          {backup.lastFailedIntent && backup.driveConfigured && !backup.isWebView ? (
            <button
              type="button"
              disabled={backup.driveDisabled}
              onClick={backup.handleDriveRedirectFallback}
              data-testid="drive-redirect-fallback-btn"
              className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 py-2 text-sm font-semibold"
            >
              Aynı Sekmede Google ile Bağlan
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
