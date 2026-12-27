import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  BackupError,
  computePayloadChecksum,
  createBackupEnvelope,
  serializeBackupEnvelope,
  stripLegacyVaultFields,
  type BackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import {
  resolveDriveWriteMode,
  type DriveWriteDecision,
  type DriveWritePolicyMeta,
  type RemoteDriveInspection,
} from "@/lib/backup/driveBackupModePolicy";
import type { DriveClosedBranchRef } from "@/lib/backup/driveBranchClosure";
import { doesConflictChoiceMatchHeads } from "@/lib/backup/driveConflictResolutionPolicy";
import {
  findPendingLogicalSubmission,
  rememberPendingLogicalSubmission,
} from "@/lib/backup/driveUploadRecovery";
import {
  buildVersionedBackupFileName,
  type DriveBackupChainMeta,
} from "@/lib/backup/driveVersionChain";
import {
  MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH,
  createEncryptedDriveBackup,
  decryptEncryptedDriveBackup,
  type EncryptedDriveBackupPackage,
} from "@/lib/backup/encryptedDriveBackup";
import {
  downloadBackupFromDrive,
  generateDriveBackupFileId,
  inspectRemoteDriveBackupState,
} from "@/lib/backup/googleDriveBackup";

export type PrepareVersionedDriveUploadResult =
  | {
      ok: false;
      decision: Extract<DriveWriteDecision, { action: "block" }>;
      remoteState: RemoteDriveInspection;
    }
  | {
      ok: true;
      mode: "standard_plain" | "encrypted_v1";
      pkg: BackupEnvelope | EncryptedDriveBackupPackage;
      pregeneratedFileId: string;
      fileName: string;
      parentFileId: string | null;
      parentChecksumSha256: string | null;
      closedBranches?: DriveClosedBranchRef[];
      expectedRemoteModifiedTime: string | null;
      remoteState: RemoteDriveInspection;
    };

async function verifyHeadPassphrase(
  accessToken: string,
  fileId: string,
  rawJson: string | undefined,
  passphrase: string,
): Promise<{ ok: true } | { ok: false; integrityError?: string }> {
  try {
    if (rawJson) {
      await decryptEncryptedDriveBackup(rawJson, passphrase);
      return { ok: true };
    }
    await downloadBackupFromDrive(accessToken, { fileId, passphrase });
    return { ok: true };
  } catch (error) {
    if (error instanceof BackupError && error.code === "CHECKSUM_MISMATCH") {
      return { ok: false, integrityError: error.message };
    }
    return { ok: false };
  }
}

async function verifyConflictBranchesPassphrase(params: {
  accessToken: string;
  remoteState: Extract<RemoteDriveInspection, { kind: "conflict_branches" }>;
  localMeta: DriveWritePolicyMeta;
  trimmedPass: string;
}): Promise<{ verified: boolean; integrityError?: string }> {
  const { accessToken, remoteState, localMeta, trimmedPass } = params;
  if (trimmedPass.length < MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH) return { verified: false };
  const match = doesConflictChoiceMatchHeads(
    localMeta.pendingConflictResolution,
    remoteState.heads,
    localMeta.syncSessionEpoch ?? 0,
  );
  if (!match.matched) return { verified: false };
  const rawMap = remoteState.headRawJsons;
  if (match.keepHead.mode === "encrypted_v1") {
    const res = await verifyHeadPassphrase(accessToken, match.keepHead.id, rawMap?.[match.keepHead.id], trimmedPass);
    return res.ok ? { verified: true } : { verified: false, integrityError: res.integrityError };
  }
  const encryptedClosedHeads = remoteState.heads.filter(
    (h) => h.id !== match.keepHead.id && h.mode === "encrypted_v1",
  );
  for (const head of encryptedClosedHeads) {
    const res = await verifyHeadPassphrase(accessToken, head.id, rawMap?.[head.id], trimmedPass);
    if (res.ok) return { verified: true };
    if (res.integrityError) return { verified: false, integrityError: res.integrityError };
  }
  return { verified: false };
}

/**
 * Elle ve otomatik Drive yedeklemeleri icin ortak surum secme, kimlik uretme,
 * mantiksal gonderim tekrari (409 / yanit kaybi) ve paket hazirlama motoru.
 */
