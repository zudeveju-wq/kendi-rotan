import { buildConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import {
  writeLastDriveBackupAt,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import { readDriveAutoSyncEnabled, readDriveSyncMeta } from "./driveAutoSyncState";
import type { resolveDriveRestoreOutcome } from "./driveBackupFlowHelpers";
import { computeDriveSyncContentFingerprint, toVersionRefs } from "./driveContinueHelpers";
import { applyGuardedDriveRestore } from "./driveRestoreGate";
import {
  buildGuardedDrivePreview,
  captureRestoreGuardSnapshot,
  evaluateImmediateRestoreGate,
  evaluatePreviewConfirmGate,
  resolveConfirmRestoreToast,
} from "./driveRestoreGuards";
import { getDriveSessionLockSeq } from "./driveSessionMemory";
import type { ManualDriveActionDeps } from "./driveManualBackupActions";

export async function applyImmediateManualRestore(params: {
  outcome: Extract<Awaited<ReturnType<typeof resolveDriveRestoreOutcome>>, { kind: "immediate" }>;
  effectiveGuard: ReturnType<typeof captureRestoreGuardSnapshot>;
  deps: ManualDriveActionDeps;
  startedLockSeq?: number;
}): Promise<void> {
  const { outcome, effectiveGuard, deps, startedLockSeq } = params;
  const restoredFp = await computeDriveSyncContentFingerprint(outcome.envelope.payload);
  if (
    outcome.mode === "encrypted_v1" &&
    startedLockSeq !== undefined &&
    getDriveSessionLockSeq() !== startedLockSeq
  ) {
    return;
  }
  const gate = evaluateImmediateRestoreGate({
    snapshot: effectiveGuard,
    liveState: deps.stateRef.current,
    requireExplicitPreview: false,
  });
  if (gate.status === "blocked") {
    deps.setErrorMsg(gate.message);
    deps.showToast(gate.message, gate.variant);
    return;
  }
  if (gate.status === "require_preview") {
    deps.setPendingRestore(buildGuardedDrivePreview({
      envelope: outcome.envelope,
      liveState: deps.stateRef.current,
      remoteFileId: outcome.remoteFileId,
      remoteModifiedTime: outcome.remoteModifiedTime,
      remoteChecksum: outcome.remoteChecksum,
      syncedContentFingerprint: restoredFp,
      previousVersions: outcome.previousVersions,
    }));
    deps.showToast("Google Drive yedeği bulundu. Aşağıdaki karttan onaylayın.", "info");
    return;
  }
  const syncedAt = outcome.remoteModifiedTime ?? outcome.envelope.exportedAt;
  const restoreRes = applyGuardedDriveRestore({
    currentState: deps.stateRef.current,
    nextState: outcome.envelope.payload,
    onRestoreRef: deps.onRestoreRef,
    restoreOptions: { expectedRaw: gate.expectedRaw },
    loadedStateKind: "drive",
  });
  if (!restoreRes.ok) {
    deps.setErrorMsg(restoreRes.message);
    deps.showToast(restoreRes.message, "warning");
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
    syncedContentFingerprint: restoredFp,
    knownAncestors: toVersionRefs(outcome.previousVersions),
  });
  deps.showToast("Google Drive yedeği başarıyla geri yüklendi.", "success");
}

export function confirmPendingRestoreAction(
  pendingRestore: PendingRestorePreview,
  deps: Pick<
    ManualDriveActionDeps,
    | "onRestoreRef"
    | "autoSyncRef"
    | "isStorageProtectionLocked"
    | "setPendingRestore"
    | "setErrorMsg"
    | "setLastDriveBackupAt"
    | "showToast"
  > &
    Partial<Pick<ManualDriveActionDeps, "stateRef" | "setConflictBranches">> & {
      updateLocalMeta: (iso: string) => void;
    },
): void {
  const {
    source: restoredSource, envelope, summary, remoteFileId, remoteModifiedTime,
    remoteChecksum, syncedContentFingerprint, knownAncestors, writeBaseline,
    startedEpoch, isHistoricalRollback, keepConflictFlag, conflictHeadsSnapshot,
  } = pendingRestore;
  deps.setPendingRestore(null);
  deps.setErrorMsg(null);
  const gate = evaluatePreviewConfirmGate(pendingRestore);
  if (!gate.ok) {
    deps.setErrorMsg(gate.message);
    deps.showToast(gate.message, gate.variant);
    return;
  }
  const isConflictSelection =
    restoredSource === "drive" &&
    keepConflictFlag === true &&
    Array.isArray(conflictHeadsSnapshot) &&
    conflictHeadsSnapshot.length > 1 &&
    Boolean(remoteFileId);

  let resolutionChoice = null;
  if (isConflictSelection) {
    resolutionChoice = buildConflictResolutionChoice({
      keepFileId: remoteFileId!,
      heads: conflictHeadsSnapshot!,
      sessionEpoch: startedEpoch ?? (readDriveSyncMeta().syncSessionEpoch ?? 0),
    });
    if (!resolutionChoice) {
      const msg = "Çakışma çözümü için geçerli sürüm kümesi doğrulanamadı. Mevcut verileriniz korundu.";
      deps.setErrorMsg(msg);
      deps.showToast(msg, "warning");
      return;
    }
  }

  const restoreRes = applyGuardedDriveRestore({
    currentState: deps.stateRef?.current,
    nextState: envelope.payload,
    onRestoreRef: deps.onRestoreRef,
    restoreOptions: { expectedRaw: gate.expectedRaw },
    openConflictSession: isConflictSelection,
    loadedStateKind: restoredSource === "drive" ? "drive" : "local",
  });
  if (!restoreRes.ok) {
    deps.setErrorMsg(restoreRes.message);
    deps.showToast(restoreRes.message, "warning");
    return;
  }
  if (restoredSource === "drive") {
    const baselineFileId = isHistoricalRollback && writeBaseline ? writeBaseline.fileId : remoteFileId;
    const baselineModifiedAt =
      isHistoricalRollback && writeBaseline ? writeBaseline.modifiedTime : (remoteModifiedTime ?? envelope.exportedAt);
    const baselineChecksum =
      isHistoricalRollback && writeBaseline ? writeBaseline.checksum : (remoteChecksum ?? envelope.checksumSha256);
    const hasEncryptedBranch =
      writeBaseline?.hasEncryptedHistory === true ||
      Boolean(conflictHeadsSnapshot?.some((h) => h.mode === "encrypted_v1"));
    writeLastDriveBackupAt(baselineModifiedAt);
    deps.setLastDriveBackupAt(baselineModifiedAt);
    if (resolutionChoice) deps.setConflictBranches?.([]);
    deps.autoSyncRef.current.notifyManualSyncComplete(envelope.exportedAt, {
      clearDirty: !resolutionChoice,
      isRestore: true,
      isHistoricalRollback,
      keepConflictFlag: resolutionChoice ? false : keepConflictFlag,
      preserveEncryptedMode: hasEncryptedBranch,
      pendingConflictResolution: resolutionChoice,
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
    source: restoredSource,
    keepConflictFlag: resolutionChoice ? false : keepConflictFlag,
    hasConflictResolution: Boolean(resolutionChoice),
    autoSyncEnabled: readDriveAutoSyncEnabled(),
    isHistoricalRollback,
    assetCount: summary.assetCount,
    tradeCount: summary.tradeCount,
  });
  deps.showToast(toast.message, toast.variant);
}
