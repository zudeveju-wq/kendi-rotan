import type { ChangeEvent, Dispatch, MutableRefObject, SetStateAction } from "react";
import type { StoredAppState } from "@/components/dashboard/usePortfolioStore";
import type { VaultConflictInfo } from "@/components/privacy/VaultConflictBanner";
import type { QueuedVaultSyncItem } from "@/components/privacy/vaultOfflineQueue";
import {
  VaultSyncConflictError,
  createEncryptedBackupDownload,
  decryptUploadedBackup,
  encryptAndSyncVault,
  fetchAndDecryptVault,
  generateClientRecoveryCode,
} from "@/components/privacy/vaultClient";
import { autoPullVaultWithDeviceKey, autoPushVaultWithDeviceKey } from "@/components/privacy/vaultAutoSync";
import { deleteCloudVault } from "@/components/privacy/vaultDeleteClient";
import { getDeviceVaultKey } from "@/components/privacy/vaultDeviceKeyStore";
import { clearVaultOutbox, flushQueuedVaultSync, recordVaultConflict } from "@/components/privacy/vaultOfflineQueue";
import { buildRecoveryCardData, type VaultRecoveryCardData } from "@/components/privacy/vaultRecoveryCard";
import {
  clearSessionVaultKey,
  formatCalmVaultError,
  mergeVaultStates,
  saveVaultCredentialsToPasswordManager,
  triggerJsonDownload,
  writeSessionVaultKey,
} from "@/components/privacy/vaultRecoveryHelpers";
import { deriveVaultAuthProof, isValidRecoveryCode } from "@/core/finance/anonymousSession";
import {
  deviceLacksPersonalData,
  reduceVaultSheetUi,
  shouldWarnBeforeVaultSync,
  type VaultSheetUiState,
} from "@/components/privacy/vaultSheetUi";

export type BusyAction =
  | "sync"
  | "download"
  | "restore_vault"
  | "restore_file"
  | "conflict_merge"
  | "flush_queue"
  | "delete_cloud_vault"
  | null;

export interface VaultSheetActionContext {
  state: StoredAppState;
  recoveryCode: string;
  passphrase: string;
  isFreshGeneratedKey: boolean;
  restoreDeviceId: string;
  busyAction: BusyAction;
  busyLockRef?: MutableRefObject<boolean>;
  copyTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  onRestoreState: (nextState: Partial<StoredAppState>) => void;
  onVaultVersionChange?: (nextVersion: number, vaultDeviceId?: string) => void;
  setRecoveryCode: Dispatch<SetStateAction<string>>;
  setIsFreshGeneratedKey: Dispatch<SetStateAction<boolean>>;
  setBusyAction: Dispatch<SetStateAction<BusyAction>>;
  setStatusMsg: Dispatch<SetStateAction<string | null>>;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  setErrorAnchor: Dispatch<SetStateAction<"credentials" | "restore">>;
  setConflict: Dispatch<SetStateAction<VaultConflictInfo | null>>;
  setRecoveryCard: Dispatch<SetStateAction<VaultRecoveryCardData | null>>;
  setCopied: Dispatch<SetStateAction<boolean>>;
  setQueuedItem: Dispatch<SetStateAction<QueuedVaultSyncItem | null>>;
  setSheetUi: Dispatch<SetStateAction<VaultSheetUiState>>;
}

