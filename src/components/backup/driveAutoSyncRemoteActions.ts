import type { MutableRefObject } from "react";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import {
  beginGuardedAction,
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
} from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  captureDriveAuthSessionStamp,
  DRIVE_AUTH_SESSION_CHANGED_MESSAGE,
  isDriveAuthSessionStampMatch,
} from "@/lib/backup/driveAuthSessionStamp";
import {
  authorizeGoogleDrive,
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveBackup";
import {
  formatBackupErrorMessage,
  savePendingDriveIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import { buildStateChangeSignature, recordDriveRestoreSynced } from "./driveAutoSyncEngine";
import { isLocalDataNewerThanBackup, readDriveSyncMeta } from "./driveAutoSyncState";
import type { DriveRestoreOptions } from "./driveContinueAutoLoad";
import { computeDriveSyncContentFingerprint, toVersionRefs } from "./driveContinueHelpers";
import { applyGuardedDriveRestore } from "./driveRestoreGate";
import {
  captureRestoreGuardSnapshot,
  evaluateImmediateRestoreGate,
  evaluatePreviewConfirmGate,
} from "./driveRestoreGuards";
import { getDriveSessionLockSeq, getUnlockedDriveSessionPassphrase } from "./driveSessionMemory";
import { computeSemanticStateFingerprint } from "./redirectRestoreFingerprint";
import type { NewerRemoteDriveBackup } from "./useDriveAutoSync";

export interface DriveAutoSyncRemoteDeps {
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<
    (nextState: Partial<StoredAppState>, options?: DriveRestoreOptions) => boolean | void
  >;
  lastSignatureRef: MutableRefObject<string | null>;
  isStorageProtectionLocked?: () => boolean;
  newerRemoteBackup: NewerRemoteDriveBackup | null;
  setNewerRemoteBackup: (value: NewerRemoteDriveBackup | null) => void;
  setPendingRemotePreview: (value: PendingRestorePreview | null) => void;
  setRemoteActionBusy: (busy: boolean) => void;
  setRemoteActionError: (error: string | null) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
}

function resolveRemoteRestoreFields(
  capturedModifiedTime: string | null,
  capturedChecksum: string | null,
  capturedPreviousVersions: DriveVersionSummary[] | undefined,
  newerBackup: NewerRemoteDriveBackup | null,
  envelope: { exportedAt: string; checksumSha256: string },
) {
  return {
    resolvedModifiedTime: capturedModifiedTime ?? newerBackup?.modifiedTime ?? envelope.exportedAt,
    resolvedChecksum: capturedChecksum ?? envelope.checksumSha256,
    knownAncestors: toVersionRefs(capturedPreviousVersions),
  };
}

export async function runLoadNewerRemoteBackup(deps: DriveAutoSyncRemoteDeps): Promise<void> {
  const preGate = evaluateVersionWriteGate();
  if (preGate.blocked) {
    const msg = preGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
    deps.setRemoteActionError(msg);
    deps.showToast(msg, "info");
    return;
  }
  const action = beginGuardedAction(deps.stateRef.current);
  const guardSnapshot = captureRestoreGuardSnapshot(deps.stateRef.current);
  const startedLockSeq = getDriveSessionLockSeq();
  const cancelOnAdopt = () => {
    deps.setRemoteActionError(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
    deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
  };
  deps.setRemoteActionBusy(true);
  beginVersionBusy();
  deps.setRemoteActionError(null);
  try {
    const startStamp = captureDriveAuthSessionStamp();
    let token = startStamp.switchInProgress ? null : await trySilentAccessToken();
    if (!action.assertNotAdopted(cancelOnAdopt)) return;
    if (!isDriveAuthSessionStampMatch(startStamp)) {
      deps.setRemoteActionError(DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
      deps.showToast(DRIVE_AUTH_SESSION_CHANGED_MESSAGE, "warning");
      return;
    }
    if (!token) {
      const stateFingerprint = await computeSemanticStateFingerprint(action.startState);
      if (!action.assertNotAdopted(cancelOnAdopt)) return;
      savePendingDriveIntent("restore", Date.now(), {
        ...(stateFingerprint ? { stateFingerprint } : {}),
        sessionStamp: startStamp,
      });
      const auth = await authorizeGoogleDrive({ expectedStamp: startStamp });
      if (auth.status === "redirecting") return;
      if (!isDriveAuthSessionStampMatch(startStamp)) {
        clearGoogleDriveToken();
        deps.setRemoteActionError(DRIVE_AUTH_SESSION_CHANGED_MESSAGE);
        deps.showToast(DRIVE_AUTH_SESSION_CHANGED_MESSAGE, "warning");
        return;
      }
      if (!action.assertNotAdopted(cancelOnAdopt)) return;
      token = auth.accessToken;
    }
    let capturedFileId: string | null = null;
    let capturedModifiedTime: string | null = null;
    let capturedChecksum: string | null = null;
    let capturedPreviousVersions: DriveVersionSummary[] | undefined;
    let capturedMode: "standard_plain" | "encrypted_v1" | undefined;
    const envelope = await downloadBackupFromDrive(token, {
      passphrase: getUnlockedDriveSessionPassphrase() ?? undefined,
      onMetadata: (meta) => {
        capturedFileId = meta.id;
        capturedModifiedTime = meta.modifiedTime;
        capturedChecksum = meta.remoteChecksum ?? null;
        capturedPreviousVersions = meta.previousVersions;
        capturedMode = meta.mode;
      },
    });
    if (capturedMode === "encrypted_v1" && getDriveSessionLockSeq() !== startedLockSeq) {
      return;
    }
    const summary = summarizeBackupEnvelope(envelope);
    const { resolvedModifiedTime, resolvedChecksum, knownAncestors } = resolveRemoteRestoreFields(
      capturedModifiedTime,
      capturedChecksum,
      capturedPreviousVersions,
      deps.newerRemoteBackup,
      envelope,
    );
    const restoredFp = await computeDriveSyncContentFingerprint(envelope.payload);
    if (capturedMode === "encrypted_v1" && getDriveSessionLockSeq() !== startedLockSeq) {
      return;
    }
    const gate = evaluateImmediateRestoreGate({
      snapshot: guardSnapshot,
      liveState: deps.stateRef.current,
      requireExplicitPreview: false,
    });
    if (gate.status === "blocked") {
      deps.setRemoteActionError(gate.message);
      deps.showToast(gate.message, gate.variant);
      return;
    }
    if (gate.status === "allow") {
      const nextSignature = buildStateChangeSignature({ ...deps.stateRef.current, ...envelope.payload });
      const restoreRes = applyGuardedDriveRestore({
        currentState: deps.stateRef.current,
        nextState: envelope.payload,
        onRestoreRef: deps.onRestoreRef,
        restoreOptions: { expectedRaw: gate.expectedRaw },
        loadedStateKind: "drive",
      });
      if (!restoreRes.ok) {
        deps.setRemoteActionError(restoreRes.message);
        deps.showToast(restoreRes.message, "warning");
        return;
      }
      deps.lastSignatureRef.current = nextSignature;
      recordDriveRestoreSynced({
        exportedAt: envelope.exportedAt,
        remoteFileId: capturedFileId,
        remoteModifiedTime: resolvedModifiedTime,
        checksumSha256: resolvedChecksum,
        syncedContentFingerprint: restoredFp,
        knownAncestors,
      });
      deps.setNewerRemoteBackup(null);
      deps.showToast("Google Drive'daki güncel yedek tek tıkla geri yüklendi.", "success");
      return;
    }
    const previewGuard = captureRestoreGuardSnapshot(deps.stateRef.current);
    const check = isLocalDataNewerThanBackup({
      backupExportedAt: envelope.exportedAt,
      state: deps.stateRef.current,
      meta: readDriveSyncMeta(),
    });
    deps.setPendingRemotePreview({
      source: "drive",
      envelope,
      summary,
      remoteFileId: capturedFileId,
      remoteModifiedTime: resolvedModifiedTime,
      remoteChecksum: resolvedChecksum,
      syncedContentFingerprint: restoredFp,
      knownAncestors,
      startedEpoch: previewGuard.startedEpoch,
      localNewerWarning: check.isLocalNewer,
      localUpdatedAt: check.localTimestamp,
      capturedAdoptionSeq: previewGuard.startedAdoptionSeq,
      capturedChangeSeq: previewGuard.startedChangeSeq,
      capturedExpectedRaw: previewGuard.capturedExpectedRaw,
      capturedContentSignature: previewGuard.capturedContentSignature,
    });
  } catch (error) {
    deps.setRemoteActionError(
      formatBackupErrorMessage(error, "Google Drive yedeği yüklenemedi. Mevcut verileriniz korundu."),
    );
  } finally {
    endVersionBusy();
    deps.setRemoteActionBusy(false);
  }
}

export function runConfirmRemotePreview(
  pendingRemotePreview: PendingRestorePreview,
  deps: Omit<DriveAutoSyncRemoteDeps, "setRemoteActionBusy">,
): void {
  const {
    envelope, remoteFileId, remoteModifiedTime, remoteChecksum,
    syncedContentFingerprint, knownAncestors,
  } = pendingRemotePreview;
  deps.setPendingRemotePreview(null);
  deps.setRemoteActionError(null);
  const gate = evaluatePreviewConfirmGate(pendingRemotePreview);
  if (!gate.ok) {
    deps.setRemoteActionError(gate.message);
    deps.showToast(gate.message, gate.variant);
    return;
  }
  const nextSignature = buildStateChangeSignature({ ...deps.stateRef.current, ...envelope.payload });
  const restoreRes = applyGuardedDriveRestore({
    currentState: deps.stateRef.current,
    nextState: envelope.payload,
    onRestoreRef: deps.onRestoreRef,
    restoreOptions: { expectedRaw: gate.expectedRaw },
    loadedStateKind: "drive",
  });
  if (!restoreRes.ok) {
    deps.setRemoteActionError(restoreRes.message);
    deps.showToast(restoreRes.message, "warning");
    return;
  }
  deps.lastSignatureRef.current = nextSignature;
  deps.setNewerRemoteBackup(null);
  recordDriveRestoreSynced({
    exportedAt: envelope.exportedAt,
    remoteFileId,
    remoteModifiedTime:
      remoteModifiedTime ?? deps.newerRemoteBackup?.modifiedTime ?? envelope.exportedAt,
    checksumSha256: remoteChecksum ?? envelope.checksumSha256,
    syncedContentFingerprint,
    knownAncestors: knownAncestors ?? [],
  });
  deps.showToast("Google Drive yedeği başarıyla geri yüklendi.", "success");
}
