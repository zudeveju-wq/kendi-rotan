"use client";

import React, { useEffect, useRef, useState } from "react";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import { VaultAutoLockSection } from "@/components/privacy/VaultAutoLockControls";
import { VaultAutoSyncToggle } from "@/components/privacy/VaultAutoSyncToggle";
import { VAULT_LOCKED_EVENT } from "@/components/privacy/vaultAutoLock";
import { deleteCloudVault, resolveCloudVaultDeleteCredentials } from "@/components/privacy/vaultDeleteClient";
import { clearDeviceVaultKey } from "@/components/privacy/vaultDeviceKeyStore";
import {
  VaultConflictBanner,
  type VaultConflictInfo,
} from "@/components/privacy/VaultConflictBanner";
import { VaultDeviceResetBar } from "@/components/privacy/VaultDeviceResetBar";
import {
  VaultOfflineQueueBanner,
  useVaultSheetSyncMeta,
} from "@/components/privacy/VaultOfflineQueueBanner";
import { VaultRecoveryCardPreview } from "@/components/privacy/VaultRecoveryCardPreview";
import { VaultSheetPanels } from "@/components/privacy/VaultSheetPanels";
import { clearVaultOutbox, recordVaultConflict } from "@/components/privacy/vaultOfflineQueue";
import {
  downloadRecoveryCardHtml,
  printRecoveryCard,
  type VaultRecoveryCardData,
} from "@/components/privacy/vaultRecoveryCard";
import {
  clearSessionVaultKey,
  formatCalmVaultError,
  readSessionVaultKey,
  resolveVaultFingerprint,
} from "@/components/privacy/vaultRecoveryHelpers";
import { createVaultSheetActions, type BusyAction } from "@/components/privacy/vaultSheetActions";
import {
  reduceVaultSheetUi,
  type VaultSheetTab,
  type VaultSheetUiState,
} from "@/components/privacy/vaultSheetUi";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import {
  clearDriveSyncTracking,
  readDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { readLastDriveBackupAt } from "@/components/backup/backupUiHelpers";
import {
  clearGoogleDriveToken,
  disconnectGoogleDrive,
  getCachedAccessToken,
} from "@/lib/backup/googleDriveAuth";

export interface PrivacyAndBackupSheetProps {
  state: StoredAppState;
  onResetToDemo: () => void;
  onClearAll: () => void;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onVaultVersionChange?: (nextVersion: number, vaultDeviceId?: string) => void;
  initialTab?: VaultSheetTab;
}

/**
 * Zero-Knowledge E2EE Kasa Senkronizasyonu, Sifreli Yedekleme, Kurtarma Karti ve Cihaz Kontrolu paneli.
 */
export function PrivacyAndBackupSheet({
  state,
  onResetToDemo,
  onClearAll,
  onRestoreState,
  onVaultVersionChange,
  initialTab = "sync",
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
  const [sheetUi, setSheetUi] = useState<VaultSheetUiState>({
    tab: initialTab,
    emptySyncWarning: false,
  });
  const { showToast } = useActionToast();
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyLockRef = useRef(false);

  const reportStatus: React.Dispatch<React.SetStateAction<string | null>> = (next) => {
    setStatusMsg((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      if (resolved) showToast(resolved, "success");
      return resolved;
    });
  };

  const clearInMemorySecrets = (message: string) => {
    clearSessionVaultKey();
    void clearDeviceVaultKey();
    setRecoveryCode("");
    setPassphrase("");
    setIsFreshGeneratedKey(false);
    setRecoveryCard(null);
    setCopied(false);
    setConflict(null);
    setErrorMsg(null);
    reportStatus(message);
  };

  useEffect(() => {
    const savedKey = readSessionVaultKey();
    if (savedKey) {
      setRecoveryCode(savedKey);
    }
    const handleVaultLocked = () => {
      setStatusMsg("Tutarlar gizlendi. Oturumunuz ve verileriniz korundu.");
    };
    window.addEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
    const copyTimer = copyTimerRef;
    return () => {
      window.removeEventListener(VAULT_LOCKED_EVENT, handleVaultLocked);
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const handleClearSessionKey = () => {
    clearInMemorySecrets("Kasa anahtarı bu sekme oturumundan temizlendi.");
  };

  const vaultFingerprint = resolveVaultFingerprint({ recoveryCode, syncedVaultDeviceId: state.syncedVaultDeviceId });
  const actions = createVaultSheetActions({
    state,
    recoveryCode,
    passphrase,
    isFreshGeneratedKey,
    restoreDeviceId,
    busyAction,
    busyLockRef,
    copyTimerRef,
    onRestoreState,
    onVaultVersionChange,
    setRecoveryCode,
    setIsFreshGeneratedKey,
    setBusyAction,
    setStatusMsg: reportStatus,
    setErrorMsg,
    setErrorAnchor,
    setConflict,
    setRecoveryCard,
    setCopied,
    setQueuedItem,
    setSheetUi,
  });

  return (
    <section aria-label="Şifreli Yedekleme ve Gizlilik" data-testid="privacy-backup-sheet" className="kr-card p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Şifreli Yedekleme, Gizlilik ve Veri Kontrolü</h2>
        <p className="text-xs text-slate-600">
          Portföy, hızlı girişler, aylık net varlık özetleri, nakit akışı ve finansal hedef
          verileriniz cihazınızda güçlü uçtan uca şifreleme ile korunur.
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
          {" · "}Aylık Özet: <span className="font-semibold">{state.netWorthSnapshots.length}</span>
        </p>
      </div>

      <VaultSheetPanels
        activeTab={sheetUi.tab}
        onTabChange={(tab) => setSheetUi((prev) => reduceVaultSheetUi(prev, { type: "select-tab", tab }))}
        showEmptyWarning={sheetUi.emptySyncWarning}
        busy={busyAction !== null}
        onGoRestore={() => setSheetUi((prev) => reduceVaultSheetUi(prev, { type: "go-restore" }))}
        onConfirmSync={() => {
          setSheetUi((prev) => reduceVaultSheetUi(prev, { type: "confirm-sync" }));
          void actions.runSyncVault();
        }}
        credentials={{
          recoveryCode,
          passphrase,
          showPassphrase,
          isFreshGeneratedKey,
          copied,
          busyAction,
          onRecoveryCodeChange: (value) => {
            actions.updateRecoveryCode(value);
            setIsFreshGeneratedKey(false);
            setRecoveryCard(null);
            setCopied(false);
            setSheetUi((prev) => ({ ...prev, emptySyncWarning: false }));
          },
          onPassphraseChange: setPassphrase,
          onToggleShowPassphrase: () => setShowPassphrase((prev) => !prev),
          onGenerateCode: actions.handleGenerateCode,
          onCopyCode: () => void actions.handleCopyCode(),
          onClearSessionKey: handleClearSessionKey,
          onSubmitSync: actions.handleFormSubmit,
          onDownloadEncryptedBackup: actions.handleDownloadEncryptedBackup,
          onOpenRecoveryCard: actions.handleOpenRecoveryCard,
          errorMessage: errorAnchor === "credentials" ? errorMsg : null,
        }}
        restoreSection={{
          deviceId: state.deviceId,
          restoreDeviceId,
          onRestoreDeviceIdChange: setRestoreDeviceId,
          busy: busyAction !== null,
          restoringVault: busyAction === "restore_vault",
          restoringFile: busyAction === "restore_file",
          fileInputRef,
          onRestoreFromVault: actions.handleRestoreFromVault,
          onRestoreFileChange: actions.handleRestoreFileChange,
          errorMessage: errorAnchor === "restore" ? errorMsg : null,
        }}
      />

      <VaultAutoSyncToggle />

      <VaultAutoLockSection
        onManualLock={() => setStatusMsg("Tutarlar gizlendi. Oturumunuz ve verileriniz korundu.")}
      />

      {recoveryCard ? (
        <VaultRecoveryCardPreview
          card={recoveryCard}
          onDownload={() => { downloadRecoveryCardHtml(recoveryCard); reportStatus("Çevrimdışı Kasa Kurtarma Kartı (.html) cihazınıza indirildi."); }}
          onPrint={() => reportStatus(printRecoveryCard(recoveryCard) === "printed" ? "Kasa Kurtarma Kartı yazdırma / PDF penceresinde açıldı." : "Açılır pencere engellendiği için Kasa Kurtarma Kartı (.html) cihazınıza indirildi.")}
          onClose={() => setRecoveryCard(null)}
        />
      ) : null}

      {queuedItem ? (
        <VaultOfflineQueueBanner
          item={queuedItem}
          isOnline={isOnline}
          busy={busyAction !== null}
          flushing={busyAction === "flush_queue"}
          onFlushNow={() => void actions.handleFlushQueueNow()}
          onClearQueue={actions.handleClearQueue}
        />
      ) : null}

      {conflict ? (
        <VaultConflictBanner
          conflict={conflict}
          busy={busyAction !== null}
          merging={busyAction === "conflict_merge"}
          onRefreshFromServer={actions.handleRestoreFromVault}
          onMergeAndSync={actions.handleConflictMergeAndSync}
          onForcePushLocal={() => actions.handleForcePushLocal(conflict.currentVersion)}
          onStartFreshVault={() => void actions.runSyncVault(0)}
        />
      ) : null}

      <VaultDeviceResetBar
        busy={busyAction !== null}
        deletingCloudVault={busyAction === "delete_cloud_vault"}
        onDeleteCloudVault={actions.handleDeleteCloudVault}
        onResetToDemo={() => {
          onResetToDemo();
          setErrorMsg(null);
          setConflict(null);
          recordVaultConflict(null);
          reportStatus("Örnek başlangıç portföyü geri yüklendi.");
        }}
        onClearAll={() => {
          void (async () => {
            const trimmedCode = recoveryCode.trim();
            const targetDeviceId = trimmedCode
              ? (restoreDeviceId.trim() || undefined)
              : (restoreDeviceId.trim() || state.syncedVaultDeviceId);
            let cloudDeleted = false;
            let cloudFailureMsg: string | null = null;
            try {
              const creds = await resolveCloudVaultDeleteCredentials({
                deviceId: targetDeviceId,
                recoveryCode: trimmedCode || undefined,
              });
              if (creds) {
                await deleteCloudVault({
                  deviceId: creds.deviceId,
                  authProof: creds.authProof,
                });
                cloudDeleted = true;
              }
            } catch (err) {
              cloudFailureMsg = formatCalmVaultError(err, "Bulut kasası sunucudan silinemedi.");
            }
            onClearAll();
            if (
              getCachedAccessToken() !== null ||
              readDriveAutoSyncEnabled() ||
              readLastDriveBackupAt() !== null
            ) {
              void disconnectGoogleDrive();
            } else {
              clearGoogleDriveToken();
            }
            clearDriveSyncTracking();
            clearSessionVaultKey();
            void clearDeviceVaultKey();
            clearVaultOutbox();
            recordVaultConflict(null);
            setQueuedItem(null);
            setRecoveryCode("");
            setPassphrase("");
            setRecoveryCard(null);
            setErrorMsg(null);
            setConflict(null);
            if (cloudDeleted) {
              reportStatus(
                "Yerel cihaz verileriniz ve sunucudaki şifreli bulut kasası kaydınız kalıcı olarak silindi.",
              );
            } else if (cloudFailureMsg) {
              reportStatus(
                `Yerel verileriniz cihazdan silindi ancak bulut kasası silinemedi (${cloudFailureMsg}). Bulut kasasını kasa anahtarınızla 'Bulut Kasasını Sil' seçeneğinden ayrıca silebilirsiniz.`,
              );
            } else {
              reportStatus(
                "Tüm portföy, özet ve nakit akışı kayıtları cihazdan silindi. Şifreli bir bulut kasanız varsa kasa anahtarınızla 'Bulut Kasasını Sil' seçeneğinden ayrıca silebilirsiniz.",
              );
            }
          })();
        }}
      />

      {statusMsg ? <p role="status" data-testid="vault-status-msg" className="kr-alert-info font-medium">{statusMsg}</p> : null}
    </section>
  );
}
