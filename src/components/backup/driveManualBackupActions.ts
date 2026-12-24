import type { MutableRefObject } from "react";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE, EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, getExternalAdoptionSeq,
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
  STORAGE_QUOTA_RESTORE_WARNING, formatBackupErrorMessage, writeLastDriveBackupAt, type PendingRestorePreview,
} from "./backupUiHelpers";
import { readDriveSyncMeta } from "./driveAutoSyncState";
import type { DriveRestoreOptions } from "./driveContinueAutoLoad";
import {
  buildAncestorsAfterUpload, computeDriveSyncContentFingerprint, isDriveSessionStampValid,
  readRawPersistedAppState, toVersionRefs,
} from "./driveContinueHelpers";
import {
  buildGuardedDrivePreview, buildRestoreSemanticSignature, captureRestoreGuardSnapshot,
  evaluateImmediateRestoreGate,
} from "./driveRestoreGuards";
export { confirmPendingRestoreAction } from "./driveConfirmRestoreAction";
import { isLiveStateConsistentWithPersistedRaw, STALE_LIVE_STATE_BACKUP_MESSAGE } from "./driveStateConsistency";
import { tryAcquireDriveSyncLock } from "./driveSyncLock";
import {
  prepareManualDriveBackupUpload, resolveDriveRestoreOutcome, syncDriveE2eeMetaAfterUpload,
} from "./driveBackupFlowHelpers";
import { unlockDriveSessionPassphrase } from "./driveSessionMemory";
import type { DriveAutoSyncController } from "./useDriveAutoSync";
import type { BackupBusyAction } from "./useDriveAndFileBackup";