export function createVaultSheetActions(ctx: VaultSheetActionContext) {
  const legacyDeviceId = ctx.restoreDeviceId.trim() || undefined;

  const updateRecoveryCode = (value: string) => {
    ctx.setRecoveryCode(value);
    writeSessionVaultKey(value);
  };

  const runBusy = async (
    action: Exclude<BusyAction, null>,
    fallbackError: string,
    work: () => Promise<void>,
    clearConflict = false,
    anchor: "credentials" | "restore" = "credentials",
  ) => {
    if (ctx.busyLockRef?.current || ctx.busyAction !== null) {
      return;
    }
    if (ctx.busyLockRef) {
      ctx.busyLockRef.current = true;
    }
    ctx.setErrorAnchor(anchor);
    ctx.setErrorMsg(null);
    ctx.setStatusMsg(null);
    if (clearConflict) ctx.setConflict(null);
    ctx.setBusyAction(action);
    try {
      await work();
    } catch (err) {
      if (err instanceof VaultSyncConflictError) {
        ctx.setConflict({
          currentVersion: err.currentVersion,
          expectedVersion: err.expectedVersion,
          message: err.message,
        });
      } else {
        ctx.setErrorMsg(formatCalmVaultError(err, fallbackError));
      }
    } finally {
      if (ctx.busyLockRef) {
        ctx.busyLockRef.current = false;
      }
      ctx.setBusyAction(null);
    }
  };

  const runSyncVault = (expectedVersionOverride?: number) =>
    runBusy("sync", "Kasa senkronizasyonu başarısız.", async () => {
      const result = await encryptAndSyncVault({
        state: ctx.state,
        recoveryCode: ctx.recoveryCode,
        passphrase: ctx.passphrase,
        expectedVersion: expectedVersionOverride,
      });
      if (result.synced) {
        if (result.resolvedState) {
          ctx.onRestoreState(result.resolvedState);
        } else {
          ctx.onVaultVersionChange?.(result.vaultVersion, result.vaultDeviceId);
        }
        ctx.setIsFreshGeneratedKey(false);
        void saveVaultCredentialsToPasswordManager({
          recoveryCode: ctx.recoveryCode,
          passphrase: ctx.passphrase,
        });
      }
      ctx.setStatusMsg(result.message);
    }, true);

  return {
    updateRecoveryCode,
    runSyncVault,
    handleGenerateCode: () => {
      ctx.setErrorMsg(null);
      ctx.setConflict(null);
      ctx.setRecoveryCard(null);
      ctx.setCopied(false);
      ctx.setIsFreshGeneratedKey(true);
      updateRecoveryCode(generateClientRecoveryCode());
      ctx.setStatusMsg(
        ctx.state.vaultVersion > 0
          ? `Yeni kasa anahtarı cihazınızda üretildi. Senkronize ettiğinizde mevcut verileriniz (v${ctx.state.vaultVersion}) yeni kasaya çakışmadan v1 olarak aktarılır.`
          : "Yeni kasa anahtarı cihazınızda üretildi. Güvenli bir yere not edin veya Kasa Kurtarma Kartı oluşturun.",
      );
    },
    handleCopyCode: async () => {
      const trimmed = ctx.recoveryCode.trim();
      if (!trimmed) return;
      ctx.setErrorMsg(null);
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(trimmed);
        }
        ctx.setCopied(true);
        if (ctx.copyTimerRef.current) clearTimeout(ctx.copyTimerRef.current);
        ctx.copyTimerRef.current = setTimeout(() => ctx.setCopied(false), 2500);
      } catch {
        ctx.setErrorAnchor("credentials");
        ctx.setErrorMsg("Kasa anahtarı panoya kopyalanamadı. Lütfen manuel olarak kopyalayın.");
      }
    },
    handleFormSubmit: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      if (ctx.busyAction !== null) return;
      const warn = shouldWarnBeforeVaultSync({
        lacksPersonalData: deviceLacksPersonalData(ctx.state),
        isFreshGeneratedKey: ctx.isFreshGeneratedKey,
        recoveryCode: ctx.recoveryCode,
      });
      ctx.setSheetUi((prev) => reduceVaultSheetUi(prev, { type: "sync-attempt", warn }));
      if (!warn) void runSyncVault();
    },
    handleDownloadEncryptedBackup: () => {
      if (typeof window === "undefined") return;
      void runBusy("download", "Şifreli yedek oluşturulamadı.", async () => {
        const json = await createEncryptedBackupDownload({
          state: ctx.state,
          recoveryCode: ctx.recoveryCode,
          passphrase: ctx.passphrase,
        });
        triggerJsonDownload(json, "kendi-rotan-e2ee-yedek.json");
        ctx.setStatusMsg("Argon2id + AES-256-GCM şifreli yedek cihazınıza indirildi.");
      });
    },
    handleOpenRecoveryCard: () => {
      ctx.setErrorMsg(null);
      ctx.setStatusMsg(null);
      try {
        ctx.setRecoveryCard(
          buildRecoveryCardData({
            recoveryCode: ctx.recoveryCode,
            vaultVersion: ctx.state.vaultVersion,
            hasPassphrase: ctx.passphrase.trim().length > 0,
          }),
        );
      } catch (err) {
        ctx.setErrorAnchor("credentials");
        ctx.setErrorMsg(formatCalmVaultError(err, "Kasa Kurtarma Kartı oluşturulamadı."));
      }
    },
    handleRestoreFromVault: () =>
      void runBusy("restore_vault", "Kasadan geri yükleme başarısız.", async () => {
        const trimmedCode = ctx.recoveryCode.trim();
        if (!trimmedCode) {
          const keyRecord = await getDeviceVaultKey(ctx.state.syncedVaultDeviceId);
          if (keyRecord) {
            const pulled = await autoPullVaultWithDeviceKey({
              localVersion: 0,
              isLocalDirty: false,
              keyRecord,
            });
            if (pulled.status === "pulled") {
              ctx.onRestoreState(pulled.state);
              ctx.setConflict(null);
              ctx.setStatusMsg(
                `Buluttaki güncel kasa cihaz anahtarıyla çözüldü ve yüklendi (Sürüm v${pulled.serverVersion}).`,
              );
              return;
            }
            if (pulled.status === "auth_required") {
              ctx.setErrorMsg(pulled.message);
              return;
            }
          }
        }
        const decrypted = await fetchAndDecryptVault({
          deviceId: legacyDeviceId,
          recoveryCode: ctx.recoveryCode,
          passphrase: ctx.passphrase,
        });
        ctx.onRestoreState(decrypted);
        ctx.setIsFreshGeneratedKey(false);
        void saveVaultCredentialsToPasswordManager({
          recoveryCode: ctx.recoveryCode,
          passphrase: ctx.passphrase,
        });
        ctx.setStatusMsg(
          `Şifreli kasa cihazda çözüldü ve portföyünüz geri yüklendi (Sürüm v${decrypted.vaultVersion}).`,
        );
      }, true, "restore"),
    handleForcePushLocal: (serverVersion: number) =>
      void runBusy("sync", "Yerel kasa gönderilemedi.", async () => {
        if (!ctx.recoveryCode.trim()) {
          const keyRecord = await getDeviceVaultKey(ctx.state.syncedVaultDeviceId);
          if (keyRecord) {
            const pushed = await autoPushVaultWithDeviceKey({
              state: ctx.state,
              keyRecord,
              expectedVersion: serverVersion,
            });
            if (pushed.status === "synced") {
              ctx.onVaultVersionChange?.(pushed.vaultVersion, pushed.vaultDeviceId);
              ctx.setConflict(null);
              ctx.setStatusMsg(`Yerel kasanız buluta gönderildi (Sürüm v${pushed.vaultVersion}).`);
              return;
            }
            if (pushed.status === "conflict") {
              ctx.setConflict(pushed.conflict);
              return;
            }
            if (pushed.status === "auth_required") {
              ctx.setErrorMsg(pushed.message);
              return;
            }
          }
        }
        await runSyncVault(serverVersion);
      }, true),
    handleConflictMergeAndSync: () =>
      void runBusy("conflict_merge", "Kasa birleştirme ve senkronizasyon başarısız.", async () => {
        const remote = await fetchAndDecryptVault({
          deviceId: legacyDeviceId,
          recoveryCode: ctx.recoveryCode,
          passphrase: ctx.passphrase,
        });
        const merged = mergeVaultStates(ctx.state, remote);
        const result = await encryptAndSyncVault({
          state: merged,
          recoveryCode: ctx.recoveryCode,
          passphrase: ctx.passphrase,
          expectedVersion: remote.vaultVersion,
          deviceIdOverride: legacyDeviceId,
        });
        ctx.onRestoreState({
          ...merged,
          vaultVersion: result.vaultVersion,
          syncedVaultDeviceId: result.vaultDeviceId,
        });
        ctx.setConflict(null);
        ctx.setStatusMsg(
          `Sunucudaki v${remote.vaultVersion} sürümüyle yerel veriler birleştirildi ve v${result.vaultVersion} olarak senkronize edildi.`,
        );
      }),
    handleFlushQueueNow: () =>
      void runBusy("flush_queue", "Kuyruktaki kasa gönderilemedi.", async () => {
        const trimmedCode = ctx.recoveryCode.trim();
        const result = await flushQueuedVaultSync({
          authProof: isValidRecoveryCode(trimmedCode) ? deriveVaultAuthProof(trimmedCode) : undefined,
        });
        if (result.status === "synced") {
          ctx.onVaultVersionChange?.(result.vaultVersion, result.vaultDeviceId);
          ctx.setConflict(null);
          ctx.setStatusMsg(result.message);
        } else if (result.status === "conflict") {
          ctx.setConflict(result.conflict);
        } else if (result.status === "offline") {
          ctx.setStatusMsg("Bağlantı yok. İnternet geldiğinde kuyruktaki kasa otomatik gönderilecek.");
        } else if (result.status === "deferred") {
          ctx.setStatusMsg(result.message);
        }
      }),
    handleDeleteCloudVault: () =>
      void runBusy("delete_cloud_vault", "Bulut kasası silinemedi.", async () => {
        const trimmedCode = ctx.recoveryCode.trim();
        const targetDeviceId = trimmedCode ? legacyDeviceId : (legacyDeviceId ?? ctx.state.syncedVaultDeviceId);
        const result = await deleteCloudVault({
          deviceId: targetDeviceId,
          recoveryCode: trimmedCode || undefined,
        });
        clearSessionVaultKey();
        recordVaultConflict(null);
        ctx.onVaultVersionChange?.(0);
        ctx.setQueuedItem(null);
        ctx.setRecoveryCard(null);
        ctx.setConflict(null);
        ctx.setStatusMsg(result.message);
      }, true),
    handleClearQueue: () => {
      clearVaultOutbox();
      ctx.setQueuedItem(null);
      ctx.setStatusMsg("Çevrimdışı senkron kuyruğu iptal edildi.");
    },
    handleRestoreFileChange: (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      void runBusy("restore_file", "Şifreli yedek dosyası çözülemedi.", async () => {
        const decrypted = await decryptUploadedBackup({
          jsonText: await file.text(),
          recoveryCode: ctx.recoveryCode,
          passphrase: ctx.passphrase,
        });
        ctx.onRestoreState(decrypted);
        ctx.setStatusMsg("Şifreli yedek dosyası doğrulandı, çözüldü ve geri yüklendi.");
      }, true, "restore");
    },
  };
}
