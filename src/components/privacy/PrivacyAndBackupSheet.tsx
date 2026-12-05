"use client";

import React, { useEffect, useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { VaultAutoLockSection } from "@/components/privacy/VaultAutoLockControls";
import { VAULT_LOCKED_EVENT } from "@/components/privacy/vaultAutoLock";
import {
  VaultConflictBanner,
  type VaultConflictInfo,
} from "@/components/privacy/VaultConflictBanner";
import { VaultCredentialsForm } from "@/components/privacy/VaultCredentialsForm";
import { VaultRecoveryCardPreview } from "@/components/privacy/VaultRecoveryCardPreview";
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
  buildRecoveryCardData,
  downloadRecoveryCardHtml,
  printRecoveryCard,
  type VaultRecoveryCardData,
} from "@/components/privacy/vaultRecoveryCard";
import {
  clearSessionVaultKey,
  formatCalmVaultError,
  mergeVaultStates,
  readSessionVaultKey,
  resolveVaultFingerprint,
  saveVaultCredentialsToPasswordManager,
  triggerJsonDownload,
  writeSessionVaultKey,
} from "@/components/privacy/vaultRecoveryHelpers";

export interface PrivacyAndBackupSheetProps {
  state: StoredAppState;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onVaultVersionChange?: (nextVersion: number, vaultDeviceId?: string) => void;
}

type BusyAction = "sync" | "download" | "restore_vault" | "restore_file" | "conflict_merge" | null;

