import type { MutableRefObject } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE,
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
  getExternalAdoptionSeq,
} from "@/components/dashboard/externalAdoptionSignal";
import { isPersistedStorageUnreadable } from "@/components/dashboard/portfolioStoreStorage";
import { STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE } from "@/components/dashboard/storageCorruptionGuard";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import { GoogleDriveError, uploadBackupToDrive } from "@/lib/backup/googleDriveBackup";
import { BackupError } from "@/lib/backup/backupEnvelope";
import { clearPendingLogicalSubmission } from "@/lib/backup/driveUploadRecovery";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import { MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH } from "@/lib/backup/encryptedDriveBackup";
import {
  STORAGE_QUOTA_RESTORE_WARNING,
  formatBackupErrorMessage,
  writeLastDriveBackupAt,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import { readDriveSyncMeta } from "./driveAutoSyncState";
import {
  prepareManualDriveBackupUpload,
  resolveDriveRestoreOutcome,
  syncDriveE2eeMetaAfterUpload,
} from "./driveBackupFlowHelpers";
import { unlockDriveSessionPassphrase } from "./driveSessionMemory";
import type { DriveAutoSyncController } from "./useDriveAutoSync";
import type { BackupBusyAction } from "./useDriveAndFileBackup";

export interface ManualDriveActionDeps {
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<(nextState: Partial<StoredAppState>) => boolean | void>;
  autoSyncRef: MutableRefObject<DriveAutoSyncController>;
  isStorageProtectionLocked?: () => boolean;
  resolveEffectivePassphrase: () => string;
  setBusyAction: (action: BackupBusyAction) => void;
  setErrorMsg: (msg: string | null) => void;
  setPendingRestore: (preview: PendingRestorePreview | null) => void;
  setLastDriveBackupAt: (iso: string | null) => void;
  setPassphraseOpen: (open: boolean) => void;
  setConflictBranches: (branches: DriveVersionSummary[]) => void;
  setPreviousVersions: (versions: DriveVersionSummary[]) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

export async function runManualDriveBackupWithToken(
  accessToken: string,
  deps: ManualDriveActionDeps,
): Promise<void> {
  const preVersionGate = evaluateVersionWriteGate();
  if (preVersionGate.blocked) {
    const msg = preVersionGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
    deps.setErrorMsg(msg);
    deps.showToast(msg, "info");
    return;
  }
  if (deps.isStorageProtectionLocked?.() || isPersistedStorageUnreadable()) {
    deps.setErrorMsg(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE);
    deps.showToast(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE, "warning");
    return;
  }
  deps.setBusyAction("drive_backup");
  beginVersionBusy();
  deps.setErrorMsg(null);
  const startMeta = readDriveSyncMeta();
  const startedEpoch = startMeta.syncSessionEpoch ?? 0;
  const startedChangeSeq = startMeta.pendingChangeSeq ?? 0;
  const startedAdoptionSeq = getExternalAdoptionSeq();
  try {
    const effectivePassphrase = deps.resolveEffectivePassphrase();
    const prepared = await prepareManualDriveBackupUpload({
      accessToken,
      state: deps.stateRef.current,
      passphrase: effectivePassphrase,
    });
    if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
      deps.setErrorMsg(EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE);
      deps.showToast(EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE, "info");
      return;
    }
    const postPrepareGate = evaluateVersionWriteGate();
    if (postPrepareGate.blocked) {
      const msg = postPrepareGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
      deps.setErrorMsg(msg);
      deps.showToast(msg, "info");
      return;
    }
    if (deps.isStorageProtectionLocked?.() || isPersistedStorageUnreadable()) {
      deps.setErrorMsg(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE);
      deps.showToast(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE, "warning");
      return;
    }
    const meta = await uploadBackupToDrive(accessToken, prepared.pkg, {
      expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime,
      pregeneratedFileId: prepared.pregeneratedFileId,
      parentFileId: prepared.parentFileId,
      parentChecksumSha256: prepared.parentChecksumSha256,
      fileName: prepared.fileName,
    });
    clearPendingLogicalSubmission(prepared.pregeneratedFileId);
    if ((readDriveSyncMeta().syncSessionEpoch ?? 0) !== startedEpoch) {
      return;
    }
    const savedAt = meta.modifiedTime || prepared.pkg.exportedAt;
    if (prepared.mode === "encrypted_v1") {
      unlockDriveSessionPassphrase(effectivePassphrase);
    }
    writeLastDriveBackupAt(savedAt);
    deps.setLastDriveBackupAt(savedAt);
    deps.setConflictBranches([]);
    syncDriveE2eeMetaAfterUpload(prepared.pkg);
    const checksum =
      "checksumSha256" in prepared.pkg && typeof prepared.pkg.checksumSha256 === "string"
        ? prepared.pkg.checksumSha256
        : prepared.pkg.integritySha256;
    const hasNewerLocalMutation = (readDriveSyncMeta().pendingChangeSeq ?? 0) > startedChangeSeq;
    deps.autoSyncRef.current.notifyManualSyncComplete(savedAt, {
      clearDirty: true,
      remoteFileId: meta.id,
      checksumSha256: checksum,
      startedEpoch,
      startedChangeSeq,
    });
    if (hasNewerLocalMutation) {
      deps.showToast(
        "Önceki değişiklik yedeklendi; bu sırada yapılan yeni değişiklikler beklemede.",
        "info",
      );
    } else {
      deps.showToast(
        prepared.mode === "encrypted_v1"
          ? "Verileriniz Google Drive'a şifreli (Gelişmiş Gizlilik) olarak yedeklendi."
          : "Verileriniz Google Drive'a Standart modda güvenle yedeklendi.",
        "success",
      );
    }
  } catch (error) {
    if (error instanceof GoogleDriveError && error.code === "VERSION_STALE") {
      deps.setErrorMsg(error.message);
      deps.showToast(error.message, "info");
      return;
    }
    if ((readDriveSyncMeta().syncSessionEpoch ?? 0) !== startedEpoch) {
      return;
    }
    if (error instanceof BackupError && (error.code === "PASSPHRASE_REQUIRED" || error.code === "INVALID_PASSPHRASE")) {
      deps.setPassphraseOpen(true);
    }
    const message = formatBackupErrorMessage(
      error,
      "Google Drive'a yedeklenirken bir sorun oluştu. Mevcut verileriniz korundu.",
    );
    deps.setErrorMsg(message);
    deps.showToast(message, "warning");
  } finally {
    endVersionBusy();
    deps.setBusyAction(null);
  }
}

export async function runManualDriveRestoreWithToken(
  accessToken: string,
  deps: ManualDriveActionDeps,
  options: {
    fileId?: string;
    isHistoricalRollback?: boolean;
    headFileId?: string;
    fromConflict?: boolean;
    startedAdoptionSeq?: number;
    forcePreview?: boolean;
  } = {},
): Promise<void> {
  const preRestoreGate = evaluateVersionWriteGate();
  if (preRestoreGate.blocked) {
    const msg = preRestoreGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
    deps.setErrorMsg(msg);
    deps.showToast(msg, "info");
    return;
  }
  deps.setBusyAction("drive_restore");
  beginVersionBusy();
  deps.setErrorMsg(null);
  deps.setPendingRestore(null);
  const startedAdoptionSeq = options.startedAdoptionSeq ?? getExternalAdoptionSeq();
  try {
    if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
      deps.setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
      return;
    }
    const effectivePassphrase = deps.resolveEffectivePassphrase();
    const outcome = await resolveDriveRestoreOutcome(
      accessToken,
      deps.stateRef.current,
      effectivePassphrase,
      options,
    );
    if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
      deps.setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
      deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
      return;
    }
    const postRestoreGate = evaluateVersionWriteGate();
    if (postRestoreGate.blocked) {
      const msg = postRestoreGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
      deps.setErrorMsg(msg);
      deps.showToast(msg, "info");
      return;
    }
    if (outcome.kind === "conflict_branches") {
      deps.setConflictBranches(outcome.branches);
      deps.showToast(
        "Google Drive'da birbiriyle çakışan birden fazla yedek sürümü bulundu. Aşağıdan inceleyip seçebilirsiniz.",
        "warning",
      );
      return;
    }
    if (effectivePassphrase.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) {
      unlockDriveSessionPassphrase(effectivePassphrase);
    }
    if (outcome.previousVersions) {
      deps.setPreviousVersions(outcome.previousVersions);
    }
    if (!options.fromConflict) {
      deps.setConflictBranches([]);
    }
    if (outcome.kind === "immediate") {
      const syncedAt = outcome.remoteModifiedTime ?? outcome.envelope.exportedAt;
      if (deps.onRestoreRef.current(outcome.envelope.payload) === false) {
        deps.setErrorMsg(STORAGE_QUOTA_RESTORE_WARNING);
        deps.showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
        return;
      }
      writeLastDriveBackupAt(syncedAt);
      deps.setLastDriveBackupAt(syncedAt);
      deps.autoSyncRef.current.notifyManualSyncComplete(outcome.envelope.exportedAt, {
        clearDirty: true,
        isRestore: true,
        remoteFileId: outcome.remoteFileId,
        remoteModifiedTime: outcome.remoteModifiedTime,
        checksumSha256: outcome.remoteChecksum ?? outcome.envelope.checksumSha256,
      });
      deps.showToast("Google Drive yedeği başarıyla geri yüklendi.", "success");
      return;
    }
    deps.setPendingRestore({ ...outcome.preview, capturedAdoptionSeq: startedAdoptionSeq });
    deps.showToast("Google Drive yedeği bulundu. Aşağıdaki karttan onaylayın.", "info");
  } catch (error) {
    if (error instanceof BackupError && (error.code === "PASSPHRASE_REQUIRED" || error.code === "DECRYPTION_FAILED")) {
      deps.setPassphraseOpen(true);
    }
    const message = formatBackupErrorMessage(
      error,
      "Google Drive yedeği okunamadı. Mevcut verileriniz korundu.",
    );
    deps.setErrorMsg(message);
    deps.showToast(message, "warning");
  } finally {
    endVersionBusy();
    deps.setBusyAction(null);
  }
}