export interface ManualDriveActionDeps {
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<
    (nextState: Partial<StoredAppState>, options?: DriveRestoreOptions) => boolean | void
  >;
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

function extractPreparedChecksum(
  pkg: { checksumSha256?: string; integritySha256?: string },
): string | null {
  if (typeof pkg.checksumSha256 === "string") return pkg.checksumSha256;
  return typeof pkg.integritySha256 === "string" ? pkg.integritySha256 : null;
}

function assertManualUploadStillSafe(
  startedEpoch: number,
  startedAdoptionSeq: number,
  isStorageProtectionLocked?: () => boolean,
): void {
  const meta = readDriveSyncMeta();
  if ((meta.syncSessionEpoch ?? 0) !== startedEpoch || meta.accountSwitchInProgress === true) {
    throw new Error("Google Drive oturumu değiştiği için yükleme iptal edildi.");
  }
  if (getExternalAdoptionSeq() !== startedAdoptionSeq) {
    throw new Error(EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE);
  }
  if (isStorageProtectionLocked?.() || isPersistedStorageUnreadable()) {
    throw new Error(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE);
  }
}

function checkManualBackupPreconditions(
  deps: ManualDriveActionDeps,
  options?: { encryptionRequested?: boolean; startedEpoch?: number },
): { ok: true; effectivePassphrase: string } | { ok: false } {
  if (options?.startedEpoch !== undefined && !isDriveSessionStampValid(options.startedEpoch)) {
    const msg = "Google Drive oturumu değiştiği için yükleme iptal edildi.";
    deps.setErrorMsg(msg);
    deps.showToast(msg, "warning");
    return { ok: false };
  }
  const preVersionGate = evaluateVersionWriteGate();
  if (preVersionGate.blocked) {
    const msg = preVersionGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
    deps.setErrorMsg(msg);
    deps.showToast(msg, "info");
    return { ok: false };
  }
  if (deps.isStorageProtectionLocked?.() || isPersistedStorageUnreadable()) {
    deps.setErrorMsg(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE);
    deps.showToast(STORAGE_PROTECTION_BACKUP_BLOCKED_MESSAGE, "warning");
    return { ok: false };
  }
  if (!isLiveStateConsistentWithPersistedRaw(deps.stateRef.current, readRawPersistedAppState())) {
    deps.setErrorMsg(STALE_LIVE_STATE_BACKUP_MESSAGE);
    deps.showToast(STALE_LIVE_STATE_BACKUP_MESSAGE, "info");
    return { ok: false };
  }
  const effectivePassphrase = deps.resolveEffectivePassphrase();
  if (options?.encryptionRequested === true && effectivePassphrase.length === 0) {
    const msg = "Şifreli yedekleme istendi ancak kasa parolası oturumda bulunamadı. Parolanızı yeniden girip yedekleyin; düz metin yedek gönderilmedi.";
    deps.setPassphraseOpen(true);
    deps.setErrorMsg(msg);
    deps.showToast(msg, "warning");
    return { ok: false };
  }
  return { ok: true, effectivePassphrase };
}

export async function runManualDriveBackupWithToken(
  accessToken: string,
  deps: ManualDriveActionDeps,
  options?: { encryptionRequested?: boolean; startedEpoch?: number; startedEncryptionRequestSeq?: number },
): Promise<void> {
  const pre = checkManualBackupPreconditions(deps, options);
  if (!pre.ok) return;
  const { effectivePassphrase } = pre;
  const releaseLock = tryAcquireDriveSyncLock("manual_backup");
  if (!releaseLock) {
    deps.showToast("Başka bir Google Drive işlemi sürüyor; lütfen kısa süre bekleyin.", "info");
    return;
  }
  deps.setBusyAction("drive_backup");
  beginVersionBusy();
  deps.setErrorMsg(null);
  const startMeta = readDriveSyncMeta();
  const startedEpoch = options?.startedEpoch ?? (startMeta.syncSessionEpoch ?? 0);
  const startedChangeSeq = startMeta.pendingChangeSeq ?? 0;
  const startedAdoptionSeq = getExternalAdoptionSeq();
  try {
    const uploadedSnapshot = JSON.parse(JSON.stringify(deps.stateRef.current)) as StoredAppState;
    const uploadedContentFingerprint = await computeDriveSyncContentFingerprint(uploadedSnapshot);
    const prepared = await prepareManualDriveBackupUpload({
      accessToken,
      state: uploadedSnapshot,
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
      writeGate: {
        startedEpoch,
        intent: prepared.mode === "encrypted_v1" ? "manual_encrypted" : "manual_standard",
        ...(prepared.mode === "standard_plain" && options?.startedEncryptionRequestSeq !== undefined
          ? { encryptionRequestSeq: options.startedEncryptionRequestSeq }
          : {}),
      },
      expectedRemoteModifiedTime: prepared.expectedRemoteModifiedTime, pregeneratedFileId: prepared.pregeneratedFileId,
      parentFileId: prepared.parentFileId, parentChecksumSha256: prepared.parentChecksumSha256,
      fileName: prepared.fileName,
      beforePostCheck: () => assertManualUploadStillSafe(startedEpoch, startedAdoptionSeq, deps.isStorageProtectionLocked),
    });
    clearPendingLogicalSubmission(prepared.pregeneratedFileId);
    if (!isDriveSessionStampValid(startedEpoch)) return;
    const savedAt = meta.modifiedTime || prepared.pkg.exportedAt;
    if (prepared.mode === "encrypted_v1") unlockDriveSessionPassphrase(effectivePassphrase);
    writeLastDriveBackupAt(savedAt);
    deps.setLastDriveBackupAt(savedAt);
    deps.setConflictBranches([]);
    syncDriveE2eeMetaAfterUpload(prepared.pkg, options?.startedEncryptionRequestSeq);
    const checksum = extractPreparedChecksum(prepared.pkg);
    const hasNewerLocalMutation = (readDriveSyncMeta().pendingChangeSeq ?? 0) > startedChangeSeq;
    const nextAncestors = buildAncestorsAfterUpload(
      prepared.parentFileId, prepared.parentChecksumSha256, readDriveSyncMeta().lastKnownAncestors,
    );
    deps.autoSyncRef.current.notifyManualSyncComplete(savedAt, {
      clearDirty: true, remoteFileId: meta.id, checksumSha256: checksum,
      syncedContentFingerprint: uploadedContentFingerprint, knownAncestors: nextAncestors,
      startedEpoch, startedChangeSeq,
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
    releaseLock();
  }
}

function abortIfExternallyAdopted(
  startedAdoptionSeq: number,
  deps: Pick<ManualDriveActionDeps, "setErrorMsg" | "showToast">,
): boolean {
  if (getExternalAdoptionSeq() === startedAdoptionSeq) return false;
  deps.setErrorMsg(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
  deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
  return true;
}

async function applyImmediateManualRestore(params: {
  outcome: Extract<Awaited<ReturnType<typeof resolveDriveRestoreOutcome>>, { kind: "immediate" }>;
  effectiveGuard: ReturnType<typeof captureRestoreGuardSnapshot>;
  deps: ManualDriveActionDeps;
}): Promise<void> {
  const { outcome, effectiveGuard, deps } = params;
  const restoredFp = await computeDriveSyncContentFingerprint(outcome.envelope.payload);
  const gate = evaluateImmediateRestoreGate({
    snapshot: effectiveGuard, liveState: deps.stateRef.current, requireExplicitPreview: false,
  });
  if (gate.status === "blocked") {
    deps.setErrorMsg(gate.message);
    deps.showToast(gate.message, gate.variant);
    return;
  }
  if (gate.status === "require_preview") {
    deps.setPendingRestore(buildGuardedDrivePreview({
      envelope: outcome.envelope, liveState: deps.stateRef.current, remoteFileId: outcome.remoteFileId,
      remoteModifiedTime: outcome.remoteModifiedTime, remoteChecksum: outcome.remoteChecksum,
      syncedContentFingerprint: restoredFp, previousVersions: outcome.previousVersions,
    }));
    deps.showToast("Google Drive yedeği bulundu. Aşağıdaki karttan onaylayın.", "info");
    return;
  }
  const syncedAt = outcome.remoteModifiedTime ?? outcome.envelope.exportedAt;
  if (deps.onRestoreRef.current(outcome.envelope.payload, { expectedRaw: gate.expectedRaw }) === false) {
    deps.setErrorMsg(STORAGE_QUOTA_RESTORE_WARNING);
    deps.showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
    return;
  }
  writeLastDriveBackupAt(syncedAt);
  deps.setLastDriveBackupAt(syncedAt);
  deps.autoSyncRef.current.notifyManualSyncComplete(outcome.envelope.exportedAt, {
    clearDirty: true, isRestore: true, remoteFileId: outcome.remoteFileId,
    remoteModifiedTime: outcome.remoteModifiedTime,
    checksumSha256: outcome.remoteChecksum ?? outcome.envelope.checksumSha256,
    syncedContentFingerprint: restoredFp, knownAncestors: toVersionRefs(outcome.previousVersions),
  });
  deps.showToast("Google Drive yedeği başarıyla geri yüklendi.", "success");
}

function abortIfSessionChanged(
  startedEpoch: number | undefined,
  deps: Pick<ManualDriveActionDeps, "setErrorMsg" | "showToast">,
): boolean {
  if (startedEpoch === undefined || isDriveSessionStampValid(startedEpoch)) return false;
  const msg = "Google Drive oturumu değiştiği için geri yükleme iptal edildi.";
  deps.setErrorMsg(msg);
  deps.showToast(msg, "warning");
  return true;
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
    startedEpoch?: number;
  } = {},
): Promise<void> {
  if (abortIfSessionChanged(options.startedEpoch, deps)) return;
  const preRestoreGate = evaluateVersionWriteGate();
  if (preRestoreGate.blocked) {
    const msg = preRestoreGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
    deps.setErrorMsg(msg);
    deps.showToast(msg, "info");
    return;
  }
  const releaseLock = tryAcquireDriveSyncLock("manual_restore");
  if (!releaseLock) {
    deps.showToast("Başka bir Google Drive işlemi sürüyor; lütfen kısa süre bekleyin.", "info");
    return;
  }
  deps.setBusyAction("drive_restore");
  beginVersionBusy();
  deps.setErrorMsg(null);
  deps.setPendingRestore(null);
  const guardSnapshot = captureRestoreGuardSnapshot(deps.stateRef.current);
  const startedAdoptionSeq = options.startedAdoptionSeq ?? guardSnapshot.startedAdoptionSeq;
  const effectiveGuard = {
    ...guardSnapshot,
    startedAdoptionSeq,
    startedEpoch: options.startedEpoch ?? guardSnapshot.startedEpoch,
  };
  try {
    if (abortIfExternallyAdopted(startedAdoptionSeq, deps)) return;
    if (abortIfSessionChanged(effectiveGuard.startedEpoch, deps)) return;
    const effectivePassphrase = deps.resolveEffectivePassphrase();
    const outcome = await resolveDriveRestoreOutcome(accessToken, deps.stateRef.current, effectivePassphrase, options);
    if (abortIfExternallyAdopted(startedAdoptionSeq, deps)) return;
    if (abortIfSessionChanged(effectiveGuard.startedEpoch, deps)) return;
    if (outcome.kind === "conflict_branches") {
      deps.setConflictBranches(outcome.branches);
      deps.showToast(
        "Google Drive'da birbiriyle çakışan birden fazla yedek sürümü bulundu. Aşağıdan inceleyip seçebilirsiniz.",
        "warning",
      );
      return;
    }
    if (
      effectivePassphrase.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH &&
      readDriveSyncMeta().e2eeEnabled === true
    ) {
      unlockDriveSessionPassphrase(effectivePassphrase);
    }
    if (outcome.previousVersions) {
      deps.setPreviousVersions(outcome.previousVersions);
    }
    if (!options.fromConflict) {
      deps.setConflictBranches([]);
    }
    if (outcome.kind === "immediate") {
      await applyImmediateManualRestore({ outcome, effectiveGuard, deps });
      return;
    }
    const previewGuard = captureRestoreGuardSnapshot(deps.stateRef.current);
    deps.setPendingRestore({
      ...outcome.preview,
      capturedAdoptionSeq: previewGuard.startedAdoptionSeq,
      capturedChangeSeq: previewGuard.startedChangeSeq,
      capturedExpectedRaw: previewGuard.capturedExpectedRaw,
      capturedContentSignature: buildRestoreSemanticSignature(deps.stateRef.current),
    });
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
    releaseLock();
  }
}