export async function prepareVersionedDriveUpload(input: {
  accessToken: string;
  state: StoredAppState;
  passphrase?: string;
  localMeta: DriveWritePolicyMeta & { syncSessionEpoch?: number };
  hasLocalData: boolean;
  explicitManual: boolean;
  ignoreConflictResolution?: boolean;
}): Promise<PrepareVersionedDriveUploadResult> {
  const remoteState = await inspectRemoteDriveBackupState(input.accessToken);
  const trimmedPass = input.passphrase?.trim() ?? "";

  let remoteDecryptionVerified = false;
  if (
    remoteState.kind === "encrypted_v1" &&
    trimmedPass.length >= MIN_DRIVE_BACKUP_PASSPHRASE_LENGTH
  ) {
    try {
      await decryptEncryptedDriveBackup(remoteState.rawJson, trimmedPass);
      remoteDecryptionVerified = true;
    } catch (error) {
      if (error instanceof BackupError && error.code === "CHECKSUM_MISMATCH") {
        return {
          ok: false,
          decision: {
            action: "block",
            reason: "remote_corrupted_or_unknown",
            message: error.message,
          },
          remoteState,
        };
      }
      remoteDecryptionVerified = false;
    }
  }

  let conflictPassphraseVerified = false;
  if (
    remoteState.kind === "conflict_branches" &&
    !input.ignoreConflictResolution &&
    (remoteState.hasEncryptedHistory || remoteState.heads.some((h) => h.mode === "encrypted_v1"))
  ) {
    const conflictVerify = await verifyConflictBranchesPassphrase({
      accessToken: input.accessToken,
      remoteState,
      localMeta: input.localMeta,
      trimmedPass,
    });
    if (conflictVerify.integrityError) {
      return {
        ok: false,
        decision: {
          action: "block",
          reason: "remote_corrupted_or_unknown",
          message: conflictVerify.integrityError,
        },
        remoteState,
      };
    }
    conflictPassphraseVerified = conflictVerify.verified;
  }

  const decision = resolveDriveWriteMode({
    remoteState,
    localMeta: input.localMeta,
    localDeviceId: input.state.deviceId,
    passphrase: trimmedPass,
    remoteDecryptionVerified,
    conflictPassphraseVerified,
    ignoreConflictResolution: input.ignoreConflictResolution,
    hasLocalData: input.hasLocalData,
    explicitManual: input.explicitManual,
  });

  if (decision.action === "block") {
    return { ok: false, decision, remoteState };
  }

  const mode: "standard_plain" | "encrypted_v1" =
    decision.action === "write_encrypted_v1" ? "encrypted_v1" : "standard_plain";
  const syncSessionEpoch = input.localMeta.syncSessionEpoch ?? 0;
  const frozenPayload = stripLegacyVaultFields(
    JSON.parse(JSON.stringify(input.state)) as StoredAppState,
  );
  const payloadSha256 = await computePayloadChecksum(frozenPayload);
  const closedBranches = decision.closedBranches;

  const pending = findPendingLogicalSubmission({
    syncSessionEpoch,
    parentFileId: decision.parentFileId,
    closedBranches,
    mode,
    payloadSha256,
  });

  if (pending) {
    const restoredPkg = JSON.parse(pending.serializedJson) as
      | BackupEnvelope
      | EncryptedDriveBackupPackage;
    return {
      ok: true,
      mode,
      pkg: restoredPkg,
      pregeneratedFileId: pending.fileId,
      fileName: pending.fileName,
      parentFileId: pending.parentFileId,
      parentChecksumSha256: pending.parentChecksumSha256,
      ...(pending.closedBranches ? { closedBranches: pending.closedBranches } : {}),
      expectedRemoteModifiedTime: decision.expectedRemoteModifiedTime,
      remoteState,
    };
  }

  const pregeneratedFileId = await generateDriveBackupFileId(input.accessToken);
  const fileName = buildVersionedBackupFileName(pregeneratedFileId);
  const driveChain: DriveBackupChainMeta = {
    fileId: pregeneratedFileId,
    parentFileId: decision.parentFileId,
    parentChecksumSha256: decision.parentChecksumSha256,
  };

  const pkg =
    decision.action === "write_encrypted_v1"
      ? await createEncryptedDriveBackup(input.state, decision.passphrase, {
          driveChain,
          ...(closedBranches ? { driveClosedBranches: closedBranches } : {}),
        })
      : await createBackupEnvelope(input.state, {
          driveChain,
          ...(closedBranches ? { driveClosedBranches: closedBranches } : {}),
        });

  const serializedJson =
    mode === "encrypted_v1"
      ? JSON.stringify(pkg)
      : serializeBackupEnvelope(pkg as BackupEnvelope);
  const remoteChecksum =
    "checksumSha256" in pkg && typeof pkg.checksumSha256 === "string"
      ? pkg.checksumSha256
      : (pkg as EncryptedDriveBackupPackage).integritySha256;

  rememberPendingLogicalSubmission({
    fileId: pregeneratedFileId,
    fileName,
    mode,
    parentFileId: decision.parentFileId,
    parentChecksumSha256: decision.parentChecksumSha256,
    ...(closedBranches ? { closedBranches } : {}),
    payloadSha256,
    syncSessionEpoch,
    serializedJson,
    exportedAt: pkg.exportedAt,
    remoteChecksum,
  });

  return {
    ok: true,
    mode,
    pkg,
    pregeneratedFileId,
    fileName,
    parentFileId: decision.parentFileId,
    parentChecksumSha256: decision.parentChecksumSha256,
    ...(closedBranches ? { closedBranches } : {}),
    expectedRemoteModifiedTime: decision.expectedRemoteModifiedTime,
    remoteState,
  };
}