export function confirmPendingRestoreAction(
  pendingRestore: PendingRestorePreview,
  deps: Pick<
    ManualDriveActionDeps,
    "onRestoreRef" | "autoSyncRef" | "setPendingRestore" | "setErrorMsg" | "setLastDriveBackupAt" | "showToast"
  > & { updateLocalMeta: (iso: string) => void },
): void {
  const {
    source: restoredSource, envelope, summary, remoteFileId, remoteModifiedTime,
    remoteChecksum, writeBaseline, startedEpoch, isHistoricalRollback, keepConflictFlag,
    capturedAdoptionSeq,
  } = pendingRestore;
  deps.setPendingRestore(null);
  deps.setErrorMsg(null);
  const confirmGate = evaluateVersionWriteGate();
  if (confirmGate.blocked) {
    const msg = confirmGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
    deps.setErrorMsg(msg);
    deps.showToast(msg, "info");
    return;
  }
  if (capturedAdoptionSeq !== undefined && getExternalAdoptionSeq() !== capturedAdoptionSeq) {
    deps.setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
    deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    return;
  }
  if (
    restoredSource === "drive" &&
    startedEpoch !== undefined &&
    (readDriveSyncMeta().syncSessionEpoch ?? 0) !== startedEpoch
  ) {
    const msg = "Google Drive oturumu değiştiği için bu önizleme geçersiz kaldı. Lütfen yedekleri yeniden kontrol edin.";
    deps.setErrorMsg(msg);
    deps.showToast(msg, "warning");
    return;
  }
  if (deps.onRestoreRef.current(envelope.payload) === false) {
    deps.setErrorMsg(STORAGE_QUOTA_RESTORE_WARNING);
    deps.showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
    return;
  }
  if (restoredSource === "drive") {
    const baselineFileId = isHistoricalRollback && writeBaseline ? writeBaseline.fileId : remoteFileId;
    const baselineModifiedAt =
      isHistoricalRollback && writeBaseline ? writeBaseline.modifiedTime : (remoteModifiedTime ?? envelope.exportedAt);
    const baselineChecksum =
      isHistoricalRollback && writeBaseline ? writeBaseline.checksum : (remoteChecksum ?? envelope.checksumSha256);
    writeLastDriveBackupAt(baselineModifiedAt);
    deps.setLastDriveBackupAt(baselineModifiedAt);
    deps.autoSyncRef.current.notifyManualSyncComplete(envelope.exportedAt, {
      clearDirty: true,
      isRestore: true,
      isHistoricalRollback,
      keepConflictFlag,
      preserveEncryptedMode: writeBaseline?.hasEncryptedHistory === true,
      remoteFileId: baselineFileId,
      remoteModifiedTime: baselineModifiedAt,
      checksumSha256: baselineChecksum,
      startedEpoch,
    });
  } else {
    deps.updateLocalMeta(envelope.exportedAt);
  }
  if (restoredSource === "drive" && keepConflictFlag) {
    deps.showToast(
      "Seçilen sürüm yalnızca bu cihaza geri yüklendi. Google Drive'daki çakışan sürümler korunduğu için yeni Drive yazımı bekliyor.",
      "warning",
    );
  } else if (restoredSource === "drive" && isHistoricalRollback) {
    deps.showToast(
      "Önceki yedek cihaza geri yüklendi; Google Drive'a yeni sürüm olarak yedeklenmeyi bekliyor.",
      "info",
    );
  } else {
    deps.showToast(
      restoredSource === "drive"
        ? `Drive yedeği geri yüklendi (${summary.assetCount} varlık, ${summary.tradeCount} işlem).`
        : `Yedek dosyasındaki veriler geri yüklendi (${summary.assetCount} varlık, ${summary.tradeCount} işlem).`,
      "success",
    );
  }
}
