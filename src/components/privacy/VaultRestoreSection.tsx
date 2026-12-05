"use client";

import React from "react";

export interface VaultRestoreSectionProps {
  deviceId: string;
  restoreDeviceId: string;
  onRestoreDeviceIdChange: (value: string) => void;
  busy: boolean;
  restoringVault: boolean;
  restoringFile: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onRestoreFromVault: () => void;
  onRestoreFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  errorMessage?: string | null;
}

/**
 * Tek kasa anahtari ile yeni cihazda geri yukleme ve gelismis eski cihaz kimligi kurtarma bolumu.
 */
export function VaultRestoreSection({
  deviceId,
  restoreDeviceId,
  onRestoreDeviceIdChange,
  busy,
  restoringVault,
  restoringFile,
  fileInputRef,
  onRestoreFromVault,
  onRestoreFileChange,
  errorMessage = null,
}: VaultRestoreSectionProps) {
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onRestoreFromVault}
          disabled={busy}
          data-testid="vault-restore-btn"
          className="kr-btn-primary kr-tabular"
        >
          {restoringVault ? "Çözülüyor..." : "Kasamı Aç & Geri Yükle"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={onRestoreFileChange}
          data-testid="vault-restore-file-input"
          className="sr-only"
          aria-label="Şifreli yedek JSON dosyası seç"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          data-testid="vault-restore-file-btn"
          className="kr-touch-btn kr-tabular rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
        >
          {restoringFile ? "Çözülüyor..." : "Şifreli Dosyadan Geri Yükle (.json)"}
        </button>
      </div>
      {errorMessage ? (
        <p role="alert" data-testid="vault-error-msg" className="kr-alert-error">
          {errorMessage}
        </p>
      ) : null}

      <details className="pt-1 text-xs text-slate-600" data-testid="vault-advanced-details">
        <summary className="flex min-h-[48px] cursor-pointer items-center py-1 font-semibold text-slate-700 hover:underline">
          Eski Cihaz Kimliği ile Kurtar
        </summary>
        <div className="mt-2 space-y-2 rounded-md border border-slate-200 bg-white p-2.5">
          <p className="text-xs text-slate-700">
            Yerel Cihaz Kimliği:{" "}
            <span data-testid="vault-device-id" className="font-mono">
              {deviceId}
            </span>
          </p>
          <div>
            <label
              htmlFor="vault-restore-device-id"
              className="block text-xs font-semibold text-slate-800"
            >
              Kaynak Cihaz Kimliği (Yalnızca eski sürüm kasalar için)
            </label>
            <input
              id="vault-restore-device-id"
              data-testid="vault-restore-device-input"
              type="text"
              value={restoreDeviceId}
              onChange={(e) => onRestoreDeviceIdChange(e.target.value)}
              placeholder="Örn: 550e8400-e29b-... (opsiyonel)"
              className="input-field mt-1 font-mono"
              autoComplete="off"
            />
          </div>
        </div>
      </details>
    </div>
  );
}