/**
 * Zero-Knowledge E2EE Kasa Senkronizasyonu, Sifreli Yedekleme, Kurtarma Karti ve Cihaz Kontrolu paneli.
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
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [isFreshGeneratedKey, setIsFreshGeneratedKey] = useState(false);
  const [restoreDeviceId, setRestoreDeviceId] = useState("");
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflict, setConflict] = useState<VaultConflictInfo | null>(null);
  const [recoveryCard, setRecoveryCard] = useState<VaultRecoveryCardData | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearInMemorySecrets = (message: string) => {
    clearSessionVaultKey();
    setRecoveryCode("");
    setPassphrase("");
    setIsFreshGeneratedKey(false);
    setRecoveryCard(null);
    setCopied(false);
    setConflict(null);
    setErrorMsg(null);
    setStatusMsg(message);
  };

  useEffect(() => {
    const savedKey = readSessionVaultKey();
    if (savedKey) {
      setRecoveryCode(savedKey);
    }
    const handleVaultLocked = () => {
      clearInMemorySecrets("Güvenlik için kasa oturumu kilitlendi ve tutarlar gizlendi.");
    };
    window.addEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
    return () => {
      window.removeEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const updateRecoveryCode = (value: string) => {
    setRecoveryCode(value);
    writeSessionVaultKey(value);
  };

  const handleClearSessionKey = () => {
    clearInMemorySecrets("Kasa anahtarı bu sekme oturumundan temizlendi.");
  };

  const legacyDeviceId = restoreDeviceId.trim() || undefined;
  const vaultFingerprint = resolveVaultFingerprint({ recoveryCode, syncedVaultDeviceId: state.syncedVaultDeviceId });

  const handleGenerateCode = () => {
    setErrorMsg(null);
    setConflict(null);
    setRecoveryCard(null);
    setCopied(false);
    setIsFreshGeneratedKey(true);
    updateRecoveryCode(generateClientRecoveryCode());
    setStatusMsg(
      state.vaultVersion > 0
        ? `Yeni kasa anahtarı cihazınızda üretildi. Senkronize ettiğinizde mevcut verileriniz (v${state.vaultVersion}) yeni kasaya çakışmadan v1 olarak aktarılır.`
        : "Yeni kasa anahtarı cihazınızda üretildi. Güvenli bir yere not edin veya Kasa Kurtarma Kartı oluşturun.",
    );
  };

  const handleCopyCode = async () => {
    const trimmed = recoveryCode.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(trimmed);
      }
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorMsg("Kasa anahtarı panoya kopyalanamadı. Lütfen manuel olarak kopyalayın.");
    }
  };

  const runSyncVault = async (expectedVersionOverride?: number) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setConflict(null);
    setBusyAction("sync");
    try {
      const result = await encryptAndSyncVault({
        state,
        recoveryCode,
        passphrase,
        expectedVersion: expectedVersionOverride,
      });
      if (result.synced) {
        onVaultVersionChange?.(result.vaultVersion, result.vaultDeviceId);
        setIsFreshGeneratedKey(false);
        void saveVaultCredentialsToPasswordManager({ recoveryCode, passphrase });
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

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyAction !== null) return;
    void runSyncVault();
  };

  const handleDownloadEncryptedBackup = async () => {
    if (typeof window === "undefined") return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("download");
    try {
      const json = await createEncryptedBackupDownload({ state, recoveryCode, passphrase });
      triggerJsonDownload(json, "kendi-rotan-e2ee-yedek.json");
      setStatusMsg("Argon2id + AES-256-GCM şifreli yedek cihazınıza indirildi.");
    } catch (err) {
      setErrorMsg(formatCalmVaultError(err, "Şifreli yedek oluşturulamadı."));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenRecoveryCard = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const card = buildRecoveryCardData({
        recoveryCode,
        vaultVersion: state.vaultVersion,
        hasPassphrase: passphrase.trim().length > 0,
      });
      setRecoveryCard(card);
    } catch (err) {
      setErrorMsg(formatCalmVaultError(err, "Kasa Kurtarma Kartı oluşturulamadı."));
    }
  };

  const handleRestoreFromVault = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setConflict(null);
    setBusyAction("restore_vault");
    try {
      const decrypted = await fetchAndDecryptVault({ deviceId: legacyDeviceId, recoveryCode, passphrase });
      onRestoreState(decrypted);
      setIsFreshGeneratedKey(false);
      void saveVaultCredentialsToPasswordManager({ recoveryCode, passphrase });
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
      const remote = await fetchAndDecryptVault({ deviceId: legacyDeviceId, recoveryCode, passphrase });
      const merged = mergeVaultStates(state, remote);
      const result = await encryptAndSyncVault({
        state: merged,
        recoveryCode,
        passphrase,
        expectedVersion: remote.vaultVersion,
        deviceIdOverride: legacyDeviceId,
      });
      onRestoreState({ ...merged, vaultVersion: result.vaultVersion, syncedVaultDeviceId: result.vaultDeviceId });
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
    <section aria-label="Zero-Knowledge Kasa ve Gizlilik" data-testid="privacy-backup-sheet" className="kr-card p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Zero-Knowledge Kasa, Gizlilik ve Veri Kontrolü</h2>
        <p className="text-xs text-slate-600">
          Portföy, hızlı girişler, aylık net varlık anlık görüntüleri, nakit akışı ve FIRE
          hedefleriniz cihazınızda Argon2id + AES-256-GCM (ML-KEM-768 hazır) ile şifrelenir.
        </p>
      </div>

      <div className="kr-alert-info space-y-1">
        <p className="text-xs text-slate-700 kr-tabular">
          {vaultFingerprint ? (
            <><span data-testid="vault-fingerprint-badge" className="font-mono font-semibold text-slate-900">Kasa {vaultFingerprint}</span>{" · "}</>
          ) : null}
          Sürüm <span data-testid="vault-version-badge" className="font-semibold">v{state.vaultVersion}</span>
          {" · "}<span className="font-semibold">{state.holdings.length}</span> varlık
          {" · "}<span className="font-semibold">{state.cashflows.length}</span> nakit akışı
          {" · "}Aylık Snapshot: <span className="font-semibold">{state.netWorthSnapshots.length}</span>
        </p>
      </div>

      <VaultCredentialsForm
        recoveryCode={recoveryCode} passphrase={passphrase} showPassphrase={showPassphrase}
        isFreshGeneratedKey={isFreshGeneratedKey} copied={copied} busyAction={busyAction}
        onRecoveryCodeChange={(value) => { updateRecoveryCode(value); setIsFreshGeneratedKey(false); setRecoveryCard(null); setCopied(false); }}
        onPassphraseChange={setPassphrase} onToggleShowPassphrase={() => setShowPassphrase((prev) => !prev)}
        onGenerateCode={handleGenerateCode} onCopyCode={handleCopyCode} onClearSessionKey={handleClearSessionKey}
        onSubmitSync={handleFormSubmit} onDownloadEncryptedBackup={handleDownloadEncryptedBackup} onOpenRecoveryCard={handleOpenRecoveryCard}
      />

      <VaultAutoLockSection
        onManualLock={() => clearInMemorySecrets("Güvenlik için kasa oturumu kilitlendi ve tutarlar gizlendi.")}
      />

      {recoveryCard ? (
        <VaultRecoveryCardPreview
          card={recoveryCard}
          onDownload={() => { downloadRecoveryCardHtml(recoveryCard); setStatusMsg("Çevrimdışı Kasa Kurtarma Kartı (.html) cihazınıza indirildi."); }}
          onPrint={() => setStatusMsg(printRecoveryCard(recoveryCard) === "printed" ? "Kasa Kurtarma Kartı yazdırma / PDF penceresinde açıldı." : "Açılır pencere engellendiği için Kasa Kurtarma Kartı (.html) cihazınıza indirildi.")}
          onClose={() => setRecoveryCard(null)}
        />
      ) : null}

      {conflict && conflict.currentVersion > conflict.expectedVersion ? (
        <div role="status" data-testid="vault-conflict-banner" className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-slate-900">
          <p className="text-sm font-semibold">
            Sunucuda daha güncel kasa bulundu (Yerel v{conflict.expectedVersion} · Sunucu v{conflict.currentVersion})
          </p>
          <p className="text-xs text-slate-700">{conflict.message}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleRestoreFromVault} disabled={busyAction !== null} data-testid="vault-conflict-refresh-btn" className="kr-touch-btn rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100">
              Sunucudakini Al (v{conflict.currentVersion})
            </button>
            <button type="button" onClick={handleConflictMergeAndSync} disabled={busyAction !== null} data-testid="vault-conflict-merge-btn" className="kr-btn-primary text-xs">
              {busyAction === "conflict_merge" ? "Birleştiriliyor..." : "Birleştir & Gönder"}
            </button>
          </div>
        </div>
      ) : conflict ? (
        <VaultConflictBanner conflict={conflict} busy={busyAction !== null} merging={busyAction === "conflict_merge"} onRefreshFromServer={handleRestoreFromVault} onMergeAndSync={handleConflictMergeAndSync} onStartFreshVault={() => void runSyncVault(0)} />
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
          <button type="button" onClick={() => setConfirmClear(true)} data-testid="clear-all-btn" className="kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-rose-800 hover:bg-rose-100">
            Tüm Veriyi Sil
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClearAll();
              clearSessionVaultKey();
              setRecoveryCode("");
              setPassphrase("");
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

      {errorMsg ? <p role="alert" data-testid="vault-error-msg" className="kr-alert-error">{errorMsg}</p> : null}
      {statusMsg ? <p role="status" data-testid="vault-status-msg" className="kr-alert-info font-medium">{statusMsg}</p> : null}
    </section>
  );
}
