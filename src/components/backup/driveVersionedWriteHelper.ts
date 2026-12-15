import type { StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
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
      expectedRemoteModifiedTime: string | null;
      remoteState: RemoteDriveInspection;
    };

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
    } catch {
      remoteDecryptionVerified = false;
    }
  }

  const decision = resolveDriveWriteMode({
    remoteState,
    localMeta: input.localMeta,
    localDeviceId: input.state.deviceId,
    passphrase: trimmedPass,
    remoteDecryptionVerified,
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

  const pending = findPendingLogicalSubmission({
    syncSessionEpoch,
    parentFileId: decision.parentFileId,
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
      ? await createEncryptedDriveBackup(input.state, decision.passphrase, { driveChain })
      : await createBackupEnvelope(input.state, { driveChain });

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
    expectedRemoteModifiedTime: decision.expectedRemoteModifiedTime,
    remoteState,
  };
}
