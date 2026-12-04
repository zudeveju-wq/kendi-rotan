"use client";

import React, { useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import {
  createEncryptedBackupDownload,
  decryptUploadedBackup,
  encryptAndSyncVault,
  fetchAndDecryptVault,
  generateClientRecoveryCode,
} from "@/components/privacy/vaultClient";

export interface PrivacyAndBackupSheetProps {
  state: StoredAppState;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
}

/**
 * Zero-Knowledge E2EE Kasa Senkronizasyonu, Sifreli Yedekleme ve Cihaz Kontrolu paneli.
 */
export function PrivacyAndBackupSheet({
  state,
  onResetToDemo,
  onClearAll,
  onRestoreState,
}: PrivacyAndBackupSheetProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [restoreDeviceId, setRestoreDeviceId] = useState("");
  const [busyAction, setBusyAction] = useState<"sync" | "download" | "restore_vault" | "restore_file" | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeDeviceId = restoreDeviceId.trim() || state.deviceId;

  const handleGenerateCode = () => {
    setErrorMsg(null);
    const code = generateClientRecoveryCode();
    setRecoveryCode(code);
    setStatusMsg("Yeni kurtarma anahtarı cihazınızda üretildi. Güvenli bir yere not edin.");
  };

  const handleSyncVault = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("sync");
    try {
      const result = await encryptAndSyncVault({
        state,
        recoveryCode,
        passphrase,
      });
      setStatusMsg(result.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Kasa senkronizasyonu başarısız.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadEncryptedBackup = async () => {
    if (typeof window === "undefined") {
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("download");
    try {
      const json = await createEncryptedBackupDownload({
        state,
        recoveryCode,
        passphrase,
      });
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `kendi-rotan-e2ee-yedek-${state.deviceId}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setStatusMsg("Argon2id + AES-256-GCM şifreli yedek cihazınıza indirildi.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Şifreli yedek oluşturulamadı.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFromVault = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("restore_vault");
    try {
      const decrypted = await fetchAndDecryptVault({
        deviceId: activeDeviceId,
        recoveryCode,
        passphrase,
      });
      onRestoreState(decrypted);
      setStatusMsg("Şifreli kasa cihazda çözüldü ve portföyünüz geri yüklendi.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Kasadan geri yükleme başarısız.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("restore_file");
    try {
      const jsonText = await file.text();
      const decrypted = await decryptUploadedBackup({
        jsonText,
        recoveryCode,
        passphrase,
      });
      onRestoreState(decrypted);
      setStatusMsg("Şifreli yedek dosyası doğrulandı, çözüldü ve geri yüklendi.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Şifreli yedek dosyası çözülemedi.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      aria-label="Zero-Knowledge Kasa ve Gizlilik"
      data-testid="privacy-backup-sheet"
      className="kr-card p-4 space-y-4"
    >
      <div>
        <h2 className="text-base font-semibold text-slate-900">
          Zero-Knowledge Kasa, Gizlilik ve Veri Kontrolü
        </h2>
        <p className="text-xs text-slate-600">
          Verileriniz cihazınızda Argon2id + AES-256-GCM (ML-KEM-768 hazır) ile şifrelenir;
          sunucuya asla düz metin finansal alan veya parola gönderilmez.
        </p>
      </div>

      <div className="kr-alert-info space-y-1">
        <p className="text-xs font-semibold text-slate-800">
          Anonim Cihaz Kimliği:{" "}
          <span data-testid="vault-device-id" className="font-mono">
            {state.deviceId}
          </span>
        </p>
        <p className="text-xs text-slate-700">
          Reklam SDK&apos;sı, izleyici ve abonelik duvarı yoktur. Kurtarma anahtarınız yalnızca sizde
          kalır.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="vault-recovery-code" className="block text-xs font-semibold text-slate-800">
            Kurtarma Anahtarı (XXXX-XXXX-XXXX-XXXX)
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="vault-recovery-code"
              data-testid="vault-recovery-code-input"
              type="text"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              placeholder="Örn: ABCD-EFGH-JKLM-NPQR"
              className="input-field font-mono"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={handleGenerateCode}
              data-testid="vault-generate-code-btn"
              className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Anahtar Üret
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="vault-passphrase" className="block text-xs font-semibold text-slate-800">
            Ek Kasa Parolası (Opsiyonel — Yalnızca Yerel E2EE)
          </label>
          <input
            id="vault-passphrase"
            data-testid="vault-passphrase-input"
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="İsteğe bağlı ek kasa parolası"
            className="input-field mt-1"
            autoComplete="off"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleSyncVault}
          disabled={busyAction !== null}
          data-testid="vault-sync-btn"
          className="kr-btn-primary"
        >
          {busyAction === "sync" ? "Şifreleniyor..." : "Kasayı Şifrele & Senkronize Et"}
        </button>

        <button
          type="button"
          onClick={handleDownloadEncryptedBackup}
          disabled={busyAction !== null}
          data-testid="vault-download-backup-btn"
          className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
        >
          {busyAction === "download" ? "Hazırlanıyor..." : "Şifreli Yedek İndir (.json)"}
        </button>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Yeni Cihazda Kasadan Geri Yükle</h3>
          <p className="text-xs text-slate-600">
            Cihaz kimliği ve kurtarma anahtarınızla sunucudaki şifreli kasadan veya indirdiğiniz
            `.json` yedeğinden verilerinizi çözebilirsiniz.
          </p>
        </div>

        <div>
          <label htmlFor="vault-restore-device-id" className="block text-xs font-semibold text-slate-800">
            Kaynak Cihaz Kimliği (Boş bırakılırsa mevcut cihaz kullanılır)
          </label>
          <input
            id="vault-restore-device-id"
            data-testid="vault-restore-device-input"
            type="text"
            value={restoreDeviceId}
            onChange={(e) => setRestoreDeviceId(e.target.value)}
            placeholder={state.deviceId}
            className="input-field mt-1 font-mono"
            autoComplete="off"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRestoreFromVault}
            disabled={busyAction !== null}
            data-testid="vault-restore-btn"
            className="kr-touch-btn rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
          >
            {busyAction === "restore_vault" ? "Çözülüyor..." : "Kasadan Çöz & Geri Yükle"}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleRestoreFileChange}
            className="sr-only"
            aria-label="Şifreli yedek JSON dosyası seç"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busyAction !== null}
            data-testid="vault-restore-file-btn"
            className="kr-touch-btn rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
          >
            {busyAction === "restore_file" ? "Çözülüyor..." : "Şifreli Dosyadan Geri Yükle"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
        <button
          type="button"
          onClick={() => {
            onResetToDemo();
            setConfirmClear(false);
            setErrorMsg(null);
            setStatusMsg("Örnek başlangıç portföyü geri yüklendi.");
          }}
          data-testid="reset-demo-btn"
          className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          Örnek Veriye Dön
        </button>

        {!confirmClear ? (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            data-testid="clear-all-btn"
            className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-rose-800 hover:bg-rose-100"
          >
            Tüm Veriyi Sil
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClearAll();
              setConfirmClear(false);
              setErrorMsg(null);
              setStatusMsg("Tüm portföy ve nakit akışı kayıtları cihazdan silindi.");
            }}
            data-testid="confirm-clear-btn"
            className="kr-touch-btn rounded-md border border-slate-300 bg-rose-100 px-3 py-1.5 text-sm font-semibold text-rose-800"
          >
            Silmeyi Onayla
          </button>
        )}
      </div>

      {errorMsg ? (
        <p role="alert" data-testid="vault-error-msg" className="kr-alert-error">
          {errorMsg}
        </p>
      ) : null}

      {statusMsg ? (
        <p role="status" data-testid="vault-status-msg" className="kr-alert-info font-medium">
          {statusMsg}
        </p>
      ) : null}
    </section>
  );
}
