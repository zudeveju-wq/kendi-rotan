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
import { VaultDeviceResetBar } from "@/components/privacy/VaultDeviceResetBar";
import {
  VaultOfflineQueueBanner,
  useVaultSheetSyncMeta,
} from "@/components/privacy/VaultOfflineQueueBanner";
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
  clearVaultOutbox,
  flushQueuedVaultSync,
  recordVaultConflict,
} from "@/components/privacy/vaultOfflineQueue";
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

type BusyAction =
  | "sync"
  | "download"
  | "restore_vault"
  | "restore_file"
  | "conflict_merge"
  | "flush_queue"
  | null;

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
  const [recoveryCode, setRecoveryCode] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [isFreshGeneratedKey, setIsFreshGeneratedKey] = useState(false);
  const [restoreDeviceId, setRestoreDeviceId] = useState("");
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorAnchor, setErrorAnchor] = useState<"credentials" | "restore">("credentials");
  const [conflict, setConflict] = useState<VaultConflictInfo | null>(null);
  const { queuedItem, setQueuedItem, isOnline } = useVaultSheetSyncMeta(setConflict);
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
      setErrorAnchor("credentials");
      setErrorMsg("Kasa anahtarı panoya kopyalanamadı. Lütfen manuel olarak kopyalayın.");
    }
  };

  const runBusy = async (
    action: Exclude<BusyAction, null>,
    fallbackError: string,
    work: () => Promise<void>,
    clearConflict = false,
    anchor: "credentials" | "restore" = "credentials",
  ) => {
    setErrorAnchor(anchor);
    setErrorMsg(null);
    setStatusMsg(null);
    if (clearConflict) setConflict(null);
    setBusyAction(action);
    try {
      await work();
    } catch (err) {
      if (err instanceof VaultSyncConflictError) {
        setConflict({ currentVersion: err.currentVersion, expectedVersion: err.expectedVersion, message: err.message });
      } else {
        setErrorMsg(formatCalmVaultError(err, fallbackError));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const runSyncVault = (expectedVersionOverride?: number) =>
    runBusy("sync", "Kasa senkronizasyonu başarısız.", async () => {
      const result = await encryptAndSyncVault({ state, recoveryCode, passphrase, expectedVersion: expectedVersionOverride });
      if (result.synced) {
        onVaultVersionChange?.(result.vaultVersion, result.vaultDeviceId);
        setIsFreshGeneratedKey(false);
        void saveVaultCredentialsToPasswordManager({ recoveryCode, passphrase });
      }
      setStatusMsg(result.message);
    }, true);

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyAction !== null) return;
    void runSyncVault();
  };

  const handleDownloadEncryptedBackup = () => {
    if (typeof window === "undefined") return;
    void runBusy("download", "Şifreli yedek oluşturulamadı.", async () => {
      const json = await createEncryptedBackupDownload({ state, recoveryCode, passphrase });
      triggerJsonDownload(json, "kendi-rotan-e2ee-yedek.json");
      setStatusMsg("Argon2id + AES-256-GCM şifreli yedek cihazınıza indirildi.");
    });
  };

  const handleOpenRecoveryCard = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      setRecoveryCard(buildRecoveryCardData({ recoveryCode, vaultVersion: state.vaultVersion, hasPassphrase: passphrase.trim().length > 0 }));
    } catch (err) {
      setErrorAnchor("credentials");
      setErrorMsg(formatCalmVaultError(err, "Kasa Kurtarma Kartı oluşturulamadı."));
    }
  };

  const handleRestoreFromVault = () =>
    void runBusy("restore_vault", "Kasadan geri yükleme başarısız.", async () => {
      const decrypted = await fetchAndDecryptVault({ deviceId: legacyDeviceId, recoveryCode, passphrase });
      onRestoreState(decrypted);
      setIsFreshGeneratedKey(false);
      void saveVaultCredentialsToPasswordManager({ recoveryCode, passphrase });
      setStatusMsg(`Şifreli kasa cihazda çözüldü ve portföyünüz geri yüklendi (Sürüm v${decrypted.vaultVersion}).`);
    }, true, "restore");

  const handleConflictMergeAndSync = () =>
    void runBusy("conflict_merge", "Kasa birleştirme ve senkronizasyon başarısız.", async () => {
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
      setStatusMsg(`Sunucudaki v${remote.vaultVersion} sürümüyle yerel veriler birleştirildi ve v${result.vaultVersion} olarak senkronize edildi.`);
    });

  const handleFlushQueueNow = () =>
    void runBusy("flush_queue", "Kuyruktaki kasa gönderilemedi.", async () => {
      const result = await flushQueuedVaultSync();
      if (result.status === "synced") {
        onVaultVersionChange?.(result.vaultVersion, result.vaultDeviceId);
        setConflict(null);
        setStatusMsg(result.message);
      } else if (result.status === "conflict") {
        setConflict(result.conflict);
      } else if (result.status === "offline") {
        setStatusMsg("Bağlantı yok. İnternet geldiğinde kuyruktaki kasa otomatik gönderilecek.");
      } else if (result.status === "deferred") {
        setStatusMsg(result.message);
      }
    });

  const handleClearQueue = () => {
    clearVaultOutbox();
    setQueuedItem(null);
    setStatusMsg("Çevrimdışı senkron kuyruğu iptal edildi.");
  };

  const handleRestoreFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void runBusy("restore_file", "Şifreli yedek dosyası çözülemedi.", async () => {
      const decrypted = await decryptUploadedBackup({ jsonText: await file.text(), recoveryCode, passphrase });
      onRestoreState(decrypted);
      setStatusMsg("Şifreli yedek dosyası doğrulandı, çözüldü ve geri yüklendi.");
    }, true, "restore");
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
        errorMessage={errorAnchor === "credentials" ? errorMsg : null}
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

      {queuedItem ? (
        <VaultOfflineQueueBanner
          item={queuedItem}
          isOnline={isOnline}
          busy={busyAction !== null}
          flushing={busyAction === "flush_queue"}
          onFlushNow={() => void handleFlushQueueNow()}
          onClearQueue={handleClearQueue}
        />
      ) : null}

      {conflict ? (
        <VaultConflictBanner
          conflict={conflict}
          busy={busyAction !== null}
          merging={busyAction === "conflict_merge"}
          onRefreshFromServer={handleRestoreFromVault}
          onMergeAndSync={handleConflictMergeAndSync}
          onStartFreshVault={() => void runSyncVault(0)}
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
        errorMessage={errorAnchor === "restore" ? errorMsg : null}
      />

      <VaultDeviceResetBar
        onResetToDemo={() => {
          onResetToDemo();
          setErrorMsg(null);
          setConflict(null);
          recordVaultConflict(null);
          setStatusMsg("Örnek başlangıç portföyü geri yüklendi.");
        }}
        onClearAll={() => {
          onClearAll();
          clearSessionVaultKey();
          clearVaultOutbox();
          recordVaultConflict(null);
          setRecoveryCode("");
          setPassphrase("");
          setErrorMsg(null);
          setConflict(null);
          setStatusMsg("Tüm portföy, snapshot ve nakit akışı kayıtları cihazdan silindi.");
        }}
      />

      {statusMsg ? <p role="status" data-testid="vault-status-msg" className="kr-alert-info font-medium">{statusMsg}</p> : null}
    </section>
  );
}
