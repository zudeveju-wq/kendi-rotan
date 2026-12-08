"use client";

import React, { useRef } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  buildSystemBrowserSettingsUrl,
  formatBackupDateTimeTr,
} from "./backupUiHelpers";
import { RestorePreviewConfirmCard } from "./RestorePreviewConfirmCard";
import { useDriveAndFileBackup } from "./useDriveAndFileBackup";

export interface DriveAndFileBackupCardProps {
  state: StoredAppState;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
}

/**
 * Tek tıkla Google Drive (gizli appDataFolder) ve Cihaza / iCloud'a Dosya (.json) Yedekleme kartı.
 */
export function DriveAndFileBackupCard({
  state,
  onRestoreState,
}: DriveAndFileBackupCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backup = useDriveAndFileBackup(state, onRestoreState);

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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={backup.driveDisabled}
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
              ? "Drive Yedeği Okunuyor..."
              : "Google Drive'dan Geri Yükle"}
          </button>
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
        <RestorePreviewConfirmCard
          preview={backup.pendingRestore}
          busy={backup.busyAction !== null}
          onConfirm={backup.handleConfirmRestore}
          onCancel={backup.handleCancelRestore}
        />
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
