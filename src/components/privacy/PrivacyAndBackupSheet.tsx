"use client";

import React, { useEffect, useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import {
  VaultConflictBanner,
  type VaultConflictInfo,
} from "@/components/privacy/VaultConflictBanner";
import { VaultRestoreSection } from "@/components/privacy/VaultRestoreSection";
import {
  VaultSyncConflictError,
  createEncryptedBackupDownload,
  decryptUploadedBackup,
  encryptAndSyncVault,
  fetchAndDecryptVault,
  generateClientRecoveryCode,
} from "@/components/privacy/vaultClient";
import {
  formatCalmVaultError,
  mergeVaultStates,
} from "@/components/privacy/vaultRecoveryHelpers";

export interface PrivacyAndBackupSheetProps {
  state: StoredAppState;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onVaultVersionChange?: (nextVersion: number) => void;
}

type BusyAction = "sync" | "download" | "restore_vault" | "restore_file" | "conflict_merge" | null;

/**
 * Zero-Knowledge E2EE Kasa Senkronizasyonu, Sifreli Yedekleme ve Cihaz Kontrolu paneli.
 */
export function PrivacyAndBackupSheet({
  state,
  onResetToDemo,
  onClearAll,
  onRestoreState,
  onVaultVersionChange,
}: PrivacyAndBackupSheetProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [restoreDeviceId, setRestoreDeviceId] = useState("");
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflict, setConflict] = useState<VaultConflictInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const legacyDeviceId = restoreDeviceId.trim() || undefined;

  const handleGenerateCode = () => {
    setErrorMsg(null);
    setConflict(null);
    setCopied(false);
    setRecoveryCode(generateClientRecoveryCode());
    setStatusMsg("Yeni kasa anahtarı cihazınızda üretildi. Güvenli bir yere not edin.");
  };

  const handleCopyCode = async () => {
    const trimmed = recoveryCode.trim();
    if (!trimmed) {
      return;
    }
    setErrorMsg(null);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(trimmed);
      }
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2500);
    } catch {
      setErrorMsg("Kasa anahtarı panoya kopyalanamadı. Lütfen manuel olarak kopyalayın.");
    }
  };

  const handleSyncVault = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setConflict(null);
    setBusyAction("sync");
    try {
      const result = await encryptAndSyncVault({ state, recoveryCode, passphrase });
      if (result.synced) {
        onVaultVersionChange?.(result.vaultVersion);
      }
      setStatusMsg(result.message);
    } catch (err) {
      if (err instanceof VaultSyncConflictError) {
        setConflict({
          currentVersion: err.currentVersion,
          expectedVersion: err.expectedVersion,
          message: err.message,
        });
      } else {
        setErrorMsg(formatCalmVaultError(err, "Kasa senkronizasyonu başarısız."));
      }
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
      const json = await createEncryptedBackupDownload({ state, recoveryCode, passphrase });
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "kendi-rotan-e2ee-yedek.json";
      link.click();
      URL.revokeObjectURL(url);
      setStatusMsg("Argon2id + AES-256-GCM şifreli yedek cihazınıza indirildi.");
    } catch (err) {
      setErrorMsg(formatCalmVaultError(err, "Şifreli yedek oluşturulamadı."));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFromVault = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setConflict(null);
    setBusyAction("restore_vault");
    try {
      const decrypted = await fetchAndDecryptVault({
        deviceId: legacyDeviceId,
        recoveryCode,
        passphrase,
      });
      onRestoreState(decrypted);
      setStatusMsg(`Şifreli kasa cihazda çözüldü ve portföyünüz geri yüklendi (Sürüm v${decrypted.vaultVersion}).`);
    } catch (err) {
      setErrorMsg(formatCalmVaultError(err, "Kasadan geri yükleme başarısız."));
    } finally {
      setBusyAction(null);
    }
  };

  const handleConflictMergeAndSync = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("conflict_merge");
    try {
      const remote = await fetchAndDecryptVault({
        deviceId: legacyDeviceId,
        recoveryCode,
        passphrase,
      });
      const merged = mergeVaultStates(state, remote);
      const result = await encryptAndSyncVault({
        state: merged,
        recoveryCode,
        passphrase,
        expectedVersion: remote.vaultVersion,
        deviceIdOverride: legacyDeviceId,
      });
      onRestoreState({ ...merged, vaultVersion: result.vaultVersion });
      setConflict(null);
      setStatusMsg(
        `Sunucudaki v${remote.vaultVersion} sürümüyle yerel veriler birleştirildi ve v${result.vaultVersion} olarak senkronize edildi.`,
      );
    } catch (err) {
      setErrorMsg(formatCalmVaultError(err, "Kasa birleştirme ve senkronizasyon başarısız."));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setConflict(null);
    setBusyAction("restore_file");
    try {
      const decrypted = await decryptUploadedBackup({ jsonText: await file.text(), recoveryCode, passphrase });
      onRestoreState(decrypted);
      setStatusMsg("Şifreli yedek dosyası doğrulandı, çözüldü ve geri yüklendi.");
    } catch (err) {
      setErrorMsg(formatCalmVaultError(err, "Şifreli yedek dosyası çözülemedi."));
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
          Portföy, hızlı girişler, aylık net varlık anlık görüntüleri, nakit akışı ve FIRE
          hedefleriniz cihazınızda Argon2id + AES-256-GCM (ML-KEM-768 hazır) ile şifrelenir.
        </p>
      </div>

      <div className="kr-alert-info space-y-1">
        <p className="text-xs text-slate-700 kr-tabular">
          Kasa Sürümü:{" "}
          <span data-testid="vault-version-badge" className="font-semibold">
            v{state.vaultVersion}
          </span>
          {" · "}Aylık Snapshot:{" "}
          <span className="font-semibold">{state.netWorthSnapshots.length}</span>
          {" · "}Zero-Knowledge E2EE
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="vault-recovery-code" className="block text-xs font-semibold text-slate-800">
            Kasa Anahtarı (XXXX-XXXX-XXXX-XXXX)
          </label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input
              id="vault-recovery-code"
              data-testid="vault-recovery-code-input"
              type="text"
              value={recoveryCode}
              onChange={(e) => {
                setRecoveryCode(e.target.value);
                setCopied(false);
              }}
              placeholder="Örn: ABCD-EFGH-JKLM-NPQR"
              className="input-field min-w-0 flex-1 font-mono"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={handleGenerateCode}
              data-testid="vault-generate-code-btn"
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Anahtar Üret
            </button>
            <button
              type="button"
              onClick={handleCopyCode}
              disabled={!recoveryCode.trim() || busyAction !== null}
              data-testid="vault-copy-code-btn"
              aria-label="Kasa anahtarını kopyala"
              className="kr-touch-btn shrink-0 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              {copied ? "Kopyalandı" : "Kopyala"}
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

      {conflict ? (
        <VaultConflictBanner
          conflict={conflict}
          busy={busyAction !== null}
          merging={busyAction === "conflict_merge"}
          onRefreshFromServer={handleRestoreFromVault}
          onMergeAndSync={handleConflictMergeAndSync}
        />
      ) : null}

      <VaultRestoreSection
        deviceId={state.deviceId}
        restoreDeviceId={restoreDeviceId}
        onRestoreDeviceIdChange={setRestoreDeviceId}
        busy={busyAction !== null}
        restoringVault={busyAction === "restore_vault"}
        restoringFile={busyAction === "restore_file"}
        fileInputRef={fileInputRef}
        onRestoreFromVault={handleRestoreFromVault}
        onRestoreFileChange={handleRestoreFileChange}
      />

      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
        <button
          type="button"
          onClick={() => {
            onResetToDemo();
            setConfirmClear(false);
            setErrorMsg(null);
            setConflict(null);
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
              setConflict(null);
              setStatusMsg("Tüm portföy, snapshot ve nakit akışı kayıtları cihazdan silindi.");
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
