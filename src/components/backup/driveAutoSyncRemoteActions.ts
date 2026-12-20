import type { MutableRefObject } from "react";
import { isDemoDataActive } from "@/components/dashboard/demoDataMode";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import {
  beginGuardedAction,
  EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE,
  getExternalAdoptionSeq,
} from "@/components/dashboard/externalAdoptionSignal";
import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { hasPersonalVaultData } from "@/components/dashboard/vaultConflictMerge";
import { summarizeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import {
  authorizeGoogleDrive,
  downloadBackupFromDrive,
  trySilentAccessToken,
} from "@/lib/backup/googleDriveBackup";
import {
  STORAGE_QUOTA_RESTORE_WARNING,
  formatBackupErrorMessage,
  savePendingDriveIntent,
  type PendingRestorePreview,
} from "./backupUiHelpers";
import { buildStateChangeSignature, recordDriveRestoreSynced } from "./driveAutoSyncEngine";
import { isLocalDataNewerThanBackup, readDriveSyncMeta } from "./driveAutoSyncState";
import { getUnlockedDriveSessionPassphrase } from "./driveSessionMemory";
import { computeSemanticStateFingerprint } from "./redirectRestoreFingerprint";
import type { NewerRemoteDriveBackup } from "./useDriveAutoSync";

export interface DriveAutoSyncRemoteDeps {
  stateRef: MutableRefObject<StoredAppState>;
  onRestoreRef: MutableRefObject<(nextState: Partial<StoredAppState>) => boolean | void>;
  lastSignatureRef: MutableRefObject<string | null>;
  newerRemoteBackup: NewerRemoteDriveBackup | null;
  setNewerRemoteBackup: (value: NewerRemoteDriveBackup | null) => void;
  setPendingRemotePreview: (value: PendingRestorePreview | null) => void;
  setRemoteActionBusy: (busy: boolean) => void;
  setRemoteActionError: (error: string | null) => void;
  showToast: (message: string, variant: "success" | "info" | "warning") => void;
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
  const cancelOnAdopt = () => {
    deps.setRemoteActionError(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
    deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
  };
  deps.setRemoteActionBusy(true);
  beginVersionBusy();
  deps.setRemoteActionError(null);
  try {
    let token = await trySilentAccessToken();
    if (!action.assertNotAdopted(cancelOnAdopt)) return;
    if (!token) {
      const stateFingerprint = await computeSemanticStateFingerprint(action.startState);
      if (!action.assertNotAdopted(cancelOnAdopt)) return;
      savePendingDriveIntent("restore", Date.now(), stateFingerprint ? { stateFingerprint } : undefined);
      const auth = await authorizeGoogleDrive();
      if (auth.status === "redirecting") return;
      if (!action.assertNotAdopted(cancelOnAdopt)) return;
      token = auth.accessToken;
    }
    let capturedFileId: string | null = null;
    let capturedModifiedTime: string | null = null;
    let capturedChecksum: string | null = null;
    const envelope = await downloadBackupFromDrive(token, {
      passphrase: getUnlockedDriveSessionPassphrase() ?? undefined,
      onMetadata: (meta) => {
        capturedFileId = meta.id;
        capturedModifiedTime = meta.modifiedTime;
        capturedChecksum = meta.remoteChecksum ?? null;
      },
    });
    if (!action.assertNotAdopted(cancelOnAdopt)) return;
    const postDownloadGate = evaluateVersionWriteGate();
    if (postDownloadGate.blocked) {
      const msg = postDownloadGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
      deps.setRemoteActionError(msg);
      deps.showToast(msg, "info");
      return;
    }
    const summary = summarizeBackupEnvelope(envelope);
    const currentState = deps.stateRef.current;
    const resolvedModifiedTime =
      capturedModifiedTime ?? deps.newerRemoteBackup?.modifiedTime ?? envelope.exportedAt;
    const resolvedChecksum = capturedChecksum ?? envelope.checksumSha256;
    if (isDemoDataActive(currentState) || !hasPersonalVaultData(currentState)) {
      const nextSignature = buildStateChangeSignature({ ...currentState, ...envelope.payload });
      if (deps.onRestoreRef.current(envelope.payload) === false) {
        deps.setRemoteActionError(STORAGE_QUOTA_RESTORE_WARNING);
        deps.showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
        return;
      }
      deps.lastSignatureRef.current = nextSignature;
      recordDriveRestoreSynced({
        exportedAt: envelope.exportedAt,
        remoteFileId: capturedFileId,
        remoteModifiedTime: resolvedModifiedTime,
        checksumSha256: resolvedChecksum,
      });
      deps.setNewerRemoteBackup(null);
      deps.showToast("Google Drive'daki güncel yedek tek tıkla geri yüklendi.", "success");
      return;
    }
    const check = isLocalDataNewerThanBackup({
      backupExportedAt: envelope.exportedAt,
      state: currentState,
      meta: readDriveSyncMeta(),
    });
    deps.setPendingRemotePreview({
      source: "drive",
      envelope,
      summary,
      remoteFileId: capturedFileId,
      remoteModifiedTime: resolvedModifiedTime,
      remoteChecksum: resolvedChecksum,
      localNewerWarning: check.isLocalNewer,
      localUpdatedAt: check.localTimestamp,
      capturedAdoptionSeq: action.startSeq,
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
  const { envelope, remoteFileId, remoteModifiedTime, remoteChecksum, capturedAdoptionSeq } =
    pendingRemotePreview;
  deps.setPendingRemotePreview(null);
  deps.setRemoteActionError(null);
  const confirmGate = evaluateVersionWriteGate();
  if (confirmGate.blocked) {
    const msg = confirmGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
    deps.setRemoteActionError(msg);
    deps.showToast(msg, "info");
    return;
  }
  if (capturedAdoptionSeq !== undefined && getExternalAdoptionSeq() !== capturedAdoptionSeq) {
    deps.setRemoteActionError(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE);
    deps.showToast(EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE, "info");
    return;
  }
  const nextSignature = buildStateChangeSignature({ ...deps.stateRef.current, ...envelope.payload });
  if (deps.onRestoreRef.current(envelope.payload) === false) {
    deps.setRemoteActionError(STORAGE_QUOTA_RESTORE_WARNING);
    deps.showToast(STORAGE_QUOTA_RESTORE_WARNING, "warning");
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
  });
  deps.showToast("Google Drive yedeği başarıyla geri yüklendi.", "success");
}
