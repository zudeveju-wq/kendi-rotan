import {
  STORAGE_QUOTA_RESTORE_WARNING,
  writeLastDriveBackupAt,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import {
  evaluatePreviewConfirmGate,
  resolveConfirmRestoreToast,
} from "./driveRestoreGuards";
import type { ManualDriveActionDeps } from "./driveManualBackupActions";

export function confirmPendingRestoreAction(
  pendingRestore: PendingRestorePreview,
  deps: Pick<
    ManualDriveActionDeps,
    "onRestoreRef" | "autoSyncRef" | "isStorageProtectionLocked" | "setPendingRestore" | "setErrorMsg" | "setLastDriveBackupAt" | "showToast"
  > & { updateLocalMeta: (iso: string) => void },
): void {
  const {
    source: restoredSource, envelope, summary, remoteFileId, remoteModifiedTime,
    remoteChecksum, syncedContentFingerprint, knownAncestors, writeBaseline,
    startedEpoch, isHistoricalRollback, keepConflictFlag,
  } = pendingRestore;
  deps.setPendingRestore(null);
  deps.setErrorMsg(null);
  const gate = evaluatePreviewConfirmGate(pendingRestore);
  if (!gate.ok) {
    deps.setErrorMsg(gate.message);
    deps.showToast(gate.message, gate.variant);
    return;
  }
  if (deps.onRestoreRef.current(envelope.payload, { expectedRaw: gate.expectedRaw }) === false) {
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
      syncedContentFingerprint: isHistoricalRollback ? undefined : syncedContentFingerprint,
      knownAncestors: isHistoricalRollback ? undefined : knownAncestors,
      startedEpoch,
    });
  } else {
    deps.updateLocalMeta(envelope.exportedAt);
  }
  const toast = resolveConfirmRestoreToast({
    source: restoredSource, keepConflictFlag, isHistoricalRollback,
    assetCount: summary.assetCount, tradeCount: summary.tradeCount,
  });
  deps.showToast(toast.message, toast.variant);
}
